import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { request } from '@playwright/test';
import {
  createFixture,
  populateDiscoveryFixture,
  populateStandardFixture,
} from '../helpers/fixtures.ts';

const STATE = path.resolve('tests/e2e/.state');

export default async function globalSetup() {
  await fs.mkdir(STATE, { recursive: true });
  const fx = await createFixture();
  await populateStandardFixture(fx);
  await populateDiscoveryFixture(fx);
  // A disposable app inside the fixture home: the only kind an isolated run may move (#67).
  const scratch = path.join(fx.home, 'Applications', 'Scratch.app', 'Contents');
  await fs.mkdir(path.join(scratch, 'MacOS'), { recursive: true });
  await fs.writeFile(
    path.join(scratch, 'Info.plist'),
    '<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>com.example.scratch</string></dict></plist>',
  );
  await fs.writeFile(path.join(scratch, 'MacOS', 'Scratch'), Buffer.alloc(20_000, 1));
  // A Spotlight that always fails, so the run is the same on Linux and on a real Mac
  // (where /usr/bin/mdls exists): usage must show Unknown, never a guess.
  const bin = path.join(fx.root, 'bin');
  await fs.mkdir(bin, { recursive: true });
  await fs.writeFile(path.join(bin, 'mdls'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  // Media for the Media & files page (#104, #105): a real 1×1 PNG padded past the 1 MB
  // minimum (browsers ignore bytes after the image end), an exact copy, a recording the
  // browser cannot decode, and an old document.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const padded = Buffer.concat([png, Buffer.alloc(1_400_000, 7)]);
  await fs.mkdir(path.join(fx.home, 'Pictures'), { recursive: true });
  await fs.writeFile(path.join(fx.home, 'Pictures', 'sunset.png'), padded);
  await fs.writeFile(path.join(fx.home, 'Pictures', 'sunset copy.png'), padded);
  await fs.mkdir(path.join(fx.home, 'Movies'), { recursive: true });
  await fs.writeFile(
    path.join(fx.home, 'Movies', 'Screen Recording 2026-11-02 at 10.15.00.mov'),
    Buffer.alloc(2_000_000, 3),
  );
  const oldDoc = path.join(fx.home, 'Documents', 'report-2019.pdf');
  await fs.mkdir(path.dirname(oldDoc), { recursive: true });
  await fs.writeFile(oldDoc, Buffer.alloc(1_100_000, 5));
  const threeYears = new Date(Date.now() - 3 * 365 * 86_400_000);
  await fs.utimes(oldDoc, threeYears, threeYears);
  const cli = path.resolve('dist/package/dist/cli.js');
  const child = spawn(process.execPath, [cli, 'dashboard', '--no-open', '--port', '0'], {
    env: {
      ...process.env,
      DSA_HOME_DIR: fx.home,
      DSA_DATA_DIR: fx.data,
      DSA_PLATFORM_OVERRIDE: 'darwin',
      DSA_APPLICATIONS_DIRS: [
        path.join(fx.root, 'Applications'),
        path.join(fx.home, 'Applications'),
      ].join(path.delimiter),
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
      NO_COLOR: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const launch = await new Promise<string>((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error(`dashboard did not start: ${buf}`)), 20_000);
    const on = (d: Buffer) => {
      buf += d.toString();
      const m = /(http:\/\/127\.0\.0\.1:\d+\/auth\/[A-Za-z0-9_-]+)/.exec(buf);
      if (m) {
        clearTimeout(t);
        resolve(m[1]!);
      }
    };
    child.stdout.on('data', on);
    child.stderr.on('data', on);
    child.on('exit', (code) => reject(new Error(`dashboard exited ${code}: ${buf}`)));
  });
  const base = new URL(launch).origin;
  const ctx = await request.newContext({ baseURL: base });
  const res = await ctx.get(new URL(launch).pathname, { maxRedirects: 0 });
  if (res.status() !== 302) throw new Error(`auth failed: ${res.status()}`);
  await ctx.storageState({ path: path.join(STATE, 'storage.json') });
  // The main suite drives scans itself; the scan on launch has its own spec
  // (auto-scan.spec.ts) with a separate dashboard and default settings.
  const { csrfToken } = await (await ctx.get('/api/session')).json();
  const put = await ctx.put('/api/settings', {
    data: { autoScanOnLaunch: false },
    headers: { 'X-DSA-CSRF': csrfToken },
  });
  if (!put.ok()) throw new Error(`settings failed: ${put.status()}`);
  await ctx.dispose();
  await fs.writeFile(
    path.join(STATE, 'env.json'),
    JSON.stringify({
      base,
      pid: child.pid,
      fixture: fx.root,
      home: fx.home,
      projects: fx.projects,
      data: fx.data,
    }),
  );
  process.env.DSA_E2E_URL = base;
  child.unref();
}
