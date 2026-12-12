import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Platform } from '@dsa/contracts';
import { runScan } from '@dsa/core';
import { createSafetyPolicy } from '@dsa/safety';
import { createDefaultRegistry } from '@dsa/scanners';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

// #86: opt-in browser cache scanner. Only named cache folders inside a profile are
// candidates; profiles, cookies, history, logins and extensions never are.

let fx: Fixture;
afterEach(async () => fx?.cleanup());

const scan = (opts: { enabled?: boolean; ps?: string[] | null } = {}) =>
  runScan({
    registry: createDefaultRegistry(),
    policy: createSafetyPolicy({ platform: fx.platform, allowedRoots: [fx.projects] }),
    platform: fx.platform,
    runner: fakeRunner(
      opts.ps === null
        ? {}
        : { ps: () => ({ stdout: ['/sbin/launchd', ...(opts.ps ?? [])].join('\n') }) },
    ),
    toolVersion: 'test',
    roots: [fx.projects],
    exclusions: fx.platform.defaultExclusions(),
    enabledScanners: opts.enabled === false ? [] : ['browser-caches'],
  });

/** User data that must never become a candidate. */
const PRIVATE = [
  'Cookies',
  'History',
  'Login Data',
  'Bookmarks',
  'Preferences',
  'Extensions/abc/1.0/manifest.json',
  'Local Storage/leveldb/000003.log',
  'IndexedDB/https_example.com_0.indexeddb.leveldb/LOG',
  'Service Worker/Database/LOG',
];

async function chromeMac(h: (...s: string[]) => string) {
  const caches = h('Library/Caches/Google/Chrome');
  const data = h('Library/Application Support/Google/Chrome');
  for (const profile of ['Default', 'Profile 1']) {
    await write(path.join(caches, profile, 'Cache', 'Cache_Data', 'f_000001'), 4096);
    await write(path.join(caches, profile, 'Code Cache', 'js', 'index'), 2048);
    await write(path.join(data, profile, 'GPUCache', 'data_0'), 1024);
    await write(path.join(data, profile, 'Service Worker', 'CacheStorage', 'x', 'y'), 1024);
    for (const p of PRIVATE) await write(path.join(data, profile, p), 100);
  }
  await write(path.join(data, 'GrShaderCache', 'data_1'), 1024);
  await write(path.join(data, 'Local State'), 100);
  // Not a profile folder: never probed.
  await write(path.join(data, 'Crashpad', 'Cache', 'x'), 100);
}

