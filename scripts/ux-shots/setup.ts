import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { request } from '@playwright/test';
import {
  createFixture,
  populateDiscoveryFixture,
  populateStandardFixture,
  write,
} from '../../tests/helpers/fixtures.ts';
import { populateMediaFixture } from './media-fixture.ts';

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
    ['Figma', 'com.figma.Desktop', 42],
    ['Postman', 'com.postmanlabs.mac', 31],
    ['Docker', 'com.docker.docker', 58],
    ['Sketchbook', 'com.example.sketchbook', 12],
    ['Old Game', 'com.example.oldgame', 26],
    ['Notes Helper', 'com.example.noteshelper', 4],
  ] as const) {
    const c = path.join(fx.home, 'Applications', `${name}.app`, 'Contents');
    await write(path.join(c, 'MacOS', name), mb * 1_000_000);
    await fs.writeFile(
      path.join(c, 'Info.plist'),
      `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>${name}</string></dict></plist>`,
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
