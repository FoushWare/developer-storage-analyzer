import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ES module script without type declarations
import * as gate from '../../scripts/check-release-package.mjs';

const { checkReleasePackage, MAX_DASHBOARD_CHUNKS, MAX_IMAGE_BYTES } = gate;

/** The release workflow's gate on the exact tarball it publishes (#58). */

const VERSION = '0.1.0-beta.2';
const CDN = `https://cdn.jsdelivr.net/npm/developer-storage-analyzer@${VERSION}/`;
const webp = (bytes = 64) => {
  const b = Buffer.alloc(Math.max(bytes, 12));
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  return b;
};

let work: string;
let pkg: string;
beforeEach(async () => {
  work = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-relcheck-'));
  pkg = path.join(work, 'package');
  const files: Record<string, string | Buffer> = {
    'package.json': JSON.stringify({
      name: 'developer-storage-analyzer',
      version: VERSION,
      license: 'MIT',
      bin: { dsa: 'dist/cli.js' },
      publishConfig: { tag: 'beta' },
    }),
    'README.md': `# DSA\n\n![Overview](${CDN}docs/images/readme/00-overview.webp)\n`,
    'CHANGELOG.md': '# Changelog\n',
    LICENSE: 'MIT\n',
    'THIRD_PARTY_NOTICES.md': '# Notices\n',
    'dist/cli.js':
      'const s="https://json-schema.org/draft/2020-12/schema"; const h="http://127.0.0.1";\n',
    'dist/dashboard/index.html': '<!doctype html>',
    'dist/dashboard/assets/index-AbC123.js': 'console.log(1)',
    'dist/dashboard/assets/index-AbC123.css': 'body{}',
    'docs/images/readme/00-overview.webp': webp(),
  };
  for (const [rel, data] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(pkg, rel)), { recursive: true });
    await fs.writeFile(path.join(pkg, rel), data);
  }
});
afterEach(async () => fs.rm(work, { recursive: true, force: true }));

async function check(distTag = 'beta', version = VERSION) {
  const tgz = path.join(work, 'pkg.tgz');
  execFileSync('tar', ['-czf', tgz, '-C', work, 'package']);
  return checkReleasePackage(tgz, { version, distTag }) as Promise<{
    ok: boolean;
    failures: string[];
  }>;
}
const put = (rel: string, data: string | Buffer) =>
  fs
    .mkdir(path.dirname(path.join(pkg, rel)), { recursive: true })
    .then(() => fs.writeFile(path.join(pkg, rel), data));

