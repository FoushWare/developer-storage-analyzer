import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { storageAccounting } from '@dsa/contracts';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * Deep storage scan and full disk analysis (Comprehensive Storage Discovery & Accuracy):
 * synthetic home folder only. Read-only: the scan never changes a file.
 */
let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  // Personal storage the 0.4.0 media scan never counted: small files, hidden folders,
  // Library, Trash and files outside the media folders.
  for (let i = 0; i < 120; i++) await write(path.join(fx.home, 'Documents/notes', `n${i}.md`), 900);
  await write(path.join(fx.home, '.Trash/old-render.mov'), 300_000);
  await write(path.join(fx.home, 'Library/Application Support/App/db.sqlite'), 200_000);
  await write(path.join(fx.home, 'Library/Containers/com.example/Data/big.bin'), 500_000);
  await write(path.join(fx.home, 'Studio/promo/package.json'), '{"name":"promo"}');
  await write(path.join(fx.home, 'Studio/promo/out/final.mp4'), 400_000);
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
});
afterEach(async () => fx.cleanup());

const snapshot = async (root: string) => {
  const out: string[] = [];
  const walk = async (d: string) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out.push(`${p}:${(await fs.lstat(p)).size}`);
    }
  };
  await walk(root);
  return out.sort();
};

describe('deep storage scan', () => {
  it('inventories the home folder, keeps developer items and changes nothing', async () => {
    const before = await snapshot(fx.home);
    const { done } = await app.startScan({ mode: 'full' });
    const r = await done;
    expect(await snapshot(fx.home)).toEqual(before);
    expect(r.mode).toBe('full');
    const inv = r.inventory!;
    expect(inv).toBeTruthy();
    expect(inv.roots[0]!.path).toBe(fx.home);
    // Small files, Library and production outputs are all measured. The Trash is protected
    // by macOS: with Extended Storage Access off (default) it is not tried, and says why.
    expect(inv.categories.trash).toBeUndefined();
    expect(inv.unscanned).toContainEqual({
      path: path.join(fx.home, '.Trash'),
      reason: 'needs-extended-access',
    });
    expect(inv.categories['app-support']?.files).toBeGreaterThanOrEqual(1);
    expect(inv.categories.documents?.files).toBeGreaterThanOrEqual(120);
    expect(inv.largestFiles.find((f) => f.path.endsWith('final.mp4'))).toMatchObject({
      category: 'production-media',
      productionRole: 'output',
    });
    // Other apps' containers are skipped by default and reported, never estimated.
    expect(inv.unscanned).toContainEqual({
      path: path.join(fx.home, 'Library/Containers'),
      reason: 'app-data-protected',
    });
    // Developer discovery is preserved.
    expect(r.candidates.some((c) => c.category === 'node')).toBe(true);
    // Each byte counted once: categories add up to the inventory total, and developer
    // candidates inside the home folder are not added again.
    const sum = Object.values(inv.categories).reduce((a, c) => a + c.allocatedBytes, 0);
    expect(sum).toBe(inv.totals.allocatedBytes);
    const a = storageAccounting(r);
    expect(a.inventoried).toBe(true);
    expect(a.discoveredBytes).toBe(inv.totals.allocatedBytes + a.extraCandidateBytes);
    expect(a.extraCandidateBytes).toBe(0);
    expect(a.trashBytes).toBeNull();
    // Inventory items are report-only: nothing new becomes selectable or preselected.
    expect(r.candidates.filter((c) => c.personalData && c.selectedByDefault)).toEqual([]);
  });

  it('tries protected locations only with Extended Storage Access on', async () => {
    await write(path.join(fx.home, 'Library/Mail/V10/msg.emlx'), 20_000);
    await app.updateSettings({ extendedStorageAccess: true });
    const r = await (await app.startScan({ mode: 'full' })).done;
    const inv = r.inventory!;
    expect(inv.unscanned.some((u) => u.reason === 'needs-extended-access')).toBe(false);
    expect(inv.categories.trash?.files).toBe(1);
    expect(storageAccounting(r).trashBytes).toBeGreaterThan(0);
    // Turning it off again restricts later scans to the standard scope.
    await app.updateSettings({ extendedStorageAccess: false });
    const off = await (await app.startScan({ mode: 'full' })).done;
    expect(off.inventory!.unscannedCount['needs-extended-access']).toBeGreaterThanOrEqual(2);
    expect(off.inventory!.totals.allocatedBytes).toBeLessThan(inv.totals.allocatedBytes);
    // Never a cleanup candidate either way.
    expect(off.candidates.some((c) => c.path?.includes('/Library/Mail'))).toBe(false);
  });

  it('records comparable coverage in history and compares only the same scope (v0.5.1)', async () => {
    const before = await (await app.startScan({ mode: 'full' })).done;
    await app.updateSettings({ extendedStorageAccess: true });
    const after = await (await app.startScan({ mode: 'full' })).done;
    // The Trash of the latest Smart Scan can be revealed (read-only).
    expect(await app.isRevealablePath(after.inventory!.trashPath!)).toBe(true);
    await (
      await app.startScan({ mode: 'developer' })
    ).done;
    const h = await app.getHistory();
    const cov = (id: string) => h.scans.find((s) => s.scanId === id)!.coverage!;
    // The fixture platform is macOS-like only when the platform says so; the setting is
    // recorded on darwin and null elsewhere.
    const xa = fx.platform.platform === 'darwin';
    expect(cov(before.scanId)).toMatchObject({
      mode: 'full',
      inventoried: true,
      analysedBytes: before.inventory!.totals.allocatedBytes,
      inventoryRoots: [fx.home],
      extendedAccess: xa ? false : null,
    });
    expect(cov(before.scanId).blocked).toContain(path.join(fx.home, '.Trash'));
    expect(cov(before.scanId).trashBytes).toBeNull();
    expect(cov(after.scanId).trashBytes).toBeGreaterThan(0);
    expect(cov(after.scanId).blocked).not.toContain(path.join(fx.home, '.Trash'));
    // A developer scan has no inventory: never compared with a Smart Scan.
    expect(h.scans.at(-1)!.coverage).toMatchObject({ mode: 'developer', inventoried: false });
    // Kept folders carry their largest categories; the Trash path is recorded and revealable.
    const inv = after.inventory!;
    const home = inv.directories.find((d) => d.path === fx.home)!;
    const split = Object.values(home.categories).reduce((a, b) => a + b, 0);
    expect(Object.keys(home.categories).length).toBeLessThanOrEqual(4);
    expect(split).toBeLessThanOrEqual(home.allocatedBytes);
    expect(inv.trashPath).toBe(path.join(fx.home, '.Trash'));
  });

  it("includes other apps' containers only when the user opts in", async () => {
    await app.updateSettings({ inventoryIncludeAppContainers: true });
    const r = await (await app.startScan({ mode: 'full' })).done;
    expect(r.inventory!.unscanned.some((u) => u.reason === 'app-data-protected')).toBe(false);
    expect(
      r.inventory!.largestFiles.some((f) =>
        f.path.endsWith('Library/Containers/com.example/Data/big.bin'),
      ),
    ).toBe(true);
  });

  it('measures extra inventory roots and honours exclusions', async () => {
    const ext = path.join(fx.root, 'ExternalDrive');
    await write(path.join(ext, 'footage/clip.mov'), 250_000);
    await app.updateSettings({
      inventoryRoots: [ext],
      exclusions: [path.join(fx.home, 'Studio')],
    });
    const r = await (await app.startScan({ mode: 'full' })).done;
    const inv = r.inventory!;
    expect(inv.roots.map((x) => x.path)).toEqual([fx.home, ext]);
    expect(inv.largestFiles.some((f) => f.path.endsWith('clip.mov'))).toBe(true);
    expect(inv.largestFiles.some((f) => f.path.includes(`${path.sep}Studio${path.sep}`))).toBe(
      false,
    );
    expect(inv.unscannedCount.excluded).toBe(1);
  });

  it('discovering a file never makes it a cleanup candidate', async () => {
    const first = await (await app.startScan({ mode: 'full' })).done;
    const ids = (r: typeof first) =>
      r.candidates.map((c) => `${c.scannerId}:${c.path}:${c.selectedByDefault}`).sort();
    // Lots of new storage that only the inventory can see.
    for (let i = 0; i < 40; i++) await write(path.join(fx.home, 'Misc/archive', `f${i}.dat`), 5000);
    await write(path.join(fx.home, '.Trash/another.mov'), 250_000);
    await write(path.join(fx.home, 'Misc/exports/project.db'), 300_000);
    const second = await (await app.startScan({ mode: 'full' })).done;
    expect(second.inventory!.totals.allocatedBytes).toBeGreaterThan(
      first.inventory!.totals.allocatedBytes,
    );
    // Same cleanup candidates (and the same preselection) before and after.
    expect(ids(second)).toEqual(ids(first));
    // A cleanup plan accepts only candidates: an inventory path is not one.
    const invPath = second.inventory!.largestFiles[0]!.path;
    expect(second.candidates.some((c) => c.path === invPath)).toBe(false);
    const plan = await app.createPlan({
      scanId: second.scanId,
      candidateIds: [invPath],
      mode: 'trash',
    });
    expect(plan.actions).toEqual([]);
    expect(plan.rejected).toEqual([{ candidateId: invPath, reason: 'Not part of this scan' }]);
  });

  it('streams running totals while measuring, ending at the final total', async () => {
    const seen: number[] = [];
    const r = await (
      await app.startScan(
        { mode: 'full' },
        {
          onEvent: (e) => {
            if (e.type === 'progress' && e.inventory) seen.push(e.inventory.allocatedBytes);
          },
        },
      )
    ).done;
    expect(seen.length).toBeGreaterThan(0);
    // Never decreasing, and the last figure is the inventory total.
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(r.inventory!.totals.allocatedBytes);
  });

  it('a quick developer scan has no inventory and says it is targeted', async () => {
    const r = await (await app.startScan({ mode: 'developer' })).done;
    expect(r.inventory).toBeNull();
    expect(storageAccounting(r).coverage).toBe('targeted');
  });

  it('can be cancelled and reports a partial inventory', async () => {
    const ac = new AbortController();
    const { done } = await app.startScan(
      { mode: 'full' },
      {
        signal: ac.signal,
        onEvent: (e) => {
          if (e.type === 'phase' && e.phase === 'inventory') ac.abort();
        },
      },
    );
    const r = await done;
    expect(r.status).toBe('cancelled');
    expect(r.partial).toBe(true);
    if (r.inventory) expect(r.inventory.complete).toBe(false);
  });
});

