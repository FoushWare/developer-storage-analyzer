// Bundles the CLI and all internal workspace packages into a single ESM file
// in dist/package (the publishable npm package), then copies dashboard assets.
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'packages', 'cli');
const out = path.join(root, 'dist', 'package');
const meta = JSON.parse(await fs.readFile(path.join(root, 'release', 'package.json'), 'utf8'));

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(path.join(out, 'dist'), { recursive: true });

const result = await build({
  metafile: true,
  entryPoints: [path.join(pkgDir, 'src', 'bin.ts')],
  outfile: path.join(out, 'dist', 'cli.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22.12',
  minify: false,
  sourcemap: false,
  legalComments: 'eof',
  banner: {
    // UV_THREADPOOL_SIZE: file metadata calls (lstat, readdir) run on libuv's thread pool,
    // 4 threads by default. Measured on an M2 MacBook (8 GB): 16 threads made the deep
    // storage scan 35 s -> 19 s and full disk analysis 52 s -> 33 s with identical totals
    // and +20-90 MB peak memory. It must be set before the first asynchronous file call,
    // so it lives in the banner; a value the user sets is kept.
    js: [
      '#!/usr/bin/env node',
      'if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = "16";',
      'import { createRequire as __dsaCreateRequire } from "node:module";',
      'const require = __dsaCreateRequire(import.meta.url);',
    ].join('\n'),
  },
  define: { __DSA_VERSION__: JSON.stringify(meta.version) },
  logLevel: 'warning',
});
await fs.chmod(path.join(out, 'dist', 'cli.js'), 0o755);

const dashboard = path.join(root, 'apps', 'dashboard', 'dist');
let dashboardModules = [];
try {
  await fs.cp(dashboard, path.join(out, 'dist', 'dashboard'), { recursive: true });
  const listFile = path.join(out, 'dist', 'dashboard', '.bundled-modules.json');
  dashboardModules = JSON.parse(await fs.readFile(listFile, 'utf8'));
  await fs.rm(listFile);
} catch {
  console.warn('dashboard assets not found; run `pnpm build:dashboard` first');
}

// THIRD_PARTY_NOTICES.md: license text of every third-party package bundled into the CLI or dashboard.
async function packageOf(file) {
  let dir = path.dirname(path.resolve(root, file.replace(/\0|\?.*$/g, '')));
  while (dir.includes('node_modules')) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8'));
      if (pkg.name && pkg.version) return { dir, pkg };
    } catch {
      /* keep walking up */
    }
    dir = path.dirname(dir);
  }
  return null;
}
const packages = new Map();
for (const file of [...Object.keys(result.metafile.inputs), ...dashboardModules]) {
  if (!file.includes('node_modules')) continue;
  const found = await packageOf(file);
  if (found && !packages.has(found.pkg.name)) packages.set(found.pkg.name, found);
}
const notices = [
  '# Third-party notices',
  '',
  'Developer Storage Analyzer bundles the following packages.',
  '',
];
for (const name of [...packages.keys()].sort()) {
  const { dir, pkg } = packages.get(name);
  const license = typeof pkg.license === 'string' ? pkg.license : 'UNKNOWN';
  const files = (await fs.readdir(dir)).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f));
  notices.push(`## ${name}@${pkg.version} (${license})`, '');
  for (const f of files)
    notices.push('```', (await fs.readFile(path.join(dir, f), 'utf8')).trim(), '```', '');
  if (files.length === 0)
    notices.push(`License: ${license} (no license file shipped by the package)`, '');
}
await fs.writeFile(path.join(out, 'THIRD_PARTY_NOTICES.md'), notices.join('\n'));

await fs.writeFile(path.join(out, 'package.json'), JSON.stringify(meta, null, 2) + '\n');
for (const f of ['LICENSE', 'CHANGELOG.md']) {
  await fs.copyFile(path.join(root, f), path.join(out, f)).catch(() => undefined);
}

// README screenshots. The repository is private, so npm cannot load them from GitHub.
// They ship in the package under docs/images/readme/ and the packaged README points at
// jsDelivr's mirror of this exact npm version, which is public, immutable and needs no
// credentials. The repository README keeps relative paths so it also renders on GitHub.
const readmeImages = 'docs/images/readme';
await fs.cp(path.join(root, readmeImages), path.join(out, readmeImages), { recursive: true });
const cdn = `https://cdn.jsdelivr.net/npm/${meta.name}@${meta.version}/${readmeImages}/`;
const readme = await fs.readFile(path.join(root, 'README.md'), 'utf8');
await fs.writeFile(
  path.join(out, 'README.md'),
  readme.replaceAll(`](${readmeImages}/`, `](${cdn}`).replaceAll(`"${readmeImages}/`, `"${cdn}`),
);
console.log(`built ${path.relative(root, out)} (version ${meta.version})`);
