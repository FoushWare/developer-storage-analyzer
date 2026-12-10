// Packs dist/package with `npm pack`, installs the tarball into a clean temporary
// directory outside the workspace and smoke-tests the installed CLI.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'dist', 'package');
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-pack-'));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

try {
  const packJson = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', work], {
      cwd: pkgDir,
      encoding: 'utf8',
    }),
  );
  const info = packJson[0];
  const tarball = path.join(work, info.filename);
  check(
    'npm pack',
    true,
    `${info.filename}, ${(info.size / 1024).toFixed(0)} KB packed, ${(info.unpackedSize / 1024).toFixed(0)} KB unpacked, ${info.files.length} files`,
  );
  const files = info.files.map((f) => f.path);
  check('contains CLI bundle', files.includes('dist/cli.js'));
  check(
    'contains LICENSE, README, CHANGELOG and THIRD_PARTY_NOTICES',
    ['LICENSE', 'README.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md'].every((f) =>
      files.includes(f),
    ),
  );
  const notices = await fs.readFile(path.join(pkgDir, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  check(
    'third-party notices cover bundled runtime libraries',
    ['commander@', 'zod@', 'react@', 'react-dom@', 'recharts@'].every((n) =>
      notices.includes(`## ${n}`),
    ),
  );
  const hasDashboard = files.includes('dist/dashboard/index.html');
  check(
    'contains production dashboard assets',
    hasDashboard,
    hasDashboard ? '' : 'dist/dashboard/index.html missing',
  );
  check(
    'no source maps / tests / env files',
    !files.some((f) => /\.map$|\.test\.|(^|\/)\.env/.test(f)),
  );
  check('unpacked size under 5 MB', info.unpackedSize < 5 * 1024 * 1024);

  // README images must load for logged-out npm visitors: every image is a jsDelivr URL
  // pinned to this exact version and names a file that is inside this tarball.
  const readmeText = await fs.readFile(path.join(pkgDir, 'README.md'), 'utf8');
  const imageRefs = [...readmeText.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)].map((m) => m[1]);
  const cdnPrefix = `https://cdn.jsdelivr.net/npm/${info.name}@${info.version}/`;
  const badImages = imageRefs.filter(
    (u) => !u.startsWith(cdnPrefix) || !files.includes(u.slice(cdnPrefix.length)),
  );
  check(
    'README images are version-pinned and shipped in the package',
    imageRefs.length > 0 && badImages.length === 0,
    badImages.slice(0, 3).join('; '),
  );

  // Private path / secret scan over packed text files.
  const extract = path.join(work, 'extract');
  await fs.mkdir(extract);
  execFileSync('tar', ['-xzf', tarball, '-C', extract]);
  let leaks = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(extract, 'package', f), 'utf8').catch(() => '');
    for (const pattern of [
      root + '/',
      os.homedir() + '/',
      /\/Users\/[a-z][\w.-]+\//,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /\bghp_[A-Za-z0-9]{20,}/,
      /\bnpm_[A-Za-z0-9]{20,}/,
      /AKIA[0-9A-Z]{16}/,
    ]) {
      if (
        typeof pattern === 'string'
          ? pattern.length > 1 && text.includes(pattern)
          : pattern.test(text)
      )
        leaks.push(`${f}: ${pattern}`);
    }
  }
  check('no private machine paths or secrets', leaks.length === 0, leaks.slice(0, 5).join('; '));

  // Clean install outside the workspace.
  const app = path.join(work, 'consumer');
  await fs.mkdir(app);
  await fs.writeFile(path.join(app, 'package.json'), '{"name":"consumer","private":true}');
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', tarball], {
    cwd: app,
    stdio: 'pipe',
  });
  const bin = path.join(app, 'node_modules', '.bin', 'developer-storage-analyzer');
  const run = (args, env = {}) => {
    try {
      return {
        code: 0,
        out: execFileSync(bin, args, {
          cwd: app,
          encoding: 'utf8',
          env: { ...process.env, ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      };
    } catch (e) {
      return { code: e.status, out: String(e.stdout ?? '') + String(e.stderr ?? '') };
    }
  };
  const installedDeps = await fs
    .readdir(path.join(app, 'node_modules'))
    .then((d) => d.filter((x) => !x.startsWith('.')));
  check(
    'installs with no runtime dependencies',
    installedDeps.length === 1,
    installedDeps.join(','),
  );
  const version = run(['--version']);
  check(
    '--version',
    version.code === 0 && /^\d+\.\d+\.\d+/.test(version.out.trim()),
    version.out.trim(),
  );
  const help = run(['--help']);
  check('--help', help.code === 0 && help.out.includes('scan') && help.out.includes('dashboard'));

  // Scan a small fixture with isolated data/home.
  const home = path.join(work, 'home');
  await fs.mkdir(path.join(home, 'Projects', 'app', 'node_modules', 'x'), { recursive: true });
  await fs.writeFile(path.join(home, 'Projects', 'app', 'package.json'), '{}');
  await fs.writeFile(path.join(home, 'Projects', 'app', 'package-lock.json'), '{}');
  await fs.writeFile(
    path.join(home, 'Projects', 'app', 'node_modules', 'x', 'i.js'),
    'x'.repeat(5000),
  );
  const env = { DSA_HOME_DIR: home, DSA_DATA_DIR: path.join(work, 'data') };
  const scan = run(['scan', '--json', '--path', path.join(home, 'Projects')], env);
  let parsed = null;
  try {
    parsed = JSON.parse(scan.out);
  } catch {
    /* handled below */
  }
  check(
    'scanners load and scan --json works',
    Boolean(parsed && parsed.candidates.some((c) => c.displayName === 'app/node_modules')),
    parsed
      ? `${parsed.candidates.length} candidates, ${parsed.scanners.length} scanners`
      : scan.out.slice(0, 200),
  );
  const doctor = run(['doctor', '--json'], env);
  check('doctor', [0, 1].includes(doctor.code) && doctor.out.includes('"checks"'));

  if (hasDashboard) {
    const ok = await new Promise((resolve) => {
      const child = spawn(bin, ['dashboard', '--no-open', '--port', '0'], {
        cwd: app,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let buf = '';
      const timer = setTimeout(() => {
        child.kill('SIGINT');
        resolve({ ok: false, detail: `timeout: ${buf.slice(0, 300)}` });
      }, 15000);
      const onData = async (d) => {
        buf += d;
        const m = /(http:\/\/127\.0\.0\.1:\d+)\/auth\/([A-Za-z0-9_-]+)/.exec(buf);
        if (!m) return;
        child.stdout.off('data', onData);
        child.stderr.off('data', onData);
        try {
          const auth = await fetch(`${m[1]}/auth/${m[2]}`, { redirect: 'manual' });
          const cookie = auth.headers.get('set-cookie')?.split(';')[0] ?? '';
          const index = await fetch(`${m[1]}/`, { headers: { cookie } });
          const html = await index.text();
          const session = await fetch(`${m[1]}/api/session`, { headers: { cookie } });
          const sess = await session.json();
          const settings = await fetch(`${m[1]}/api/settings`, {
            headers: { cookie, 'x-dsa-csrf': sess.csrfToken },
          });
          const anon = await fetch(`${m[1]}/api/settings`);
          clearTimeout(timer);
          child.kill('SIGINT');
          resolve({
            ok:
              auth.status === 302 &&
              html.includes('<div id="root">') &&
              settings.status === 200 &&
              anon.status === 401,
            detail: `auth ${auth.status}, index ${index.status}, api ${settings.status}, unauthenticated ${anon.status}`,
          });
        } catch (e) {
          clearTimeout(timer);
          child.kill('SIGINT');
          resolve({ ok: false, detail: String(e) });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
    });
    check('dashboard launches and local API works from the installed package', ok.ok, ok.detail);
  }

  // The macOS acceptance harness must keep its own npm records out of the real npm cache
  // (#57). Run it against this tarball with a sentinel home and compare that home's npm
  // cache afterwards. The harness refuses to run as root, so this is skipped there.
  if (process.getuid?.() === 0) {
    console.log('SKIP  acceptance harness leaves the real npm cache untouched (running as root)');
  } else {
    const sentinelHome = path.join(work, 'sentinel-home');
    const sentinel = path.join(sentinelHome, '.npm', '_cacache', 'index-v5', 'sentinel');
    await fs.mkdir(path.dirname(sentinel), { recursive: true });
    await fs.writeFile(sentinel, 'sentinel\n');
    const harnessCwd = path.join(work, 'harness');
    await fs.mkdir(harnessCwd);
    const env = { ...process.env, HOME: sentinelHome };
    delete env.npm_config_cache;
    delete env.NPM_CONFIG_CACHE;
    const harness = await new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        [path.join(root, 'scripts', 'macos-acceptance.mjs'), tarball, '--allow-non-mac'],
        { cwd: harnessCwd, env, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => resolve({ code, out }));
    });
    const listFiles = async (dir) =>
      (await fs.readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((e) => !e.isDirectory())
        .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
        .sort();
    const npmFiles = await listFiles(path.join(sentinelHome, '.npm'));
    const reported = /PASS\s+real npm cache .* unchanged by the whole run/.test(harness.out);
    check(
      'acceptance harness leaves the real npm cache untouched',
      npmFiles.join(',') === '_cacache/index-v5/sentinel' && reported,
      `harness exit ${harness.code}; sentinel npm cache files: ${npmFiles.join(', ')}${reported ? '' : '; unchanged check not reported as PASS'}`,
    );
  }
} finally {
  await fs.rm(work, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} packaging checks passed`);
process.exitCode = failed.length ? 1 : 0;
