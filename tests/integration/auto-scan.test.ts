import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

/** Scan on launch: one read-only scan per dashboard process, conservative scope, no cleanup. */

let fx: Fixture;
let app: App;
let runner: ReturnType<typeof fakeRunner>;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  runner = fakeRunner({});
  app = new App({ platform: fx.platform, runner, toolVersion: 'test' });
});
afterEach(async () => fx.cleanup());

async function waitDone() {
  for (let i = 0; i < 400 && app.activeScan; i++) await new Promise((r) => setTimeout(r, 10));
}

describe('scan on launch', () => {
  it('starts exactly one scan for concurrent launches, refreshes and tabs', async () => {
    const [a, b, c] = await Promise.all([app.autoScan(), app.autoScan(), app.autoScan()]);
    const started = [a, b, c].filter((s) => s.state === 'started');
    expect(started).toHaveLength(1);
    expect(new Set([a.scanId, b.scanId, c.scanId]).size).toBe(1);
    await waitDone();
    const again = await app.autoScan();
    expect(again.state).toBe('already-ran');
    expect(again.scanId).toBe(a.scanId);
    const h = await app.getHistory();
    expect(h.scans).toHaveLength(1);
  });

  it('does nothing when turned off in Settings, and can start once turned on', async () => {
    await app.updateSettings({ autoScanOnLaunch: false });
    const s = await app.autoScan();
    expect(s.state).toBe('disabled');
    expect(app.activeScan).toBeNull();
    await app.updateSettings({ autoScanOnLaunch: true });
    expect((await app.autoScan()).state).toBe('started');
    await waitDone();
  });

  it('uses the conventional project folders, never the whole home folder', async () => {
    const s = await app.autoScan();
    expect(s.roots).toEqual([fx.projects]);
    // A full storage scan by default (media locations too), never the home folder itself.
    expect(s.personalScannersIncluded).toBe(true);
    await waitDone();
    await fs.rm(fx.projects, { recursive: true, force: true });
    const app2 = new App({ platform: fx.platform, runner, toolVersion: 'test' });
    const s2 = await app2.autoScan();
    expect(s2.roots).toEqual([]); // caches only
    for (let i = 0; i < 400 && app2.activeScan; i++) await new Promise((r) => setTimeout(r, 10));
    const scan = await app2.getLastScan();
    expect(scan!.roots).toEqual([]);
    expect(scan!.projects).toHaveLength(0);
  });

  it('honours excluded folders and disabled scanners, and skips opt-in personal scanners', async () => {
    await write(path.join(fx.home, 'Downloads', 'big.dmg'), 3_000_000);
    await app.updateSettings({
      exclusions: [path.join(fx.projects, 'rusty')],
      disabledScanners: ['xcode'],
      enabledScanners: ['large-files'],
      launchScanMode: 'developer',
    });
    await app.autoScan();
    await waitDone();
    const scan = (await app.getLastScan())!;
    expect(scan.candidates.some((c) => c.path?.includes('/rusty/'))).toBe(false);
    expect(scan.candidates.some((c) => c.category === 'xcode')).toBe(false);
    expect(scan.candidates.some((c) => c.personalData)).toBe(false);
    const personal = scan.scanners.find((s) => s.id === 'large-files');
    expect(personal?.status ?? 'disabled').not.toBe('ok');
    expect(personal?.candidateCount ?? 0).toBe(0);
  });

  it('is a full storage scan by default, discloses its media locations and never selects personal files', async () => {
    await write(path.join(fx.home, 'Downloads', 'big.dmg'), 12_000_000); // installers: 10 MB floor
    await write(path.join(fx.home, 'Pictures', 'Photos Library.photoslibrary', 'x.heic'), 9e6);
    await app.updateSettings({ enabledScanners: ['device-backups', 'browser-caches'] });
    expect((await app.getSettings()).launchScanMode).toBe('full'); // the default
    const plan = await app.launchPlan();
    expect(plan.mode).toBe('full');
    expect(plan.mediaRoots).toContain(path.join(fx.home, 'Downloads'));
    expect(plan.mediaRoots).toContain(path.join(fx.home, 'Pictures'));
    expect(plan.mediaRoots).not.toContain(fx.home);
    const s = await app.autoScan();
    expect(s.personalScannersIncluded).toBe(true);
    expect(s.mediaRoots).toEqual(plan.mediaRoots);
    await waitDone();
    expect((await app.autoScan()).personalScannersIncluded).toBe(true); // joined tabs say so too
    const scan = (await app.getLastScan())!;
    expect(scan.mode).toBe('full');
    const media = scan.candidates.filter((c) => c.personalData);
    expect(media.some((c) => c.path?.endsWith('big.dmg'))).toBe(true);
    // App libraries (packages) are never entered.
    expect(scan.candidates.some((c) => c.path?.includes('.photoslibrary'))).toBe(false);
    // Personal files are never recommended (so never preselected); Trash-only is in media.test.ts.
    for (const c of media) expect(c.recommendation?.recommended ?? false).toBe(false);
    // Only the media scanner joins the launch scan: other opt-in scanners stay out.
    for (const id of ['device-backups', 'browser-caches'])
      expect(scan.scanners.find((x) => x.id === id)?.status ?? 'disabled').not.toBe('ok');
    expect(scan.candidates.some((c) => c.category === 'node')).toBe(true);
  });

  it('a developer-only launch scan, when chosen in Settings, lists no personal files', async () => {
    await write(path.join(fx.home, 'Downloads', 'big.dmg'), 12_000_000);
    await app.updateSettings({ launchScanMode: 'developer' });
    expect((await app.launchPlan()).mediaRoots).toEqual([]);
    const s = await app.autoScan();
    expect(s.personalScannersIncluded).toBe(false);
    await waitDone();
    const scan = (await app.getLastScan())!;
    expect(scan.mode).toBe('developer');
    expect(scan.candidates.some((c) => c.personalData)).toBe(false);
  });

  it('settings written by 0.4.0-beta.2 (autoScanIncludeMedia: false) still get the full scan', async () => {
    await app.updateSettings({ autoScanIncludeMedia: false });
    expect((await app.getSettings()).launchScanMode).toBe('full');
  });

  it('counts developer storage and personal files once each in a full scan', async () => {
    // A project inside Documents: its build output is developer storage, and a large disk
    // image inside that build output must not be counted again as a personal file.
    const proj = path.join(fx.home, 'Documents', 'code', 'tool');
    await write(path.join(proj, 'Cargo.toml'), 100);
    await write(path.join(proj, 'target', 'release', 'tool.dmg'), 12_000_000);
    await write(path.join(fx.home, 'Documents', 'manual.pdf'), 2_000_000);
    const { done } = await app.startScan({
      mode: 'full',
      roots: [path.join(fx.home, 'Documents', 'code')],
    });
    const scan = await done;
    const paths = scan.candidates.map((c) => c.path).filter(Boolean) as string[];
    expect(new Set(paths).size).toBe(paths.length);
    for (const a of paths)
      for (const b of paths) if (a !== b) expect(a.startsWith(b + path.sep)).toBe(false);
    expect(paths.some((p) => p.endsWith(path.join('tool', 'target')))).toBe(true);
    expect(paths.some((p) => p.endsWith('tool.dmg'))).toBe(false);
    expect(paths.some((p) => p.endsWith('manual.pdf'))).toBe(true);
    const sum = scan.candidates.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
    expect(scan.totals.allocatedBytes + scan.totals.personal.allocatedBytes).toBe(sum);
  });

  it('a full rescan with the launch scope adds the media locations (#110)', async () => {
    await write(path.join(fx.home, 'Downloads', 'big.dmg'), 12_000_000); // installers: 10 MB floor
    const roots = await app.launchRoots();
    const { done } = await app.startScan({}, { launch: { roots, media: true } });
    const scan = await done;
    expect(scan.mode).toBe('full');
    expect(scan.roots).toEqual(roots);
    expect(scan.candidates.some((c) => c.path?.endsWith('big.dmg') && c.personalData)).toBe(true);
    const dev = await (await app.startScan({}, { launch: { roots } })).done;
    expect(dev.mode).toBe('developer');
    expect(dev.candidates.some((c) => c.personalData)).toBe(false);
  });

  it('never starts cleanup and never runs native tools to clean', async () => {
    await app.autoScan();
    await waitDone();
    const h = await app.getHistory();
    expect(h.cleanups).toHaveLength(0);
    const cleaningCalls = runner.calls.filter((c) =>
      /clean|prune|rm|delete|purge/.test(c.args.join(' ')),
    );
    expect(cleaningCalls).toEqual([]);
    expect(await fs.stat(path.join(fx.projects, 'web-app', 'node_modules'))).toBeTruthy();
  });

  it('cancellation is safe and keeps a usable partial result', async () => {
    const s = await app.autoScan();
    expect(app.cancelScan()).toBe(true);
    await waitDone();
    const scan = (await app.getLastScan())!;
    expect(scan.scanId).toBe(s.scanId);
    expect(['cancelled', 'completed']).toContain(scan.status);
    if (scan.status === 'cancelled') expect(scan.partial).toBe(true);
    for (const c of scan.candidates) expect(c.recommendation).toBeDefined();
    expect(await fs.stat(path.join(fx.home, '.npm', '_cacache'))).toBeTruthy();
  });

  it('a cancel that arrives after the scan finished is reported, not hidden', async () => {
    const { done } = await app.startScan({ roots: [fx.projects] });
    // Wait until the engine is done but the app has not settled yet, then cancel.
    const result = await new Promise<Awaited<typeof done>>((resolve) => {
      app.events.on('scan', function f(e: { type: string }) {
        if (e.type === 'scan-finished') {
          app.events.off('scan', f);
          expect(app.cancelScan()).toBe(true);
          resolve(done);
        }
      });
    });
    expect(result.status).toBe('completed');
    expect(result.warnings.some((w) => w.message.startsWith('Cancel arrived after'))).toBe(true);
  });

  it('a cancel that arrives while the finished result is being saved is refused, not lost', async () => {
    const a = app as unknown as { recordScan: (...args: unknown[]) => Promise<void> };
    const original = a.recordScan.bind(app);
    let lateCancel: boolean | undefined;
    a.recordScan = async (...args: unknown[]) => {
      lateCancel = app.cancelScan(); // the user presses Cancel during the save
      return original(...args);
    };
    const { done } = await app.startScan({ roots: [fx.projects] });
    const result = await done;
    expect(lateCancel).toBe(false); // the API answers cancelled:false
    expect(result.status).toBe('completed');
    expect(result.partial).toBe(false);
  });

  it('settle() waits until the scan has saved its result (clean shutdown)', async () => {
    await app.startScan({ roots: [fx.projects] });
    app.cancelScan();
    await app.settle();
    expect(app.activeScan).toBeNull();
    expect((await app.getHistory()).scans).toHaveLength(1);
  });

  it('rejects a second manual scan started in the same tick (no duplicates)', async () => {
    const results = await Promise.allSettled([
      app.startScan({ roots: [fx.projects] }),
      app.startScan({ roots: [fx.projects] }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    await waitDone();
  });
});

describe('recommendations in a real scan', () => {
  it('recommends only verified low-risk items and never protected, shared or personal ones', async () => {
    const { done } = await app.startScan({ roots: [fx.projects] });
    const scan = await done;
    const rec = scan.candidates.filter((c) => c.recommendation.recommended);
    expect(rec.length).toBeGreaterThan(0);
    for (const c of rec) {
      expect(c.risk, c.displayName).toBe('low');
      expect(c.eligible).toBe(true);
      expect(c.personalData).toBe(false);
      expect(c.sizes.sharedBytes).toBe(0);
      expect(c.cleanup.method).toBe('trash');
      expect(['ai', 'runtimes', 'app-leftovers', 'docker', 'backups', 'large-files']).not.toContain(
        c.category,
      );
    }
    // web-app/node_modules hard-links into the pnpm store: uncertain saving, not recommended
    const shared = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!;
    expect(shared.sizes.sharedBytes).toBeGreaterThan(0);
    expect(shared.recommendation.recommended).toBe(false);
    // the Hugging Face model is never recommended
    const model = scan.candidates.find((c) => c.category === 'ai');
    if (model) expect(model.recommendation.recommended).toBe(false);
    // protected items are never recommended
    for (const c of scan.candidates.filter((x) => x.risk === 'protected'))
      expect(c.recommendation.recommended).toBe(false);
    // nothing nested is recommended twice
    const paths = rec.filter((c) => c.path).map((c) => c.path!);
    for (const p of paths)
      expect(paths.some((q) => q !== p && p.startsWith(q + path.sep))).toBe(false);
  });
});
