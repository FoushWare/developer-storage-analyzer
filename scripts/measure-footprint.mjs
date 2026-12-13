#!/usr/bin/env node
/**
 * Footprint measurements for the built package (never touches your real home folder).
 *
 *   pnpm build && node scripts/measure-footprint.mjs [--runs 10] [--browser]
 *
 * Reports:
 * - package: packed tarball size, unpacked size and file count (`npm pack --dry-run --json`);
 * - dashboard assets: bytes and gzip bytes of the initial JS/CSS the page loads, plus any
 *   lazily loaded chunks;
 * - CLI startup: wall time of `dsa --version` (median of N runs);
 * - dashboard startup: time from spawn until the server prints its URL, and the server's
 *   RSS once it is idle (Linux /proc only; null elsewhere);
 * - with --browser: time until the dashboard shows its first page in headless Chromium
 *   (launch scan disabled, empty synthetic home) and the server RSS after that.
 * Results depend on the machine: report them with the environment line.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const RUNS = arg('runs', 10);
const BROWSER = process.argv.includes('--browser');
const pkgDir = path.resolve('dist/package');
const cli = path.join(pkgDir, 'dist/cli.js');
await fs.access(cli).catch(() => {
  console.error('Build first: pnpm build');
  process.exit(1);
});

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

async function rssMb(pid) {
  try {
    const status = await fs.readFile(`/proc/${pid}/status`, 'utf8');
    const m = /VmRSS:\s+(\d+) kB/.exec(status);
    return m ? Math.round(Number(m[1]) / 102.4) / 10 : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ package
const pack = JSON.parse(
  execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: pkgDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
)[0];

// ------------------------------------------------------------------ dashboard assets
const dashDir = path.join(pkgDir, 'dist/dashboard');
const html = await fs.readFile(path.join(dashDir, 'index.html'), 'utf8');
const initial = [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.(?:js|css))"/g)].map(
  (m) => m[1],
);
const assetFiles = (await fs.readdir(path.join(dashDir, 'assets'))).map((f) => `assets/${f}`);
const sizeOf = async (rel) => {
  const buf = await fs.readFile(path.join(dashDir, rel));
  return { file: rel, bytes: buf.length, gzipBytes: zlib.gzipSync(buf, { level: 9 }).length };
};
const initialAssets = await Promise.all(initial.map(sizeOf));
const lazyAssets = await Promise.all(
  assetFiles.filter((f) => /\.(js|css)$/.test(f) && !initial.includes(f)).map(sizeOf),
);
const sum = (a, k) => a.reduce((x, y) => x + y[k], 0);

// ------------------------------------------------------------------ CLI startup
const sandbox = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-measure-')));
const env = {
  ...process.env,
  DSA_HOME_DIR: path.join(sandbox, 'home'),
  DSA_DATA_DIR: path.join(sandbox, 'data'),
  NO_COLOR: '1',
};
await fs.mkdir(env.DSA_HOME_DIR, { recursive: true });
await fs.mkdir(env.DSA_DATA_DIR, { recursive: true });
// No launch scan: startup is measured on its own.
await fs.writeFile(
  path.join(env.DSA_DATA_DIR, 'settings.json'),
  JSON.stringify({ schemaVersion: 1, autoScanOnLaunch: false }),
);

const versionRuns = [];
for (let i = 0; i < RUNS; i++) {
  const t0 = performance.now();
  execFileSync(process.execPath, [cli, '--version'], { env, stdio: 'ignore' });
  versionRuns.push(Math.round(performance.now() - t0));
}

// ------------------------------------------------------------------ dashboard startup
async function startDashboard() {
  const t0 = performance.now();
  const child = spawn(process.execPath, [cli, 'dashboard', '--no-open', '--port', '0'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const link = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = /sign in: (http\S+)/.exec(out);
      if (m) resolve(m[1]);
    });
    child.on('exit', (c) => reject(new Error(`dashboard exited ${c}`)));
  });
  return { child, link, readyMs: Math.round(performance.now() - t0) };
}

const dashRuns = [];
for (let i = 0; i < Math.min(RUNS, 5); i++) {
  const d = await startDashboard();
  await new Promise((r) => setTimeout(r, 500));
  dashRuns.push({ readyMs: d.readyMs, idleRssMb: await rssMb(d.child.pid) });
  d.child.kill('SIGINT');
  await new Promise((r) => d.child.on('exit', r));
}

let browser = null;
if (BROWSER) {
  const { chromium } = await import('@playwright/test');
  const b = await chromium.launch();
  const runs = [];
  for (let i = 0; i < Math.min(RUNS, 5); i++) {
    const d = await startDashboard();
    const page = await b.newPage();
    const t0 = performance.now();
    await page.goto(d.link);
    await page.getByRole('heading', { level: 1 }).waitFor();
    const firstPageMs = Math.round(performance.now() - t0);
    const transferred = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .reduce((a, e) => a + (e.encodedBodySize || 0), 0),
    );
    runs.push({ firstPageMs, rssMb: await rssMb(d.child.pid), resourceBytes: transferred });
    await page.close();
    d.child.kill('SIGINT');
    await new Promise((r) => d.child.on('exit', r));
  }
  await b.close();
  browser = {
    runs,
    medianFirstPageMs: median(runs.map((r) => r.firstPageMs)),
    medianServerRssMb: median(runs.map((r) => r.rssMb).filter((x) => x !== null)),
  };
}
await fs.rm(sandbox, { recursive: true, force: true });

console.log(
  JSON.stringify(
    {
      environment: {
        node: process.version,
        platform: `${os.platform()} ${os.release()}`,
        arch: os.arch(),
        cpus: os.cpus().length,
        memGb: Math.round(os.totalmem() / 1e9),
      },
      version: JSON.parse(await fs.readFile(path.join(pkgDir, 'package.json'), 'utf8')).version,
      package: { packedBytes: pack.size, unpackedBytes: pack.unpackedSize, files: pack.entryCount },
      cliBundleBytes: (await fs.stat(cli)).size,
      dashboard: {
        initial: initialAssets,
        initialBytes: sum(initialAssets, 'bytes'),
        initialGzipBytes: sum(initialAssets, 'gzipBytes'),
        lazy: lazyAssets,
        lazyBytes: sum(lazyAssets, 'bytes'),
      },
      cliVersionStartupMs: { runs: versionRuns, median: median(versionRuns) },
      dashboardStartup: {
        runs: dashRuns,
        medianReadyMs: median(dashRuns.map((r) => r.readyMs)),
        medianIdleRssMb: median(dashRuns.map((r) => r.idleRssMb).filter((x) => x !== null)),
      },
      browser,
    },
    null,
    2,
  ),
);