describe('storage accounting', () => {
  it('adds cleanup items outside the inventory once, and reports the unresolved rest', () => {
    const scan = {
      mode: 'full',
      status: 'completed',
      partial: false,
      disk: { totalBytes: 1000, usedBytes: 800, freeBytes: 200 },
      totals: { reclaimableBytes: 10 },
      stats: { directoriesVisited: 1, filesVisited: 1 },
      durationMs: 1,
      candidates: [
        {
          id: 'a',
          path: '/h/proj/node_modules',
          personalData: false,
          sizes: { allocatedBytes: 50 },
        },
        { id: 'b', path: '/opt/cache', personalData: false, sizes: { allocatedBytes: 40 } },
        {
          id: 'c',
          path: '/h/Library/Containers/x',
          personalData: false,
          sizes: { allocatedBytes: 30 },
        },
      ],
      inventory: {
        roots: [{ path: '/h', status: 'partial', allocatedBytes: 300 }],
        totals: {
          files: 3,
          allocatedBytes: 300,
          logicalBytes: 290,
          cloudOnly: { files: 0, logicalBytes: 0 },
          hardLinkDuplicates: { files: 0, allocatedBytes: 0 },
        },
        categories: {
          dependencies: { files: 1, allocatedBytes: 50, logicalBytes: 50 },
          documents: { files: 1, allocatedBytes: 200, logicalBytes: 190 },
          trash: { files: 1, allocatedBytes: 50, logicalBytes: 50 },
        },
        unscanned: [{ path: '/h/Library/Containers', reason: 'app-data-protected' }],
        unscannedCount: { 'app-data-protected': 1 },
        complete: false,
      },
    };
    const a = storageAccounting(scan);
    // node_modules is inside the inventory: not added again. /opt and the skipped
    // container folder are outside its coverage: added once.
    expect(a.extraCandidateBytes).toBe(70);
    expect(a.discoveredBytes).toBe(370);
    expect(a.unresolvedBytes).toBe(430);
    expect(a.discoveryRatio).toBeCloseTo(370 / 800);
    expect(a.coverage).toBe('low');
    expect(a.trashBytes).toBe(50);
    expect(a.protectedBytes).toBe(200);
    expect(a.notAnalysedTotal).toBe(1);
  });
});