describe('release package check', () => {
  it('passes a well-formed package with pinned README images', async () => {
    const r = await check();
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('rejects a file outside the allowlist', async () => {
    await put('src/index.ts', 'x');
    expect((await check()).failures.join()).toMatch(/unexpected file.*src\/index\.ts/);
  });

  it('rejects PNG screenshots and env files, even inside the image folder', async () => {
    await put('docs/images/readme/raw.png', 'x');
    await put('.env', 'TOKEN=1');
    const f = (await check()).failures.join('\n');
    expect(f).toMatch(/raw\.png/);
    expect(f).toMatch(/\.env/);
  });

  it('rejects a README image that is too large or not WebP', async () => {
    await put('docs/images/readme/big.webp', webp(MAX_IMAGE_BYTES + 1));
    await put('docs/images/readme/fake.webp', 'not an image');
    const f = (await check()).failures.join('\n');
    expect(f).toMatch(/big\.webp is \d+ bytes/);
    expect(f).toMatch(/fake\.webp is not a WebP image/);
  });

  it('rejects README images that npm visitors cannot load', async () => {
    await put(
      'README.md',
      [
        '![a](docs/screenshots/overview.png)',
        '![b](https://raw.githubusercontent.com/FoushWare/developer-storage-analyzer/master/x.webp)',
        `![c](https://cdn.jsdelivr.net/npm/developer-storage-analyzer@latest/docs/images/readme/00-overview.webp)`,
        `<img src="${CDN}docs/images/readme/missing.webp" alt="d">`,
      ].join('\n'),
    );
    const f = (await check()).failures.join('\n');
    expect(f).toMatch(/relative path/);
    expect(f).toMatch(/private repository/);
    expect(f).toMatch(/not pinned to 0\.1\.0-beta\.2/);
    expect(f).toMatch(/not in the package: package\/docs\/images\/readme\/missing\.webp/);
  });

  it('rejects private paths and credentials in text files', async () => {
    await put('CHANGELOG.md', 'built in /Users/someone/src and npm_' + 'a'.repeat(36));
    expect((await check()).failures.join()).toMatch(/sensitive content in package\/CHANGELOG\.md/);
  });

  it('rejects an outbound URL in the CLI bundle', async () => {
    await put('dist/cli.js', 'fetch("https://telemetry.example.com/collect")');
    expect((await check()).failures.join()).toMatch(/unexpected URL.*telemetry/);
  });

  it('rejects a wrong version, install scripts, dependencies and a prerelease on latest', async () => {
    await put(
      'package.json',
      JSON.stringify({
        name: 'developer-storage-analyzer',
        version: '0.1.0-beta.1',
        license: 'MIT',
        scripts: { postinstall: 'node x' },
        dependencies: { leftpad: '1' },
      }),
    );
    const f = (await check('latest')).failures.join('\n');
    expect(f).toMatch(/version is 0\.1\.0-beta\.1/);
    expect(f).toMatch(/lifecycle scripts/);
    expect(f).toMatch(/runtime dependencies/);
    expect(f).toMatch(/prerelease cannot be published as latest/);
  });

  it('requires publishConfig.tag = beta for a beta release', async () => {
    const p = JSON.parse(await fs.readFile(path.join(pkg, 'package.json'), 'utf8'));
    delete p.publishConfig;
    await put('package.json', JSON.stringify(p));
    expect((await check()).failures.join()).toMatch(/publishConfig\.tag must be beta/);
  });

  it('requires publishConfig.tag = latest (or unset) for a stable latest release', async () => {
    const stable = '0.3.0';
    const p = JSON.parse(await fs.readFile(path.join(pkg, 'package.json'), 'utf8'));
    p.version = stable;
    await put('package.json', JSON.stringify(p));
    await put(
      'README.md',
      `# DSA\n\n![Overview](https://cdn.jsdelivr.net/npm/developer-storage-analyzer@${stable}/docs/images/readme/00-overview.webp)\n`,
    );
    expect((await check('latest', stable)).failures.join()).toMatch(
      /publishConfig\.tag is beta; it must be latest/,
    );
    p.publishConfig = { tag: 'latest' };
    await put('package.json', JSON.stringify(p));
    expect((await check('latest', stable)).failures).toEqual([]);
  });

  it('requires exactly one dashboard script and stylesheet', async () => {
    await fs.rm(path.join(pkg, 'dist/dashboard/assets/index-AbC123.css'));
    expect((await check()).failures.join()).toMatch(/one dashboard \.js and one \.css/);
  });

  it('accepts lazy-loaded page chunks but no other asset types', async () => {
    await put('dist/dashboard/assets/Media-Xy_9-a.js', 'export{}');
    await put('dist/dashboard/assets/RechartsWrapper-Q1w2e3.js', 'export{}');
    expect((await check()).failures).toEqual([]);
    await put('dist/dashboard/assets/Media-Xy_9-a.css', 'a{}');
    expect((await check()).failures.join()).toMatch(/unexpected file.*Media-Xy_9-a\.css/);
  });

  it('caps the number of dashboard chunks', async () => {
    for (let i = 0; i <= MAX_DASHBOARD_CHUNKS; i++)
      await put(`dist/dashboard/assets/Page${i}-h${i}.js`, 'export{}');
    expect((await check()).failures.join()).toMatch(/too many dashboard chunks/);
  });
});
