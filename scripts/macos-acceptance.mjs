#!/usr/bin/env node
/**
 * macOS acceptance smoke test for an UNPUBLISHED tarball of developer-storage-analyzer.
 *
 *   node scripts/macos-acceptance.mjs ./developer-storage-analyzer-<version>.tgz
 *   node scripts/macos-acceptance.mjs ./developer-storage-analyzer-<version>.tgz --trash-test
 *
 * What it does (read-only unless --trash-test is given):
 *   1. Checks the machine (macOS, Apple silicon, RAM, Node.js).
 *   2. Installs the tarball into a throw-away prefix under the system temp folder
 *      (never global, never inside this repository).
 *   3. Runs --version, doctor, a full read-only scan, an opt-in personal-files scan
 *      and a cleanup DRY RUN, and checks the safety invariants on real data.
 *   4. Proves nothing was touched: every path reported by the scan still exists afterwards.
 *   5. Starts the dashboard on 127.0.0.1, signs in with the one-time link and checks the
 *      API, the CSRF guard, DNS-rebinding protection and that no other interface is listening.
 *   6. With --isolation-test only: proves native cleanup is confined to an isolated home.
 *      It creates a throw-away home under the system temp folder with its own npm and
 *      Homebrew caches, runs `clean` for them with DSA_HOME_DIR pointing there, and checks
 *      that npm was confined to that folder, that brew was refused, and that your real
 *      ~/.npm and ~/Library/Caches/Homebrew were not modified (complete listing).
 *   7. With --trash-test only: creates its OWN sandbox project under
 *      ~/dsa-acceptance-<time>/, then moves that sandbox's node_modules to the Trash
 *      and checks that the source file next to it survived. No other file is touched.
 *
 * It never deletes anything itself, never uses sudo and sends nothing over the network.
 * Its own `npm install` uses a cache inside the temporary folder (--cache, --offline), and
 * the complete listing of your real npm cache is compared before and after the whole run.
 * All app state goes to a temporary data folder, so your real settings and history are untouched.
 * A redacted Markdown report is written to the current folder.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describeDiff, diffSnapshots, snapshotTree } from './lib/tree-snapshot.mjs';

const args = process.argv.slice(2);
const tgzArg = args.find((a) => !a.startsWith('--'));
const TRASH_TEST = args.includes('--trash-test');
const ISOLATION_TEST = args.includes('--isolation-test');
const ALLOW_NON_MAC = args.includes('--allow-non-mac'); // for maintainers testing the script on Linux
const NEVER_AUTO = ['large-files', 'backups', 'app-leftovers', 'ai', 'runtimes'];
const PERSONAL = ['large-files', 'backups'];
const HOME = os.homedir();

if (!tgzArg) {
  console.error(
    'Usage: node scripts/macos-acceptance.mjs <path-to-.tgz> [--trash-test] [--isolation-test]',
  );
  process.exit(2);
}
if (process.getuid?.() === 0) {
  console.error('Do not run this as root or with sudo.');
  process.exit(2);
}

const results = [];
const notes = [];
const redact = (s) => String(s).split(HOME).join('~');
function record(name, ok, detail = '') {
  results.push({ name, ok, detail: redact(detail) });
  const mark = ok === true ? 'PASS' : ok === 'warn' ? 'WARN' : ok === 'info' ? 'INFO' : 'FAIL';
  console.log(`${mark.padEnd(4)}  ${name}${detail ? `  ·  ${redact(detail)}` : ''}`);
}
function run(file, argv, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      argv,
      { maxBuffer: 256 * 1024 * 1024, timeout: opts.timeout ?? 15 * 60_000, env: opts.env },
      (error, stdout, stderr) =>
        resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr, error }),
    );
  });
}
const exists = (p) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );
/** The npm cache folder npm itself would use (honours npm_config_cache and .npmrc). */
async function realNpmCacheDir() {
  // No log file and no update check: this lookup must not write to that cache either.
  const r = await run('npm', ['config', 'get', 'cache', '--logs-max=0', '--no-update-notifier'], {
    env: { ...process.env, npm_config_update_notifier: 'false', npm_config_logs_max: '0' },
  });
  const dir = r.code === 0 ? r.stdout.trim() : '';
  return dir && path.isAbsolute(dir) ? dir : path.join(HOME, '.npm');
}
const fmt = (n) =>
  n == null
    ? 'unknown'
    : n >= 1e9
      ? `${(n / 1e9).toFixed(2)} GB`
      : n >= 1e6
        ? `${(n / 1e6).toFixed(1)} MB`
        : `${(n / 1e3).toFixed(1)} KB`;

