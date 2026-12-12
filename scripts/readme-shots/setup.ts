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

const STATE = path.resolve('scripts/readme-shots/.state');
const DAY = 86_400_000;

/** Demo apps: name, bundle id, size, Spotlight last-used (days ago or null), launches. */
const APPS: Array<[string, string, number, number | null, number | null, string?]> = [
  ['Pixel Studio', 'com.demo.pixelstudio', 2_400_000, 420, 1],
  ['Old IDE', 'com.demo.oldide', 1_800_000, 300, 3],
  ['Chat', 'com.demo.chat', 900_000, 0, 812],
  ['Notes Pro', 'com.demo.notespro', 400_000, 2, 233],
  ['Video Trimmer', 'com.demo.videotrimmer', 1_200_000, 190, 1],
  ['Map Viewer', 'com.demo.mapviewer', 300_000, null, null],
  ['Safari', 'com.apple.Safari', 600_000, 0, 1500],
];

export default async function setup() {
  await fs.mkdir(STATE, { recursive: true });
  const fx = await createFixture();
  await populateStandardFixture(fx);
  await populateDiscoveryFixture(fx);
  const apps = path.join(fx.home, 'Applications');
  const lines: string[] = [];
  for (const [name, id, size, days, uses] of APPS) {
    const p = path.join(apps, `${name}.app`);
    await write(
      path.join(p, 'Contents', 'Info.plist'),
      `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>2.4.1</string></dict></plist>`,
    );
    await write(path.join(p, 'Contents', 'MacOS', name), size);
    const date =
      days === null
        ? '(null)'
        : new Date(Date.now() - days * DAY).toISOString().replace('T', ' ').slice(0, 19) + ' +0000';
    lines.push(`*/"${name}.app") printf '%s\\0%s\\0' '${date}' '${uses ?? '(null)'}' ;;`);
  }
  await write(
    path.join(fx.home, 'Library', 'Application Support', 'com.demo.pixelstudio', 'cache.db'),
    3_000_000,
  );
  // Duplicates for the Duplicates page.
  for (const f of [
    'Projects/web-app/assets/intro.mov',
    'Projects/next-site/public/intro.mov',
    'Projects/mono/media/intro copy.mov',
  ])
    await write(path.join(fx.home, f), 4_000_000);

  // Browser caches (#86, opt-in scanner): cache folders and private data that must not show.
  const chrome = (...s: string[]) => path.join(fx.home, 'Library', ...s);
  for (const [profile, mb] of [
    ['Default', 6],
    ['Profile 1', 2],
  ] as const) {
    await write(
      chrome('Caches/Google/Chrome', profile, 'Cache/Cache_Data/f_000001'),
      mb * 1_000_000,
    );
    await write(chrome('Caches/Google/Chrome', profile, 'Code Cache/js/index'), 1_500_000);
    await write(chrome('Application Support/Google/Chrome', profile, 'GPUCache/data_0'), 400_000);
    await write(chrome('Application Support/Google/Chrome', profile, 'Cookies'), 1000);
  }
  await write(chrome('Caches/Firefox/Profiles/demo.default-release/cache2/entries/E1'), 3_000_000);

  // Fake mdls (Spotlight) and ps for the demo apps only.
  const bin = path.join(fx.root, 'bin');
  await fs.mkdir(bin, { recursive: true });
  await fs.writeFile(
    path.join(bin, 'mdls'),
    `#!/bin/sh\nfor a in "$@"; do case "$a" in\n${lines.join('\n')}\n/*) printf '(null)\\0(null)\\0' ;;\nesac; done\n`,
    { mode: 0o755 },
  );
  await fs.writeFile(
    path.join(bin, 'ps'),
    `#!/bin/sh\necho /sbin/launchd\necho "${path.join(apps, 'Chat.app', 'Contents', 'MacOS', 'Chat')}"\n`,
    { mode: 0o755 },
  );

  const cli = path.resolve('dist/package/dist/cli.js');
  const child = spawn(
    process.execPath,
    [cli, 'dashboard', '--no-open', '--port', '0', '--presentation'],
    {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        DSA_HOME_DIR: fx.home,
        DSA_DATA_DIR: fx.data,
        DSA_PLATFORM_OVERRIDE: 'darwin',
        DSA_APPLICATIONS_DIRS: apps,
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
  await ctx.put('/api/settings', { data: { autoScanOnLaunch: false }, headers });
  // Three scans with growth in between, for Compare scans and Growth trends.
  const scan = async () => {
    await ctx.post('/api/scans', { data: {}, headers });
    for (let i = 0; i < 120; i++) {
      const a = await (await ctx.get('/api/scans/active', { headers })).json();
      if (!a.active) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    await new Promise((r) => setTimeout(r, 300));
  };
  await scan();
  await write(path.join(fx.projects, 'web-app', 'node_modules', 'big', 'index.js'), 3_000_000);
  await scan();
  await write(path.join(fx.projects, 'rusty', 'target', 'release', 'rusty'), 5_000_000);
  await write(path.join(fx.projects, 'next-site', '.next', 'cache', 'more.pack'), 2_000_000);
  await scan();
  await ctx.dispose();
  process.env.DSA_SHOTS_URL = base;
  await fs.writeFile(
    path.join(STATE, 'env.json'),
    JSON.stringify({ base, pid: child.pid, fixture: fx.root, projects: fx.projects }),
  );
}
