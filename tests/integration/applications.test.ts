import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { ApplicationInventory } from '@dsa/contracts';
import {
  inventoryApplications,
  isRunning,
  isUsageLimited,
  parseMdls,
  parseMdutil,
} from '@dsa/scanners';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

/** #67: read-only Applications inventory over fixture bundles. */

const plist = (id: string | null, version = '1.2.3') =>
  `<?xml version="1.0"?><plist><dict>${id ? `<key>CFBundleIdentifier</key><string>${id}</string>` : ''}<key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`;

let fx: Fixture;
let apps: string;
let userApps: string;
let caskroom: string;

async function bundle(dir: string, name: string, id: string | null, bytes = 10_000) {
  const p = path.join(dir, `${name}.app`);
  await write(path.join(p, 'Contents', 'Info.plist'), plist(id));
  await write(path.join(p, 'Contents', 'MacOS', name), bytes);
  return p;
}

beforeEach(async () => {
  fx = await createFixture();
  apps = path.join(fx.root, 'Applications');
  userApps = path.join(fx.home, 'Applications');
  caskroom = path.join(fx.root, 'Caskroom');
  await bundle(apps, 'Forgotten', 'com.example.forgotten', 300_000);
  await bundle(apps, 'Daily', 'com.example.daily', 50_000);
  await bundle(apps, 'Safari', 'com.apple.Safari');
  const store = await bundle(apps, 'Store App', 'com.example.store');
  await write(path.join(store, 'Contents', '_MASReceipt', 'receipt'), 'r');
  await bundle(apps, 'Visual Studio Code', 'com.microsoft.VSCode');
  await fs.mkdir(path.join(caskroom, 'visual-studio-code'), { recursive: true });
  await bundle(path.join(apps, 'Vendor Suite'), 'Suite Tool', 'com.vendor.tool');
  await bundle(apps, 'NoId', null);
  await bundle(userApps, 'Daily', 'com.example.daily'); // duplicate copy
  await fs.symlink(path.join(apps, 'Daily.app'), path.join(userApps, 'Linked.app'));
  const withUninstaller = await bundle(apps, 'Agent', 'com.example.agent');
  await write(path.join(withUninstaller, 'Contents', 'Resources', 'Uninstall Agent.app', 'x'), 'x');
  // ~/Library data that belongs to Forgotten.
  await write(
    path.join(fx.home, 'Library', 'Application Support', 'com.example.forgotten', 'db'),
    40_000,
  );
  await write(path.join(fx.home, 'Library', 'Caches', 'com.example.forgotten', 'c'), 20_000);
});
afterEach(async () => fx.cleanup());

function runner(
  opts: { running?: string[]; mdls?: boolean; indexing?: 'enabled' | 'disabled' } = {},
) {
  return fakeRunner({
    ps: () => ({ stdout: ['/sbin/launchd', ...(opts.running ?? [])].join('\n') }),
    ...(opts.indexing
      ? {
          mdutil: (args: readonly string[]) => {
            if (args.join(' ') !== '-s /') throw new Error(`unexpected mdutil ${args.join(' ')}`);
            return { stdout: `/:\n\tIndexing ${opts.indexing}.\n` };
          },
        }
      : {}),
    ...(opts.mdls === false
      ? {}
      : {
          mdls: (args) => {
            const paths = args.filter((a) => a.startsWith('/'));
            return {
              stdout: paths
                .flatMap((p) =>
                  p.endsWith('/Daily.app') && p.startsWith(apps)
                    ? ['2026-12-10 08:00:00 +0000', '412']
                    : p.endsWith('/Forgotten.app')
                      ? ['2025-01-05 09:30:00 +0000', '1']
                      : ['(null)', '(null)'],
                )
                .join('\0'),
            };
          },
        }),
  });
}

const by = (inv: ApplicationInventory, name: string, dir = apps) =>
  inv.apps.find((a) => a.name === name && a.path.startsWith(dir + '/'))!;