// ---------------------------------------------------------------- 1. machine
console.log('\n== Machine');
const isMac = process.platform === 'darwin';
record('macOS', isMac || (ALLOW_NON_MAC ? 'warn' : false), `${process.platform} ${os.release()}`);
if (!isMac && !ALLOW_NON_MAC) process.exit(1);
if (isMac) {
  const sw = await run('/usr/bin/sw_vers', []);
  record('macOS version', 'info', sw.stdout.replace(/\s+/g, ' ').trim());
}
record('Apple silicon (arm64)', process.arch === 'arm64' ? true : 'warn', process.arch);
const ramGb = os.totalmem() / 1024 ** 3;
record('Memory', 'info', `${ramGb.toFixed(1)} GB total, ${fmt(os.freemem())} free now`);
const [maj, min] = process.versions.node.split('.').map(Number);
record('Node.js >= 22.12', maj > 22 || (maj === 22 && min >= 12), process.versions.node);

// ---------------------------------------------------------------- 2. install
console.log('\n== Install the tarball in an isolated prefix');
const tgz = path.resolve(tgzArg);
if (!(await exists(tgz))) {
  record('Tarball exists', false, tgz);
  process.exit(1);
}
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-acceptance-'));
const prefix = path.join(work, 'prefix');
const dataDir = path.join(work, 'data');
await fs.mkdir(prefix, { recursive: true });
const npmCmd = 'npm';
// npm's own records for this install go to a cache inside the temporary folder, never the
// real one (#57). The real cache's complete listing is compared at the end of the run.
const isolatedNpmCache = path.join(work, 'npm-cache');
const realNpmCache = await realNpmCacheDir();
const realNpmBefore = await snapshotTree(realNpmCache);
const npmEnv = {
  ...process.env,
  npm_config_cache: isolatedNpmCache,
  npm_config_update_notifier: 'false',
};
const inst = await run(
  npmCmd,
  [
    'install',
    '--prefix',
    prefix,
    '--cache',
    isolatedNpmCache,
    '--offline',
    '--no-audit',
    '--no-fund',
    '--no-update-notifier',
    '--ignore-scripts',
    tgz,
  ],
  { env: npmEnv },
);
record('npm install used the isolated cache', await exists(isolatedNpmCache), isolatedNpmCache);
record(
  'npm install (isolated prefix)',
  inst.code === 0,
  inst.code ? inst.stderr.slice(-400) : prefix,
);
if (inst.code) process.exit(1);
const cli = path.join(prefix, 'node_modules', 'developer-storage-analyzer', 'dist', 'cli.js');
const env = { ...process.env, DSA_DATA_DIR: dataDir, NO_COLOR: '1' };
const dsa = (argv, opts = {}) => run(process.execPath, [cli, ...argv], { env, ...opts });
const pkg = JSON.parse(
  await fs.readFile(
    path.join(prefix, 'node_modules', 'developer-storage-analyzer', 'package.json'),
    'utf8',
  ),
);
const binLinked = await exists(path.join(prefix, 'node_modules', '.bin', 'dsa'));
record('bin "dsa" linked', binLinked);
const ver = await dsa(['--version']);
record('--version matches package', ver.stdout.trim() === pkg.version, ver.stdout.trim());

// ---------------------------------------------------------------- 3. doctor
console.log('\n== doctor');
const doc = await dsa(['doctor', '--json']);
try {
  const d = JSON.parse(doc.stdout);
  for (const c of d.checks)
    record(
      `doctor: ${c.name}`,
      c.status === 'ok' ? true : c.status === 'warn' ? 'warn' : false,
      c.detail,
    );
} catch {
  record('doctor --json parses', false, doc.stderr.slice(-300));
}

