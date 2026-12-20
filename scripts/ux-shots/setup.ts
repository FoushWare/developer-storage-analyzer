import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { request } from '@playwright/test';
import {
  createFixture,
  populateDiscoveryFixture,
  populateStandardFixture,
  write,
} from '../../tests/helpers/fixtures.ts';
import { populateMediaFixture } from './media-fixture.ts';
import { icns } from '../../tests/helpers/icns.ts';

/** Demo app icon colours (synthetic; no real app artwork is shipped or shown). */
const ICON_COLORS: Record<string, [number, number, number, number, number, number]> = {
  'Pixel Studio': [162, 89, 255, 255, 114, 98],
  'API Client': [255, 108, 55, 255, 160, 60],
  'Container Desk': [29, 99, 237, 64, 170, 255],
  Sketchbook: [16, 185, 129, 110, 231, 183],
  'Old Game': [236, 72, 153, 250, 160, 90],
};

/** A rounded-square app icon with a vertical gradient and a white ring (RGBA PNG). */
function iconPng(size: number, c: [number, number, number, number, number, number]): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22;
  const mid = size / 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const o = y * (size * 4 + 1) + 1 + x * 4;
      const dx = Math.max(r - x, x - (size - 1 - r), 0);
      const dy = Math.max(r - y, y - (size - 1 - r), 0);
      const inside = dx * dx + dy * dy <= r * r;
      const t = y / size;
      const d = Math.hypot(x - mid, y - mid);
      const ring = d > size * 0.2 && d < size * 0.3;
      raw[o] = ring ? 255 : Math.round(c[0] + (c[3] - c[0]) * t);
      raw[o + 1] = ring ? 255 : Math.round(c[1] + (c[4] - c[1]) * t);
      raw[o + 2] = ring ? 255 : Math.round(c[2] + (c[5] - c[2]) * t);
      raw[o + 3] = inside ? 255 : 0;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const STATE = path.resolve('scripts/ux-shots/.state');

/**
 * Synthetic demo home for the storage UX screenshots. `SHOTS_PHASE=before` scans with the
 * 0.3.0 behaviour (opt-in large-files scanner turned on in Settings); `after` runs a
 * Full Storage scan with the demo media folders authorised.
 */