describe('Applications inventory (#67)', () => {
  it('lists bundles with size, version, source and Spotlight usage, never guessing', async () => {
    const inv = ApplicationInventory.parse(
      await inventoryApplications({
        platform: fx.platform,
        runner: runner({ running: [path.join(apps, 'Daily.app', 'Contents', 'MacOS', 'Daily')] }),
        caskroomDirs: [caskroom],
      }),
    );
    expect(inv.supported).toBe(true);
    expect(inv.usageAvailable).toBe(true);

    const forgotten = by(inv, 'Forgotten');
    expect(forgotten).toMatchObject({
      bundleId: 'com.example.forgotten',
      version: '1.2.3',
      source: 'other',
      location: 'applications',
      lastUsedAt: '2025-01-05T09:30:00.000Z',
      useCount: 1,
      running: false,
      eligibility: 'removable',
    });
    expect(forgotten.sizeBytes).toBeGreaterThanOrEqual(300_000);
    expect(forgotten.associatedDataPaths).toHaveLength(2);
    expect(forgotten.associatedDataBytes).toBeGreaterThanOrEqual(60_000);

    // No Spotlight value: Unknown, even though the files have recent modification times.
    const store = by(inv, 'Store App');
    expect(store.lastUsedAt).toBeNull();
    expect(store.useCount).toBeNull();
    expect(store).toMatchObject({ source: 'app-store', eligibility: 'review' });
    expect(store.instructions).toMatch(/Launchpad/);

    expect(by(inv, 'Safari')).toMatchObject({ source: 'apple', eligibility: 'protected' });
    expect(by(inv, 'Visual Studio Code')).toMatchObject({
      source: 'homebrew',
      eligibility: 'review',
    });
    expect(by(inv, 'Visual Studio Code').instructions).toMatch(/brew uninstall --cask/);
    expect(by(inv, 'Suite Tool', path.join(apps, 'Vendor Suite')).eligibility).toBe('review');
    expect(by(inv, 'NoId').reasons.join(' ')).toMatch(/identity/);
    expect(by(inv, 'Agent').reasons.join(' ')).toMatch(/own uninstaller/);

    const daily = by(inv, 'Daily');
    expect(daily).toMatchObject({ running: true, eligibility: 'review', useCount: 412 });
    expect(daily.reasons.join(' ')).toMatch(/Running now/);
    const dailyCopy = by(inv, 'Daily', userApps);
    expect(dailyCopy.location).toBe('user-applications');
    expect(dailyCopy.reasons.join(' ')).toMatch(/Another copy/);

    const linked = by(inv, 'Linked', userApps);
    expect(linked).toMatchObject({
      eligibility: 'review',
      sizeBytes: null,
      sizeAccuracy: 'unknown',
    });

    // Nothing is ever pre-selected or eligible without passing every check.
    expect(inv.apps.filter((a) => a.eligibility === 'removable').map((a) => a.name)).toEqual([
      'Forgotten',
    ]);
  });

  it('reports Unknown usage and running state when the tools are missing', async () => {
    const inv = await inventoryApplications({
      platform: fx.platform,
      runner: fakeRunner({}),
      caskroomDirs: [caskroom],
    });
    expect(inv.usageAvailable).toBe(false);
    expect(inv.apps.every((a) => a.lastUsedAt === null && a.running === null)).toBe(true);
    expect(inv.apps.every((a) => a.eligibility !== 'removable')).toBe(true);
    expect(inv.warnings.join(' ')).toMatch(/Spotlight usage data is not available/);
  });

  it('explains Unknown when Spotlight indexing is off (#96)', async () => {
    const r = runner({ indexing: 'disabled' });
    const inv = ApplicationInventory.parse(
      await inventoryApplications({ platform: fx.platform, runner: r, caskroomDirs: [caskroom] }),
    );
    expect(inv).toMatchObject({ usageAvailable: true, spotlightIndexing: 'disabled' });
    expect(inv.usageLimited).toBe(true);
    // Links are not asked about; the two dated bundles are counted.
    expect(inv.usageChecked).toBe(inv.apps.length - 1);
    expect(inv.usageWithDate).toBe(2);
    // Read-only status query only.
    const mdutilCalls = r.calls.filter((c) => c.file.endsWith('/mdutil'));
    expect(mdutilCalls.map((c) => c.args)).toEqual([['-s', '/']]);
    // Dates that exist are kept; Unknown stays Unknown (never guessed).
    expect(by(inv, 'Forgotten').lastUsedAt).toBe('2025-01-05T09:30:00.000Z');
    expect(by(inv, 'Store App').lastUsedAt).toBeNull();
  });

  it('flags limited usage data when most dates are missing even with indexing on', async () => {
    const inv = await inventoryApplications({
      platform: fx.platform,
      runner: runner({ indexing: 'enabled' }),
      caskroomDirs: [caskroom],
    });
    expect(inv.spotlightIndexing).toBe('enabled');
    expect(inv.usageLimited).toBe(true);
  });

  it('is macOS only', async () => {
    const linux = await createFixture({ platform: 'linux' });
    try {
      const inv = await inventoryApplications({ platform: linux.platform, runner: runner() });
      expect(inv).toMatchObject({ supported: false, apps: [] });
    } finally {
      await linux.cleanup();
    }
  });

  it('is served by the app, kept in memory, and makes app bundles revealable', async () => {
    const app = new App({
      platform: fx.platform,
      runner: runner(),
      toolVersion: 'test',
      caskroomDirs: [caskroom],
    });
    const forgottenPath = path.join(apps, 'Forgotten.app');
    expect(await app.isRevealablePath(forgottenPath)).toBe(false);
    const [a, b] = await Promise.all([app.applications(), app.applications()]);
    expect(a).toBe(b);
    expect(await app.isRevealablePath(forgottenPath)).toBe(true);
    // Never written to the data folder (history, exports).
    const files = await fs.readdir(fx.data).catch(() => [] as string[]);
    expect(files.join(' ')).not.toMatch(/app/i);
  });
});