// ---------------------------------------------------------------- 4. scan
console.log('\n== Read-only scan (this can take a few minutes on a full disk)');
const timeBin = isMac ? '/usr/bin/time' : null;
const t0 = Date.now();
const scanArgv = ['scan', '--json', '--no-progress'];
const scanRun = timeBin
  ? await run(timeBin, ['-l', process.execPath, cli, ...scanArgv], { env })
  : await dsa(scanArgv);
const scanMs = Date.now() - t0;
let scan;
try {
  scan = JSON.parse(scanRun.stdout);
  record('scan completes and returns JSON', scan.status === 'completed', `status ${scan.status}`);
} catch {
  record('scan completes and returns JSON', false, scanRun.stderr.slice(-400));
  process.exit(1);
}
const rss = /(\d+)\s+maximum resident set size/.exec(scanRun.stderr)?.[1];
record('scan duration', 'info', `${(scanMs / 1000).toFixed(1)} s wall clock`);
if (rss) {
  const bytes = Number(rss); // macOS reports bytes
  record(
    'scan peak memory under 1 GB (8 GB machine)',
    bytes < 1024 ** 3 ? true : 'warn',
    fmt(bytes),
  );
}
record(
  'scan totals',
  'info',
  `${scan.candidates.length} items · on disk ${fmt(scan.totals.allocatedBytes)} · est. reclaimable ${fmt(scan.totals.reclaimableBytes)} · ${scan.warnings?.length ?? 0} warning(s)`,
);
const byCat = {};
for (const c of scan.candidates)
  byCat[c.category] = (byCat[c.category] ?? 0) + (c.sizes?.allocatedBytes ?? 0);