describe('browser cache scanner (#86)', () => {
  it('is opt-in: nothing is reported unless it is enabled', async () => {
    fx = await createFixture({ platform: 'darwin' });
    await chromeMac((...s) => path.join(fx.home, ...s));
    const r = await scan({ enabled: false });
    expect(r.candidates.some((c) => c.category === 'browser-caches')).toBe(false);
    expect(r.scanners.find((s) => s.id === 'browser-caches')?.status).toBe('disabled');
  });

  it('lists only cache folders, Trash only, never preselected or recommended', async () => {
    fx = await createFixture({ platform: 'darwin' });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    await chromeMac(h);
    await write(h('Library/Caches/Firefox/Profiles/ab12.default-release/cache2/entries/E1'), 4096);
    await write(
      h('Library/Application Support/Firefox/Profiles/ab12.default-release/cookies.sqlite'),
      1,
    );
    await write(h('Library/Caches/BraveSoftware/Brave-Browser/Default/Cache/Cache_Data/f'), 4096);

    const r = await scan();
    const mine = r.candidates.filter((c) => c.category === 'browser-caches');
    const rel = mine.map((c) => path.relative(fx.home, c.path!).split(path.sep).join('/')).sort();
    expect(rel).toEqual(
      [
        'Library/Application Support/Google/Chrome/Default/GPUCache',
        'Library/Application Support/Google/Chrome/Default/Service Worker/CacheStorage',
        'Library/Application Support/Google/Chrome/GrShaderCache',
        'Library/Application Support/Google/Chrome/Profile 1/GPUCache',
        'Library/Application Support/Google/Chrome/Profile 1/Service Worker/CacheStorage',
        'Library/Caches/BraveSoftware/Brave-Browser/Default/Cache',
        'Library/Caches/Firefox/Profiles/ab12.default-release/cache2',
        'Library/Caches/Google/Chrome/Default/Cache',
        'Library/Caches/Google/Chrome/Default/Code Cache',
        'Library/Caches/Google/Chrome/Profile 1/Cache',
        'Library/Caches/Google/Chrome/Profile 1/Code Cache',
      ].sort(),
    );
    for (const c of mine) {
      expect(c.cleanup.method).toBe('trash');
      expect(c.selectedByDefault).toBe(false);
      expect(c.recommendation.recommended).toBe(false);
      expect(c.personalData).toBe(false);
      // Nothing private, ever.
      expect(c.path).not.toMatch(
        /Cookies|History|Login Data|Extensions|Local Storage|IndexedDB|Database|cookies\.sqlite|Crashpad/,
      );
    }
    const risk = (rel: string) => mine.find((c) => c.path === h(rel))!.risk;
    expect(risk('Library/Caches/Google/Chrome/Default/Cache')).toBe('low');
    expect(
      risk('Library/Application Support/Google/Chrome/Default/Service Worker/CacheStorage'),
    ).toBe('medium');
    expect(mine.every((c) => c.eligible)).toBe(true);
  });

  it('raises a running browser to medium risk and says so', async () => {
    fx = await createFixture({ platform: 'darwin' });
    await chromeMac((...s) => path.join(fx.home, ...s));
    const r = await scan({
      ps: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    });
    const mine = r.candidates.filter((c) => c.category === 'browser-caches');
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((c) => c.risk === 'medium')).toBe(true);
    expect(mine[0]!.safetyNotes.join(' ')).toMatch(/running now/);
  });

  it('says when it could not check whether the browser runs', async () => {
    fx = await createFixture({ platform: 'darwin' });
    await chromeMac((...s) => path.join(fx.home, ...s));
    const r = await scan({ ps: null });
    const c = r.candidates.find((x) => x.category === 'browser-caches')!;
    expect(c.safetyNotes.join(' ')).toMatch(/Could not check whether Google Chrome is running/);
  });

  it('never follows a linked cache folder', async () => {
    fx = await createFixture({ platform: 'darwin' });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    const elsewhere = path.join(fx.root, 'elsewhere');
    await write(path.join(elsewhere, 'keep.txt'), 100);
    await fs.mkdir(h('Library/Caches/Google/Chrome/Default'), { recursive: true });
    await fs.symlink(elsewhere, h('Library/Caches/Google/Chrome/Default/Cache'));
    const r = await scan();
    expect(r.candidates.some((c) => c.category === 'browser-caches')).toBe(false);
    expect(r.warnings.some((w) => w.code === 'symlink-skipped')).toBe(true);
  });

  it.each<[Platform, string[]]>([
    [
      'linux',
      [
        '.cache/google-chrome/Default/Cache',
        '.config/google-chrome/Default/GPUCache',
        '.cache/mozilla/firefox/x1.default/cache2',
        '.config/BraveSoftware/Brave-Browser/Default/Code Cache',
      ],
    ],
  ])('uses the %s locations', async (platform, rels) => {
    fx = await createFixture({ platform });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    for (const rel of rels) await write(h(rel, 'blob'), 1024);
    await write(h('.config/google-chrome/Default/Cookies'), 10);
    const r = await scan();
    const got = r.candidates
      .filter((c) => c.category === 'browser-caches')
      .map((c) => path.relative(fx.home, c.path!).split(path.sep).join('/'))
      .sort();
    expect(got).toEqual([...rels].sort());
  });
});