describe('inventory helpers', () => {
  it('parses mdls output', () => {
    expect(parseMdls('2026-12-10 08:00:00 +0200\u000012\u0000(null)\u0000(null)', 2)).toEqual([
      { lastUsedAt: '2026-12-10T06:00:00.000Z', useCount: 12 },
      { lastUsedAt: null, useCount: null },
    ]);
    expect(parseMdls('', 1)).toEqual([{ lastUsedAt: null, useCount: null }]);
  });

  it('reads the Spotlight indexing state and decides when usage data is limited', () => {
    expect(parseMdutil('/:\n\tIndexing enabled. \n')).toBe('enabled');
    expect(parseMdutil('/:\n\tIndexing disabled.\n')).toBe('disabled');
    expect(parseMdutil('/:\n\tSpotlight server is disabled.\n')).toBe('disabled');
    expect(parseMdutil('Error: unknown volume')).toBe('unknown');
    expect(isUsageLimited(true, 'disabled', 3, 3)).toBe(true);
    expect(isUsageLimited(true, 'enabled', 34, 3)).toBe(true);
    expect(isUsageLimited(true, 'enabled', 34, 30)).toBe(false);
    expect(isUsageLimited(true, 'unknown', 4, 0)).toBe(false); // too few to say
    expect(isUsageLimited(false, 'disabled', 34, 0)).toBe(false); // already "not available"
  });

  it('matches running executables inside the bundle only', () => {
    expect(isRunning('/A/Foo.app', ['/A/Foo.app/Contents/MacOS/Foo'])).toBe(true);
    expect(isRunning('/A/Foo.app', ['/A/Foo.app2/Contents/MacOS/Foo'])).toBe(false);
  });
});
