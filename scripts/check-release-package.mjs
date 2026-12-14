#!/usr/bin/env node
// Release gate for the exact tarball that will be published (#58). Used by the release
// workflow's verify job and covered by tests/unit/release-package-check.test.ts.
//
//   node scripts/check-release-package.mjs <tarball.tgz> --version <v> --dist-tag <tag>
//
// Checks, without network access:
//   - the file list is exactly the allowlist: fixed files, one hashed dashboard entry .js
//     and .css, a bounded number of hashed lazy-loaded page chunks (.js only), and optional
//     README images (WebP only, size-capped) under docs/images/readme/
//   - package.json: name, version, MIT license, no install scripts, no runtime
//     dependencies, publishConfig.tag = beta for a beta release and latest (or unset)
//     for a latest release, so a stable publish can never inherit the beta tag
//   - no private paths, credentials or keys in any text file; no media, env or key files
//   - the CLI bundle contains no outbound URL (only JSON-schema ids and loopback)
//   - every README image is served from jsDelivr pinned to this exact version and ships
//     in the tarball; no image host that is private (raw.githubusercontent.com) or unpinned
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const PACKAGE = 'developer-storage-analyzer';
const FIXED_FILES = [
  'package/CHANGELOG.md',
  'package/LICENSE',
  'package/README.md',
  'package/THIRD_PARTY_NOTICES.md',
  'package/dist/cli.js',
  'package/dist/dashboard/index.html',
  'package/package.json',
];
const DASHBOARD_ASSET = /^package\/dist\/dashboard\/assets\/index-[A-Za-z0-9_-]+\.(js|css)$/;
/** Lazy-loaded page chunks emitted by Vite code splitting (0.4.0): `<Name>-<hash>.js`. */
const DASHBOARD_CHUNK = /^package\/dist\/dashboard\/assets\/[A-Z][A-Za-z0-9]*-[A-Za-z0-9_-]+\.js$/;
export const MAX_DASHBOARD_CHUNKS = 24;
const README_IMAGE = /^package\/docs\/images\/readme\/[a-z0-9][a-z0-9-]*\.webp$/;
export const MAX_IMAGE_BYTES = 256 * 1024;
export const MAX_IMAGES_TOTAL_BYTES = 1536 * 1024;
const SENSITIVE =
  /\/Users\/[A-Za-z0-9._-]+\/|\/home\/runner|BEGIN [A-Z ]*PRIVATE KEY|npm_[A-Za-z0-9]{36}|gh[pousr]_[A-Za-z0-9]{36}|AKIA[0-9A-Z]{16}|xox[baprs]-/;
const FORBIDDEN_FILE = /\.(mp4|mov|png|jpe?g|gif|pem|key)$|(^|\/)\.env[^/]*$|(^|\/)\.npmrc$/i;

/**
 * @param {string} tarball
 * @param {{ version: string, distTag: string }} opts
 * @returns {Promise<{ ok: boolean, failures: string[], files: string[] }>}
 */