export default async function setup() {
  const phase = process.env.SHOTS_PHASE === 'before' ? 'before' : 'after';
  await fs.mkdir(STATE, { recursive: true });
  const fx = await createFixture();
  await populateStandardFixture(fx);
  await populateDiscoveryFixture(fx);
  // Bigger developer items so the storage map has visible shapes.
  const p = (...s: string[]) => path.join(fx.projects, ...s);
  await write(p('web-app', 'node_modules', 'big', 'index.js'), 48_000_000);
  await write(p('rusty', 'target', 'release', 'rusty'), 95_000_000);
  await write(p('next-site', '.next', 'cache', 'more.pack'), 36_000_000);
  await write(p('mono', 'packages', 'ui', 'node_modules', 'y', 'big.js'), 22_000_000);
  await write(path.join(fx.home, '.npm', '_cacache', 'content-v2', 'big'), 64_000_000);
  await write(
    path.join(fx.home, 'Library', 'Developer', 'Xcode', 'DerivedData', 'App-abc', 'Build', 'big'),
    120_000_000,
  );
  await write(
    path.join(fx.home, '.cache', 'huggingface', 'hub', 'models--org--tiny-model', 'blobs', 'big'),
    150_000_000,
  );
  await populateMediaFixture(fx.home);
  // Synthetic apps for the Applications page (empty bundles with an Info.plist).
  for (const [name, id, mb] of [
    ['Pixel Studio', 'com.example.pixelstudio', 42],
    ['API Client', 'com.example.apiclient', 31],
    ['Container Desk', 'com.example.containerdesk', 58],
    ['Sketchbook', 'com.example.sketchbook', 12],
    ['Old Game', 'com.example.oldgame', 26],
    ['Notes Helper', 'com.example.noteshelper', 4],
  ] as const) {
    const c = path.join(fx.home, 'Applications', `${name}.app`, 'Contents');
    await write(path.join(c, 'MacOS', name), mb * 1_000_000);
    // Most demo apps carry their own (generated) icon, as real bundles do; one has none and
    // shows the letter tile.
    const hue = ICON_COLORS[name];
    if (hue) {
      await fs.mkdir(path.join(c, 'Resources'), { recursive: true });
      await fs.writeFile(
        path.join(c, 'Resources', 'AppIcon.icns'),
        icns([['ic07', iconPng(128, hue)]]),
      );
    }
    await fs.writeFile(
      path.join(c, 'Info.plist'),
      `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>${name}</string>${hue ? '<key>CFBundleIconFile</key><string>AppIcon</string>' : ''}</dict></plist>`,
    );
  }

  // README shots: a simulated Spotlight (fake mdls on PATH) for the demo apps only, so the
  // Applications page shows last-used dates and launch counts instead of "Unknown".
  const bin = path.join(fx.root, 'bin');
  if (process.env.SHOTS_PHASE === 'readme') {
    const usage: Record<string, [number | null, number | null]> = {
      'Pixel Studio': [3, 140],
      'API Client': [1, 512],
      'Container Desk': [12, 64],
      Sketchbook: [190, 2],
      'Old Game': [420, 1],
      'Notes Helper': [null, null],
    };
    const lines = Object.entries(usage).map(([name, [days, uses]]) => {
      const date =
        days === null
          ? '(null)'
          : new Date(Date.now() - days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) +
            ' +0000';
      return `*/"${name}.app") printf '%s\\0%s\\0' '${date}' '${uses ?? '(null)'}' ;;`;
    });
    await fs.mkdir(bin, { recursive: true });
    await fs.writeFile(
      path.join(bin, 'mdls'),
      `#!/bin/sh\nfor a in "$@"; do case "$a" in\n${lines.join('\n')}\n/*) printf '(null)\\0(null)\\0' ;;\nesac; done\n`,
      { mode: 0o755 },
    );
  }

  const cli = path.resolve('dist/package/dist/cli.js');
  const child = spawn(
    process.execPath,
    [
      cli,
      'dashboard',
      '--no-open',
      '--port',
      '0',
      ...(phase === 'before' ? ['--presentation'] : []),
    ],
    {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        DSA_HOME_DIR: fx.home,
        DSA_DATA_DIR: fx.data,
        DSA_PLATFORM_OVERRIDE: 'darwin',
        DSA_APPLICATIONS_DIRS: path.join(fx.home, 'Applications'),
        // Demo volume (ignored by builds without the override): 494 GB, 61 GB free.
        DSA_DEMO_DISK: '494000000000,61000000000',
        NO_COLOR: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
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
  });
  const base = new URL(launch).origin;
  const ctx = await request.newContext({ baseURL: base });
  await ctx.get(new URL(launch).pathname, { maxRedirects: 0 });
  await ctx.storageState({ path: path.join(STATE, 'storage.json') });
  const { csrfToken } = await (await ctx.get('/api/session')).json();
  const headers = { 'X-DSA-CSRF': csrfToken };
  const media = ['Downloads', 'Desktop', 'Documents', 'Movies', 'Pictures', 'Music'].map((f) =>
    path.join(fx.home, f),
  );
  const put = await ctx.put('/api/settings', {
    data:
      phase === 'before'
        ? { autoScanOnLaunch: false, enabledScanners: ['large-files'] }
        : { autoScanOnLaunch: false, privacyMode: true, mediaRoots: media },
    headers,
  });
  if (!put.ok()) throw new Error(`settings: ${put.status()} ${await put.text()}`);
  if (process.env.SHOTS_PHASE === 'v051') {
    // Files already in the Trash (measured only with Extended Storage Access).
    await write(path.join(fx.home, '.Trash', 'old-export.mov'), 180_000_000);
    await write(path.join(fx.home, '.Trash', 'Old Project', 'build.zip'), 64_000_000);
  }
  const start = await ctx.post('/api/scans', {
    data: phase === 'before' ? {} : { mode: 'full' },
    headers,
  });
  if (!start.ok()) throw new Error(`scan: ${start.status()} ${await start.text()}`);
  for (let i = 0; i < 480; i++) {
    const a = await (await ctx.get('/api/scans/active', { headers })).json();
    if (!a.active) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (process.env.SHOTS_PHASE === 'v051') {
    // v0.5.1: the same Smart Scan again with Extended Storage Access on, so the Scan results
    // show what it added (Trash and protected folders now measured).
    const on = await ctx.put('/api/settings', { data: { extendedStorageAccess: true }, headers });
    if (!on.ok()) throw new Error(`settings: ${on.status()} ${await on.text()}`);
    const again = await ctx.post('/api/scans', { data: { mode: 'full' }, headers });
    if (!again.ok()) throw new Error(`scan: ${again.status()} ${await again.text()}`);
    for (let i = 0; i < 480; i++) {
      const a = await (await ctx.get('/api/scans/active', { headers })).json();
      if (!a.active) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (process.env.SHOTS_PHASE === 'readme') {
    // Two more scans with some growth in between, so History has a trend to show.
    for (const extra of [30_000_000, 45_000_000]) {
      await write(p('rusty', 'target', 'debug', `incr-${extra}`), extra);
      await write(path.join(fx.home, '.npm', '_cacache', 'content-v2', `more-${extra}`), extra / 2);
      const again = await ctx.post('/api/scans', { data: { mode: 'full' }, headers });
      if (!again.ok()) throw new Error(`scan: ${again.status()} ${await again.text()}`);
      for (let i = 0; i < 480; i++) {
        const a = await (await ctx.get('/api/scans/active', { headers })).json();
        if (!a.active) break;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  if (phase === 'after') {
    // An exact-duplicate search of the media folders, so cards show their copies.
    const dup = await ctx.post('/api/duplicates', {
      data: { roots: media, minBytes: 1_000_000 },
      headers,
    });
    if (!dup.ok()) throw new Error(`duplicates: ${dup.status()} ${await dup.text()}`);
  }
  await new Promise((r) => setTimeout(r, 500));
  await ctx.dispose();
  process.env.DSA_SHOTS_URL = base;
  await fs.writeFile(
    path.join(STATE, 'env.json'),
    JSON.stringify({ base, pid: child.pid, fixture: fx.root, home: fx.home }),
  );
}