it('reviews unconfigured local projects separately and rejects changed or replayed plans', async () => {
  const root = path.join(fx.home, 'Studio/promo');
  const scan = await (await app.startScan({ mode: 'full' })).done;
  expect(scan.inventory?.checkouts?.find((x) => x.root === root)?.size).toBeGreaterThan(0);
  const req = { root, scanId: scan.scanId };
  const { key } = await app.checkout('local', req);
  expect(key).toBeTruthy();
  await write(path.join(root, 'unsaved.txt'), 'local');
  const confirm = { ...req, key, confirm: 'TRASH promo' };
  await expect(app.checkout('local', confirm)).rejects.toThrow();
  await expect(app.checkout('local', confirm)).rejects.toThrow();
  expect((await fs.lstat(root)).isDirectory()).toBe(true);
  await expect(app.checkout('local', { ...req, root: fx.home })).rejects.toThrow();
  const fresh = await app.checkout('local', req);
  await expect(app.checkout('other', { ...confirm, key: fresh.key })).rejects.toThrow();
});
it('blocks linked Git worktrees and supports a verified fixture-only Trash move', async () => {
  const root = path.join(fx.projects, 'web-app');
  const scan = await (await app.startScan({ mode: 'full' })).done;
  const req = { root, scanId: scan.scanId };
  await fs.mkdir(path.join(root, '.git/worktrees'));
  await expect(app.checkout('local', req)).rejects.toThrow();
  await fs.rmdir(path.join(root, '.git/worktrees'));
  const preview = await app.checkout('local', req);
  expect(
    (await app.checkout('local', { ...req, key: preview.key, confirm: 'TRASH web-app' })).moved,
  ).toBe(true);
  expect(await app.getLastScan()).toBeNull();
});
