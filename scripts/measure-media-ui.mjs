#!/usr/bin/env node
/* global document, sessionStorage */
/**
 * Media & files page with a large synthetic library (never your real home directory).
 *
 *   pnpm build && node scripts/measure-media-ui.mjs [--files 10000] [--runs 3]
 *
 * Creates N sparse media files (logical 2–40 MB, almost no disk) in a temporary home,
 * starts the built dashboard on it, runs a Media & Personal scan through the API and
 * opens the Media page in headless Chromium. Reports, per run: time from navigation
 * to the first card, cards in the DOM (windowing keeps this small), time to switch to
 * the list view and to scroll to the end, server RSS and the page's JS heap.
 * Results depend on the machine: report them with the environment line.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const FILES = arg('files', 10_000);
const RUNS = arg('runs', 3);
const cli = path.resolve('dist/package/dist/cli.js');
const EXT = ['mp4', 'mov', 'jpg', 'png', 'heic', 'mp3', 'pdf', 'zip', 'dmg'];

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-media-ui-')));
const home = path.join(root, 'home');
const data = path.join(root, 'data');
await fs.mkdir(data, { recursive: true });
await fs.writeFile(
  path.join(data, 'settings.json'),
  JSON.stringify({ schemaVersion: 1, autoScanOnLaunch: false }),
);
for (let i = 0; i < FILES; i++) {
  const folder = ['Downloads', 'Desktop', 'Documents', 'Movies'][i % 4];
  const dir = path.join(home, folder, `set-${Math.floor(i / 400)}`);
  if (i % 400 < 4) await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `file-${i}.${EXT[i % EXT.length]}`);
  await fs.writeFile(file, '');
  await fs.truncate(file, (2 + (i % 39)) * 1_000_000);
}

const rssMb = async (pid) => {
  try {
    const s = await fs.readFile(`/proc/${pid}/status`, 'utf8');
    return Math.round(Number(/VmRSS:\s+(\d+)/.exec(s)[1]) / 102.4) / 10;
  } catch {
    return null;
  }
};

const child = spawn(process.execPath, [cli, 'dashboard', '--no-open', '--port', '0'], {
  env: { ...process.env, DSA_HOME_DIR: home, DSA_DATA_DIR: data, NO_COLOR: '1' },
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

const { chromium } = await import('@playwright/test');
const browser = await chromium.launch();
const runs = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(link);
  await page.getByRole('heading', { level: 1 }).waitFor();
  const scanMs = await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const h = { 'X-DSA-CSRF': csrfToken, 'Content-Type': 'application/json' };
    const t0 = performance.now();
    await fetch('/api/scans', { method: 'POST', headers: h, body: '{"mode":"media"}' });
    for (;;) {
      await new Promise((r) => setTimeout(r, 100));
      const a = await (await fetch('/api/scans/active', { headers: h })).json();
      if (!a.active) break;
    }
    return Math.round(performance.now() - t0);
  });
  for (let i = 0; i < RUNS; i++) {
    await page.goto(link.replace(/\/auth\/.*/, '/#/overview'));
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.evaluate(() => sessionStorage.removeItem('dsa-media-filters'));
    const t0 = performance.now();
    await page.goto(link.replace(/\/auth\/.*/, '/#/media'));
    await page.getByTestId('media-card').first().waitFor({ timeout: 60_000 });
    const firstCardMs = Math.round(performance.now() - t0);
    const count = await page.getByTestId('media-count').innerText();
    const cardsInDom = await page.getByTestId('media-card').count();
    const t1 = performance.now();
    await page.getByRole('button', { name: /List/ }).click();
    await page.getByTestId('media-list').getByRole('listitem').first().waitFor();
    const listMs = Math.round(performance.now() - t1);
    const t2 = performance.now();
    await page.getByTestId('media-list').evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForFunction(() => {
      const items = document.querySelectorAll('[data-testid="media-list"] [role="listitem"]');
      const el = document.querySelector('[data-testid="media-list"]');
      return items.length > 0 && el.scrollTop > 0;
    });
    const scrollEndMs = Math.round(performance.now() - t2);
    const rowsInDom = await page.getByTestId('media-list').getByRole('listitem').count();
    const heapMb = await page.evaluate(() =>
      performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e5) / 10 : null,
    );
    await page.getByRole('button', { name: /Grid/ }).click();
    runs.push({
      firstCardMs,
      count,
      cardsInDom,
      listMs,
      scrollEndMs,
      rowsInDom,
      heapMb,
      serverRssMb: await rssMb(child.pid),
    });
  }
  const median = (k) => {
    const v = runs.map((r) => r[k]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  console.log(
    JSON.stringify(
      {
        environment: {
          node: process.version,
          platform: `${os.platform()} ${os.release()}`,
          arch: os.arch(),
          cpus: os.cpus().length,
        },
        fixture: { mediaFiles: FILES },
        mediaScanMs: scanMs,
        runs,
        median: {
          firstCardMs: median('firstCardMs'),
          listMs: median('listMs'),
          scrollEndMs: median('scrollEndMs'),
          heapMb: median('heapMb'),
          serverRssMb: median('serverRssMb'),
        },
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  child.kill('SIGINT');
  await new Promise((r) => child.on('exit', r));
  await fs.rm(root, { recursive: true, force: true });
}