export async function checkReleasePackage(tarball, { version, distTag }) {
  const failures = [];
  const fail = (m) => failures.push(m);
  const files = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.endsWith('/'))
    .sort();

  // 1. File list.
  for (const f of files)
    if (
      !FIXED_FILES.includes(f) &&
      !DASHBOARD_ASSET.test(f) &&
      !DASHBOARD_CHUNK.test(f) &&
      !README_IMAGE.test(f)
    )
      fail(`unexpected file in the package: ${f}`);
  for (const f of FIXED_FILES) if (!files.includes(f)) fail(`missing ${f}`);
  const assets = files.filter((f) => DASHBOARD_ASSET.test(f));
  if (
    assets.length !== 2 ||
    !assets.some((f) => f.endsWith('.js')) ||
    !assets.some((f) => f.endsWith('.css'))
  )
    fail(`expected one dashboard .js and one .css, found: ${assets.join(', ') || 'none'}`);
  const chunks = files.filter((f) => DASHBOARD_CHUNK.test(f));
  if (chunks.length > MAX_DASHBOARD_CHUNKS)
    fail(`too many dashboard chunks: ${chunks.length} > ${MAX_DASHBOARD_CHUNKS}`);
  for (const f of files) if (FORBIDDEN_FILE.test(f)) fail(`media, environment or key file: ${f}`);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-release-check-'));
  try {
    execFileSync('tar', ['-xzf', tarball, '-C', dir]);
    const root = path.join(dir, 'package');
    const read = (rel) => fs.readFile(path.join(dir, rel));

    // 2. Manifest.
    let p = {};
    try {
      p = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
    } catch {
      fail('package.json does not parse');
    }
    if (p.name !== PACKAGE) fail(`name is ${p.name}, expected ${PACKAGE}`);
    if (p.version !== version) fail(`version is ${p.version}, expected ${version}`);
    if (p.license !== 'MIT') fail(`license is ${p.license}, expected MIT`);
    if (p.scripts && Object.keys(p.scripts).some((s) => /install|prepare|prepack|postpack/.test(s)))
      fail('install or pack lifecycle scripts are not allowed');
    if (p.dependencies && Object.keys(p.dependencies).length)
      fail('runtime dependencies are not allowed');
    if (distTag === 'beta' && p.publishConfig?.tag !== 'beta')
      fail('publishConfig.tag must be beta for a beta release');
    if (
      distTag === 'latest' &&
      p.publishConfig?.tag !== undefined &&
      p.publishConfig.tag !== 'latest'
    )
      fail(
        `publishConfig.tag is ${p.publishConfig.tag}; it must be latest (or unset) for a latest release`,
      );
    if (version.includes('-') && distTag === 'latest')
      fail('a prerelease cannot be published as latest');

    // 3. Sensitive content in text files (binary files are skipped, like grep -I).
    let imageTotal = 0;
    for (const f of files) {
      const buf = await read(f).catch(() => null);
      if (!buf) continue;
      if (README_IMAGE.test(f)) {
        imageTotal += buf.length;
        if (buf.length > MAX_IMAGE_BYTES)
          fail(`${f} is ${buf.length} bytes (max ${MAX_IMAGE_BYTES})`);
        if (
          buf.subarray(0, 4).toString('latin1') !== 'RIFF' ||
          buf.subarray(8, 12).toString('latin1') !== 'WEBP'
        )
          fail(`${f} is not a WebP image`);
        continue;
      }
      if (buf.includes(0)) continue;
      const m = SENSITIVE.exec(buf.toString('utf8'));
      if (m) fail(`sensitive content in ${f}: ${m[0].slice(0, 12)}…`);
    }
    if (imageTotal > MAX_IMAGES_TOTAL_BYTES)
      fail(`README images total ${imageTotal} bytes (max ${MAX_IMAGES_TOTAL_BYTES})`);

    // 4. No outbound network endpoints in the CLI bundle.
    const cli = (await read('package/dist/cli.js').catch(() => Buffer.from(''))).toString('utf8');
    for (const u of cli.match(/https?:\/\/[A-Za-z0-9./_-]+/g) ?? [])
      if (
        !/^https?:\/\/json-schema\.org\//.test(u) &&
        !/^http:\/\/(127\.0\.0\.1|localhost)$/.test(u)
      )
        fail(`unexpected URL in the CLI bundle: ${u}`);

    // 5. README images: public, pinned to this version, shipped.
    const readme = (await read('package/README.md').catch(() => Buffer.from(''))).toString('utf8');
    const refs = [
      ...readme.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g),
      ...readme.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi),
    ].map((m) => m[1]);
    const pinned = `https://cdn.jsdelivr.net/npm/${PACKAGE}@${version}/`;
    for (const ref of refs) {
      if (!/^https?:/.test(ref)) {
        fail(`README image uses a relative path (unreachable on npmjs.com): ${ref}`);
        continue;
      }
      if (/raw\.githubusercontent\.com|github\.com\/[^/]+\/[^/]+\/(raw|blob)\//.test(ref)) {
        fail(`README image is served from the private repository: ${ref}`);
        continue;
      }
      if (ref.startsWith('https://cdn.jsdelivr.net/')) {
        if (!ref.startsWith(pinned)) {
          fail(`README image is not pinned to ${version}: ${ref}`);
          continue;
        }
        const rel = `package/${ref.slice(pinned.length)}`;
        if (!files.includes(rel)) fail(`README image is not in the package: ${rel}`);
      }
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  return { ok: failures.length === 0, failures, files };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const tarball = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const version = opt('--version');
  const distTag = opt('--dist-tag');
  if (!tarball || !version || !distTag) {
    console.error(
      'Usage: node scripts/check-release-package.mjs <tarball> --version <v> --dist-tag <tag>',
    );
    process.exit(2);
  }
  const r = await checkReleasePackage(tarball, { version, distTag });
  for (const f of r.files) console.log(f);
  if (!r.ok) {
    console.error('\nRelease package check FAILED:');
    for (const f of r.failures) console.error(`- ${f}`);
    process.exit(1);
  }
  console.log(`\nRelease package check passed: ${r.files.length} files.`);
}