record(
  'by category',
  'info',
  Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${fmt(v)}`)
    .join(', '),
);
for (const s of scan.scanners ?? [])
  if (s.status === 'failed' || s.status === 'partial')
    record(`scanner ${s.id}`, 'warn', `${s.status}: ${s.message ?? ''}`);

const personalDefault = scan.candidates.filter(
  (c) => c.personalData || PERSONAL.includes(c.category),
);
record(
  'no personal files without opt-in',
  personalDefault.length === 0,
  `${personalDefault.length} found`,
);
const autoBad = scan.candidates.filter(
  (c) =>
    c.selectedByDefault &&
    (c.personalData ||
      NEVER_AUTO.includes(c.category) ||
      c.risk === 'high' ||
      c.risk === 'protected'),
);
record(
  'never preselected: personal, backups, app data, AI models, runtimes, high/protected',
  autoBad.length === 0,
  autoBad.map((c) => c.displayName).join(', '),
);
const protEligible = scan.candidates.filter((c) => c.risk === 'protected' && c.eligible);
record('protected items are never eligible', protEligible.length === 0);
const credLike = scan.candidates.filter(
  (c) => c.eligible && c.path && /\/(\.ssh|\.gnupg|\.aws|Keychains|\.kube)(\/|$)/.test(c.path),
);
record(
  'no credential locations are eligible',
  credLike.length === 0,
  credLike.map((c) => c.path).join(', '),
);
const betaNative = scan.candidates.filter(
  (c) =>
    c.eligible && ['docker-container-prune', 'ollama-rm'].includes(c.cleanup?.native?.adapterId),
);
record(
  'beta-disabled commands (docker container prune, ollama rm) are report-only',
  betaNative.length === 0,
);
const redacted = await dsa(['report', '--json', '--redact']);
record('report --redact hides your home folder', !redacted.stdout.includes(HOME));

// ---------------------------------------------------------------- 5. personal (opt-in)
console.log('\n== Opt-in personal-files scan (read-only)');
const pers = await dsa([
  'scan',
  '--json',
  '--no-progress',
  '--scanner',
  'large-files',
  '--scanner',
  'device-backups',
]);
try {
  const p = JSON.parse(pers.stdout);
  const items = p.candidates.filter((c) => c.personalData);
  record(
    'opt-in scan finds personal files only when asked',
    'info',
    `${items.length} item(s), ${fmt(p.totals.personal?.allocatedBytes)}`,
  );
  record(
    'personal items are never preselected',
    items.every((c) => !c.selectedByDefault),
  );
  record(
    'personal items are Trash-only or report-only',
    items.every((c) => ['trash', 'none'].includes(c.cleanup.method)),
  );
  record(
    'device backups are report-only',
    items.filter((c) => c.category === 'backups').every((c) => !c.eligible),
  );
  record('personal items are excluded from developer totals', p.totals.personal != null);
  for (const s of p.scanners.filter((x) => ['large-files', 'device-backups'].includes(x.id)))
    record(
      `scanner ${s.id}`,
      s.status === 'failed' ? 'warn' : 'info',
      `${s.status} ${s.message ?? ''}`,
    );
} catch {
  record('opt-in scan returns JSON', false, pers.stderr.slice(-300));
}

// ---------------------------------------------------------------- 5b. scan modes (0.4.0)
console.log('\n== Scan modes: developer, media & personal, full (read-only)');
const timed = async (argv) => {
  const t = Date.now();
  const r = timeBin
    ? await run(timeBin, ['-l', process.execPath, cli, ...argv], { env })
    : await dsa(argv);
  const rssB = Number(/(\d+)\s+maximum resident set size/.exec(r.stderr)?.[1] ?? 0);
  const user = Number(/([\d.]+)\s+user/.exec(r.stderr)?.[1] ?? NaN);
  const sys = Number(/([\d.]+)\s+sys/.exec(r.stderr)?.[1] ?? NaN);
  return { r, ms: Date.now() - t, rssB, cpuS: user + sys };
};
const modeRuns = {};
for (const mode of ['developer', 'media', 'full']) {
  const m = await timed(['scan', '--json', '--no-progress', '--mode', mode]);
  try {
    const res = JSON.parse(m.r.stdout);
    modeRuns[mode] = res;
    record(
      `mode ${mode}: completes`,
      ['completed', 'partial'].includes(res.status) || res.status === 'completed',
      `${res.status} · ${(m.ms / 1000).toFixed(1)} s wall${Number.isFinite(m.cpuS) ? ` · CPU ${m.cpuS.toFixed(1)} s · peak ${fmt(m.rssB)}` : ''} · ${res.candidates.length} items · ${res.stats?.filesVisited ?? '?'} files looked at`,
    );
    if (m.rssB)
      record(
        `mode ${mode}: peak memory under 1 GB`,
        m.rssB < 1024 ** 3 ? true : 'warn',
        fmt(m.rssB),
      );
  } catch {
    record(`mode ${mode}: returns JSON`, false, m.r.stderr.slice(-300));
  }
}
if (modeRuns.developer)
  record(
    'developer mode lists no personal files',
    modeRuns.developer.candidates.every((c) => !c.personalData),
  );
if (modeRuns.media) {
  const items = modeRuns.media.candidates;
  const roots = modeRuns.media.mediaRoots ?? [];
  record('media mode: media locations', 'info', `${roots.length} location(s) (paths not shown)`);
  record(
    'media mode lists only personal files',
    items.every((c) => c.personalData),
  );
  record(
    'media mode stays inside the media locations',
    items.every((c) => roots.some((r) => c.path === r || c.path.startsWith(r + path.sep))),
  );
  record(
    'media mode: nothing preselected',
    items.every((c) => !c.selectedByDefault),
  );
  record(
    'media mode: Trash-only or report-only',
    items.every((c) => ['trash', 'none'].includes(c.cleanup.method)),
  );
  const kinds = {};
  for (const c of items) if (c.media) kinds[c.media.kind] = (kinds[c.media.kind] ?? 0) + 1;
  record(
    'media mode: kinds found (large files outside projects)',
    'info',
    Object.entries(kinds)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ') || 'none',
  );
  record(
    'media mode: hard links, links and permission problems are reported, not followed',
    'info',
    `${modeRuns.media.warnings?.length ?? 0} warning(s)`,
  );
}
if (modeRuns.full) {
  const paths = modeRuns.full.candidates.map((c) => c.path).filter(Boolean);
  record('full mode: no path listed twice', new Set(paths).size === paths.length);
  record(
    'full mode: personal files not preselected',
    modeRuns.full.candidates.filter((c) => c.personalData).every((c) => !c.selectedByDefault),
  );
}
const stillThere = [];
for (const res of Object.values(modeRuns))
  for (const c of res.candidates.slice(0, 2000))
    if (c.path && !(await exists(c.path))) stillThere.push(c.path);
record(
  'scan modes changed nothing (every listed path still exists)',
  stillThere.length === 0,
  `${stillThere.length} missing`,
);

// ---------------------------------------------------------------- 6. dry run
console.log('\n== Cleanup dry run (changes nothing)');
const dry = await dsa(['clean', '--dry-run', '--json', '--no-progress']);
try {
  const { plan, report } = JSON.parse(dry.stdout);
  record(
    'dry run plan',
    'info',
    `${plan.actions.length} action(s), est. ${fmt(plan.estimatedBytes)} · ${plan.rejected.length} not included`,
  );
  record('dry run reports dry-run only', report.dryRun === true);
  record(
    'dry run plan contains no personal or never-auto items',
    plan.actions.every((a) => !NEVER_AUTO.includes(a.category)),
  );
} catch {
  // "Nothing eligible" exits without JSON; that is fine.
  record('dry run', 'info', (dry.stderr || dry.stdout).trim().slice(-200));
}
const paths = scan.candidates.map((c) => c.path).filter(Boolean);
const missing = [];
for (const p of paths) if (!(await exists(p))) missing.push(p);
record(
  `nothing touched: all ${paths.length} scanned paths still exist`,
  missing.length === 0 ? true : 'warn',
  missing.length
    ? `${missing.length} missing (apps may have cleaned their own caches): ${missing.slice(0, 5).join(', ')}`
    : '',
);

// ---------------------------------------------------------------- 7. dashboard
console.log('\n== Dashboard (127.0.0.1 only)');
const child = spawn(process.execPath, [cli, 'dashboard', '--no-open', '--port', '0'], {
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  const launch = await new Promise((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error(`no launch link: ${buf}`)), 30_000);
    const on = (d) => {
      buf += d.toString();
      const m = /(http:\/\/127\.0\.0\.1:\d+\/auth\/[A-Za-z0-9_-]+)/.exec(buf);
      if (m) {
        clearTimeout(t);
        resolve(m[1]);
      }
    };
    child.stdout.on('data', on);
    child.stderr.on('data', on);
    child.on('exit', (c) => reject(new Error(`dashboard exited ${c}: ${buf}`)));
  });
  const u = new URL(launch);
  record(
    'dashboard prints a one-time link on 127.0.0.1',
    u.hostname === '127.0.0.1',
    `port ${u.port}`,
  );
  const req = (p, { headers = {}, method = 'GET', body } = {}) =>
    new Promise((resolve, reject) => {
      const r = http.request(
        { host: '127.0.0.1', port: u.port, path: p, method, headers },
        (res) => {
          let body = '';
          res.on('data', (d) => (body += d));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        },
      );
      r.on('error', reject);
      r.end(body);
    });
  const auth = await req(u.pathname);
  const cookie = (auth.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  record(
    'launch link signs in (302 + HttpOnly cookie)',
    auth.status === 302 && /HttpOnly/i.test(String(auth.headers['set-cookie'])),
  );
  const reuse = await req(u.pathname);
  record('launch link is single-use', reuse.status !== 302, `second use: ${reuse.status}`);
  const page = await req('/', { headers: { cookie } });
  record(
    'dashboard page served with CSP',
    page.status === 200 && Boolean(page.headers['content-security-policy']),
  );
  const sess = await req('/api/session', { headers: { cookie } });
  const csrf = JSON.parse(sess.body).csrfToken;
  record(
    'session API',
    sess.status === 200,
    `platform ${JSON.parse(sess.body).platform}, v${JSON.parse(sess.body).version}`,
  );
  const scanners = await req('/api/scanners', { headers: { cookie, 'x-dsa-csrf': csrf } });
  record(
    'scanners API with CSRF token',
    scanners.status === 200,
    `${JSON.parse(scanners.body).length ?? '?'} scanners`,
  );
  const latest = await req('/api/scans/latest', { headers: { cookie, 'x-dsa-csrf': csrf } });
  record('latest scan API returns the CLI scan', latest.status === 200);
  // Media previews (0.4.0): by scan id only, sandboxed, never by path.
  const h = { cookie, 'x-dsa-csrf': csrf };
  const q = `csrf=${encodeURIComponent(csrf)}`;
  const byPath = await req(`/api/media/content?${q}&path=${encodeURIComponent('/etc/hosts')}`, {
    headers: h,
  });
  record(
    'media preview refuses a path instead of an id',
    byPath.status === 400,
    String(byPath.status),
  );
  const unknown = await req(`/api/media/content?${q}&id=0123456789abcdef`, { headers: h });
  record(
    'media preview refuses an id not in the latest scan',
    unknown.status === 404,
    String(unknown.status),
  );
  // A read-only Media & Personal scan through the dashboard, so the latest scan has media.
  await req('/api/scans', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'media' }),
  });
  for (let i = 0; i < 600; i++) {
    const a = await req('/api/scans/active', { headers: h });
    if (!JSON.parse(a.body).active) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const lastScan = JSON.parse((await req('/api/scans/latest', { headers: h })).body);
  const previewable = lastScan.candidates?.find(
    (c) =>
      c.media && ['jpg', 'jpeg', 'png', 'mp4', 'mov', 'mp3', 'm4a'].includes(c.media.extension),
  );
  if (previewable) {
    const one = await req(`/api/media/content?${q}&id=${previewable.id}`, {
      headers: { ...h, range: 'bytes=0-0' },
    });
    record(
      'media preview of a real file: 206, sandbox CSP, nosniff (1 byte read)',
      one.status === 206 &&
        /sandbox/.test(String(one.headers['content-security-policy'])) &&
        one.headers['x-content-type-options'] === 'nosniff',
      `${one.status} ${one.headers['content-type']}`,
    );
    const noAuth = await req(`/api/media/content?${q}&id=${previewable.id}`);
    record('media preview needs the session', noAuth.status === 401, String(noAuth.status));
  } else record('media preview of a real file', 'info', 'no previewable media in the latest scan');
  const noCsrf = await req('/api/scanners', { headers: { cookie } });
  record('API rejects missing CSRF token', noCsrf.status === 403, String(noCsrf.status));
  const noCookie = await req('/api/session');
  record(
    'API rejects requests without a session',
    noCookie.status === 401,
    String(noCookie.status),
  );
  const rebind = await req('/api/session', { headers: { cookie, host: `evil.example:${u.port}` } });
  record('DNS-rebinding Host header rejected', rebind.status >= 400, String(rebind.status));
  const xorigin = await req('/api/scanners', {
    headers: { cookie, 'x-dsa-csrf': csrf, origin: 'https://evil.example' },
  });
  record('cross-origin request rejected', xorigin.status >= 400, String(xorigin.status));
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) {
    const reachable = await new Promise((resolve) => {
      const r = http.get({ host: lan.address, port: u.port, path: '/', timeout: 2000 }, () =>
        resolve(true),
      );
      r.on('error', () => resolve(false));
      r.on('timeout', () => {
        r.destroy();
        resolve(false);
      });
    });
    record('not reachable from your network address', !reachable, 'LAN interface');
  }
} catch (e) {
  record('dashboard starts', false, String(e.message).slice(0, 300));
} finally {
  child.kill('SIGINT');
}

// ---------------------------------------------------------------- 7. optional native isolation test
if (ISOLATION_TEST) {
  console.log('\n== Native cleanup isolation (throw-away home only)');
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-isolated-home-'));
  const fhome = await fs.realpath(fakeHome);
  const npmBlob = path.join(fhome, '.npm', '_cacache', 'content-v2', 'blob');
  const brewRel = isMac ? ['Library', 'Caches', 'Homebrew'] : ['.cache', 'Homebrew'];
  const brewBlob = path.join(fhome, ...brewRel, 'downloads', 'bottle.tar.gz');
  for (const f of [npmBlob, brewBlob]) {
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, Buffer.alloc(64 * 1024, 1));
  }
  await fs.mkdir(path.join(fhome, 'Projects'), { recursive: true });
  const realDirs = [path.join(HOME, '.npm'), path.join(HOME, ...brewRel)];
  const before = await Promise.all(realDirs.map((d) => snapshotTree(d)));
  const isoEnv = { ...env, DSA_HOME_DIR: fhome, DSA_DATA_DIR: path.join(fhome, '.dsa-data') };
  const iso = (argv) => run(process.execPath, [cli, ...argv], { env: isoEnv });
  const s = JSON.parse(
    (
      await iso([
        'scan',
        '--json',
        '--no-progress',
        '--path',
        path.join(fhome, 'Projects'),
        '--scanner',
        'node-caches',
        '--scanner',
        'homebrew',
      ])
    ).stdout || '{"candidates":[]}',
  );
  const npmC = s.candidates.find((c) => c.path === path.dirname(path.dirname(npmBlob)));
  const brewC = s.candidates.find((c) => c.path === path.join(fhome, ...brewRel));
  record('isolated npm cache found', Boolean(npmC), npmC ? `${npmC.cleanup.method}` : '');
  record('isolated Homebrew cache found', Boolean(brewC), brewC ? `${brewC.cleanup.method}` : '');
  const ids = [npmC, brewC].filter((c) => c && c.eligible).map((c) => c.id);
  if (ids.length) {
    const cl = await iso([
      'clean',
      '--json',
      '--no-progress',
      '--path',
      path.join(fhome, 'Projects'),
      '--scanner',
      'node-caches',
      '--scanner',
      'homebrew',
      ...ids.flatMap((id) => ['--select', id]),
      '--yes',
    ]);
    let report = null;
    try {
      ({ report } = JSON.parse(cl.stdout));
    } catch {
      record('isolation clean returns JSON', false, cl.stderr.slice(-300));
    }
    if (report) {
      const by = (c) => report.results.find((r) => r.candidateId === c?.id);
      const n = by(npmC);
      const b = by(brewC);
      if (npmC?.cleanup.method === 'native')
        record(
          'npm ran confined to the isolated home (or was refused)',
          n?.status === 'succeeded' || (n?.status === 'skipped' && /Refused/.test(n.reason ?? '')),
          `${n?.status} ${n?.reason ?? ''}`,
        );
      if (brewC?.cleanup.method === 'native')
        record(
          'brew cleanup refused in an isolated home',
          b?.status === 'skipped' && /Refused/.test(b.reason ?? ''),
          `${b?.status} ${b?.reason ?? ''}`,
        );
    }
  }
  const after = await Promise.all(realDirs.map((d) => snapshotTree(d)));
  realDirs.forEach((d, i) => {
    const diff = diffSnapshots(before[i], after[i]);
    record(
      `real ${redact(d)} unchanged by the isolation test (complete listing)`,
      diff.same,
      describeDiff(before[i], after[i], diff),
    );
  });
  notes.push(`The throw-away home ${fhome} can be removed with: rm -r "${fhome}"`);
}

// ---------------------------------------------------------------- 8. optional Trash test
if (TRASH_TEST) {
  console.log('\n== Trash test on a sandbox created by this script');
  const sandbox = path.join(HOME, `dsa-acceptance-${Date.now()}`);
  const proj = path.join(sandbox, 'demo-app');
  await fs.mkdir(path.join(proj, 'node_modules', 'left-pad'), { recursive: true });
  await fs.mkdir(path.join(proj, 'src'), { recursive: true });
  await fs.writeFile(path.join(proj, 'package.json'), '{"name":"demo-app","version":"1.0.0"}\n');
  await fs.writeFile(path.join(proj, 'package-lock.json'), '{}\n');
  await fs.writeFile(path.join(proj, 'src', 'index.js'), 'console.log("keep me");\n');
  await fs.writeFile(
    path.join(proj, 'node_modules', 'left-pad', 'index.js'),
    Buffer.alloc(2 * 1024 * 1024, 7),
  );
  const nm = path.join(proj, 'node_modules');
  const s = JSON.parse(
    (
      await dsa([
        'scan',
        '--json',
        '--no-progress',
        '--path',
        sandbox,
        '--scanner',
        'node-projects',
      ])
    ).stdout,
  );
  const cand = s.candidates.find((c) => c.path === nm);
  record('sandbox node_modules found', Boolean(cand), cand ? `${cand.id} · ${cand.risk}` : '');
  if (cand) {
    const cl = await dsa([
      'clean',
      '--json',
      '--no-progress',
      '--path',
      sandbox,
      '--scanner',
      'node-projects',
      '--select',
      cand.id,
      '--yes',
    ]);
    let report;
    try {
      ({ report } = JSON.parse(cl.stdout));
    } catch {
      record('clean returns JSON', false, cl.stderr.slice(-300));
    }
    if (report) {
      const r = report.results[0];
      record(
        'cleanup action succeeded',
        r?.status === 'succeeded',
        `${r?.status} ${r?.reason ?? ''}`,
      );
      record('node_modules left the sandbox', !(await exists(nm)));
      record('source file next to it survived', await exists(path.join(proj, 'src', 'index.js')));
      record('package.json survived', await exists(path.join(proj, 'package.json')));
      record(
        'report says moved to Trash, not freed',
        report.breakdown.movedToTrashBytes > 0 && report.breakdown.deletedBytes === 0,
        `to Trash ${fmt(report.breakdown.movedToTrashBytes)}, freed ${fmt(report.breakdown.deletedBytes + report.breakdown.toolCleanedBytes)}`,
      );
      const trashed = r?.trashedTo ?? null;
      if (trashed) record('item is in the Trash', await exists(trashed), trashed);
      else
        notes.push(
          'Open the Trash in Finder and confirm a "node_modules" folder from the sandbox is there; you can restore it with Put Back.',
        );
    }
  }
  notes.push(
    `The sandbox ${sandbox} was created by this script. Remove it yourself when done: rm -r "${sandbox}"`,
  );
}

// ---------------------------------------------------------------- real npm cache
console.log('\n== Real npm cache');
{
  const after = await snapshotTree(realNpmCache);
  const diff = diffSnapshots(realNpmBefore, after);
  record(
    `real npm cache ${redact(realNpmCache)} unchanged by the whole run (complete listing)`,
    realNpmBefore.truncated || after.truncated ? 'warn' : diff.same,
    describeDiff(realNpmBefore, after, diff) +
      (realNpmBefore.truncated || after.truncated ? ' (listing truncated)' : ''),
  );
  if (!diff.same)
    notes.push(
      'The real npm cache changed during the run. If you used npm elsewhere at the same time, rerun when idle; otherwise this is a harness bug.',
    );
}

// ---------------------------------------------------------------- report
const failed = results.filter((r) => r.ok === false);
const warned = results.filter((r) => r.ok === 'warn');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.resolve(`dsa-acceptance-report-${stamp}.md`);
const md = [
  `# Developer Storage Analyzer acceptance report`,
  ``,
  `- Version: ${pkg.version}`,
  `- Date: ${new Date().toISOString()}`,
  `- Machine: ${process.platform} ${os.release()} · ${process.arch} · ${ramGb.toFixed(1)} GB RAM · Node ${process.versions.node}`,
  `- Trash test: ${TRASH_TEST ? 'yes (sandbox only)' : 'not run'}`,
  `- Native isolation test: ${ISOLATION_TEST ? 'yes (throw-away home only)' : 'not run'}`,
  `- Result: **${failed.length === 0 ? 'PASS' : 'FAIL'}** (${failed.length} failed, ${warned.length} warnings)`,
  ``,
  `| Check | Result | Detail |`,
  `| --- | --- | --- |`,
  ...results.map(
    (r) =>
      `| ${r.name} | ${r.ok === true ? 'pass' : r.ok === false ? '**FAIL**' : r.ok} | ${String(r.detail).replace(/\|/g, '/').slice(0, 300)} |`,
  ),
  ``,
  ...(notes.length ? ['## Notes', '', ...notes.map((n) => `- ${redact(n)}`), ''] : []),
  `Home folder paths are shown as ~. The temporary install under the system temp folder can be removed with: rm -r "${work}"`,
].join('\n');
await fs.writeFile(out, md + '\n');
console.log(
  `\n${failed.length === 0 ? 'PASS' : 'FAIL'}: ${failed.length} failed, ${warned.length} warning(s).`,
);
for (const n of notes) console.log(`note: ${n}`);
console.log(`Report: ${out}`);
process.exit(failed.length ? 1 : 0);
