import { describe, expect, it } from 'vitest';
import type { History, ScanHistoryEntry, ScanResult, StorageInventory } from '@dsa/contracts';
import { groupSmall, squarify } from '../../apps/dashboard/src/treemapLayout.ts';
import {
  InventoryIndex,
  categoryEntries,
  categoryFolders,
  folderEntries,
  searchEntries,
  sortEntries,
  trashEntries,
} from '../../apps/dashboard/src/storageTree.ts';
import {
  accessComparison,
  scanFigures,
  scanOutcome,
} from '../../apps/dashboard/src/storageModel.ts';

/**
 * v0.5.1 Scan journey & Visual Explorer: the pure model behind the storage map, the scan
 * results and the Extended Storage Access comparison. Synthetic data only.
 */

describe('treemap layout', () => {
  it('gives every tile an area proportional to its size, inside the box', () => {
    const items = [500, 250, 125, 60, 40, 20, 5].map((v, i) => ({ id: `i${i}`, value: v }));
    const W = 800;
    const H = 400;
    const rects = squarify(items, W, H);
    expect(rects).toHaveLength(items.length);
    const total = items.reduce((a, i) => a + i.value, 0);
    for (const r of rects) {
      expect(r.w * r.h).toBeCloseTo((r.value / total) * W * H, 3);
      expect(r.x).toBeGreaterThanOrEqual(-1e-6);
      expect(r.y).toBeGreaterThanOrEqual(-1e-6);
      expect(r.x + r.w).toBeLessThanOrEqual(W + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(H + 1e-6);
    }
    // A category 10× larger is drawn 10× larger (the 0.5.0 bars looked the same).
    const a = rects.find((r) => r.id === 'i0')!;
    const b = rects.find((r) => r.id === 'i5')!;
    expect((a.w * a.h) / (b.w * b.h)).toBeCloseTo(25, 3);
  });

  it('skips empty items and lays out thousands of tiles quickly', () => {
    expect(squarify([{ id: 'z', value: 0 }], 100, 100)).toEqual([]);
    const many = Array.from({ length: 6000 }, (_, i) => ({ id: String(i), value: 6000 - i }));
    const t0 = performance.now();
    const rects = squarify(many, 1200, 400);
    expect(rects).toHaveLength(6000);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('groups many small items and keeps the large ones', () => {
    const items = [
      { value: 900 },
      { value: 50 },
      ...Array.from({ length: 5 }, () => ({ value: 10 })),
    ];
    const g = groupSmall(items, 0.02, 3);
    expect(g.kept.map((i) => i.value)).toEqual([900, 50]);
    expect(g.small).toHaveLength(5);
    // Too few small items: nothing is grouped.
    expect(groupSmall([{ value: 900 }, { value: 1 }], 0.02, 3).small).toEqual([]);
  });
});

const H = '/Users/demo';
function inventory(): StorageInventory {
  const dir = (
    p: string,
    bytes: number,
    top: string,
    categories: Record<string, number> = { [top]: bytes },
  ) => ({
    path: p,
    allocatedBytes: bytes,
    logicalBytes: bytes,
    files: 10,
    topCategory: top as never,
    categories,
    incomplete: false,
  });
  return {
    roots: [{ path: H, status: 'scanned', allocatedBytes: 1000 }],
    totals: {
      files: 100,
      allocatedBytes: 1000,
      logicalBytes: 1000,
      directories: 20,
      hardLinkDuplicates: { files: 0, allocatedBytes: 0 },
      cloudOnly: { files: 0, logicalBytes: 0 },
      symlinksNotFollowed: 0,
    },
    categories: {
      videos: { files: 5, allocatedBytes: 600, logicalBytes: 600 },
      dependencies: { files: 80, allocatedBytes: 250, logicalBytes: 250 },
      trash: { files: 2, allocatedBytes: 100, logicalBytes: 100 },
      documents: { files: 13, allocatedBytes: 50, logicalBytes: 50 },
    },
    directories: [
      dir(H, 1000, 'videos', { videos: 600, dependencies: 250, trash: 100, documents: 50 }),
      dir(`${H}/Movies`, 600, 'videos'),
      dir(`${H}/Movies/Archive`, 500, 'videos'),
      dir(`${H}/Projects`, 250, 'dependencies'),
      dir(`${H}/.Trash`, 100, 'trash'),
    ],
    largestFiles: [
      {
        path: `${H}/Movies/Archive/trip.mov`,
        allocatedBytes: 300,
        logicalBytes: 300,
        modifiedAt: '2026-01-01T00:00:00.000Z',
        category: 'videos',
        productionRole: null,
      },
      {
        path: `${H}/Movies/clip.mp4`,
        allocatedBytes: 80,
        logicalBytes: 80,
        modifiedAt: '2026-06-01T00:00:00.000Z',
        category: 'videos',
        productionRole: null,
      },
      {
        path: `${H}/.Trash/old.zip`,
        allocatedBytes: 70,
        logicalBytes: 70,
        modifiedAt: null,
        category: 'trash',
        productionRole: null,
      },
    ],
    unscanned: [],
    unscannedCount: {},
    durationMs: 10,
    complete: true,
    permissionHost: null,
    trashPath: `${H}/.Trash`,
  };
}

describe('storage explorer model', () => {
  const ix = new InventoryIndex(inventory());
  const sum = (l: { bytes: number }[]) => l.reduce((a, e) => a + e.bytes, 0);

  it('lists categories largest first, and only protected ones in the protected scope', () => {
    expect(categoryEntries(ix.inv, 'all').map((e) => e.category)).toEqual([
      'videos',
      'dependencies',
      'trash',
      'documents',
    ]);
    expect(categoryEntries(ix.inv, 'protected').map((e) => e.category)).toEqual(['documents']);
  });

  it('folder contents never count a byte twice and add up to the folder', () => {
    const home = folderEntries(ix, H);
    expect(sum(home)).toBe(1000);
    const movies = folderEntries(ix, `${H}/Movies`);
    // Archive (kept folder) + clip.mp4 (file directly here) + the rest; trip.mov is inside Archive.
    expect(movies.map((e) => e.kind)).toEqual(['folder', 'file', 'rest']);
    expect(sum(movies)).toBe(600);
    expect(movies.find((e) => e.name === 'trip.mov')).toBeUndefined();
    expect(
      folderEntries(ix, `${H}/Movies/Archive`).find((e) => e.name === 'trip.mov'),
    ).toBeTruthy();
  });

  it('drills from a category into the folders that hold it', () => {
    const vids = categoryFolders(ix, 'videos');
    // Home → Movies → Archive: opened while one level down explains most of it.
    expect(vids[0]).toMatchObject({ kind: 'folder', path: `${H}/Movies/Archive`, bytes: 500 });
    expect(sum(vids)).toBe(600);
    expect(vids.filter((e) => e.kind === 'folder').every((e) => e.navigable)).toBe(true);
  });

  it('shows Trash contents and searches by name within a scope', () => {
    const trash = trashEntries(ix, `${H}/.Trash`, 100);
    expect(trash.map((e) => e.name)).toContain('old.zip');
    expect(sum(trash)).toBe(100);
    expect(searchEntries(ix, 'trip', 'all', null).map((e) => e.name)).toEqual(['trip.mov']);
    expect(searchEntries(ix, 'trip', 'protected', null)).toEqual([]);
    expect(searchEntries(ix, 'movies', 'all', 'dependencies')).toEqual([]);
  });

  it('sorts by size, name and modified date, remainders last', () => {
    const l = folderEntries(ix, `${H}/Movies`);
    expect(sortEntries(l, 'name').map((e) => e.kind)).toEqual(['folder', 'file', 'rest']);
    expect(sortEntries(l, 'modified')[0]!.name).toBe('clip.mp4');
  });

  it('handles a large inventory (6,000 folders, 500 files) without per-file records', () => {
    const inv = inventory();
    for (let i = 0; i < 6000; i++)
      inv.directories.push({
        path: `${H}/Projects/p${i % 60}${i >= 60 ? `/m${i}` : ''}`,
        allocatedBytes: 1000 - (i % 900),
        logicalBytes: 1,
        files: 1,
        topCategory: 'dependencies',
        categories: { dependencies: 1000 - (i % 900) },
        incomplete: false,
      });
    for (let i = 0; i < 500; i++)
      inv.largestFiles.push({
        path: `${H}/Projects/p${i % 60}/f${i}.bin`,
        allocatedBytes: 100,
        logicalBytes: 100,
        modifiedAt: null,
        category: 'dependencies',
        productionRole: null,
      });
    const t0 = performance.now();
    const big = new InventoryIndex(inv);
    folderEntries(big, `${H}/Projects`);
    categoryFolders(big, 'dependencies');
    searchEntries(big, 'm59', 'all', null);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

function scan(over: Partial<ScanResult> = {}): ScanResult {
  return {
    scanId: 's2',
    scanners: [],
    warnings: [],
    candidates: [],
    projects: [],
    mode: 'full',
    status: 'completed',
    partial: false,
    warningCount: 0,
    durationMs: 1000,
    finishedAt: new Date().toISOString(),
    totals: { candidateCount: 0, allocatedBytes: 0, reclaimableBytes: 0 },
    disk: null,
    inventory: inventory(),
    stats: { directoriesVisited: 1, filesVisited: 1 },
    ...over,
  } as unknown as ScanResult;
}

describe('scan outcome and figures', () => {
  it('a partial scan with only exclusions reports skipped locations, not 0 warnings', () => {
    const inv = { ...inventory(), complete: false, unscannedCount: { excluded: 3 } };
    const o = scanOutcome(scan({ partial: true, inventory: inv }));
    expect(o.kind).toBe('partial');
    expect(o.unreadable).toBe(0);
    expect(o.skippedTotal).toBe(3);
    expect(o.skipped).toEqual({ excluded: 3 });
  });

  it('counts permission failures separately from by-design skips', () => {
    const inv = {
      ...inventory(),
      unscannedCount: { 'permission-denied': 2, 'needs-extended-access': 4 },
    };
    const o = scanOutcome(
      scan({
        partial: true,
        inventory: inv,
        warnings: [{ code: 'permission-denied', path: '/x', message: '', scannerId: null }],
      } as never),
    );
    expect(o.unreadable).toBe(3);
    expect(o.skipped).toEqual({ 'needs-extended-access': 4 });
  });

  it('never reports a cancelled or failed scan as complete; empty is its own state', () => {
    expect(scanOutcome(scan({ status: 'cancelled', partial: true })).kind).toBe('cancelled');
    expect(scanOutcome(scan({ status: 'failed', partial: true })).kind).toBe('failed');
    expect(scanOutcome(scan({ inventory: null })).kind).toBe('empty');
  });

  it('keeps analysed storage and recognised items apart (one vocabulary)', () => {
    const c = (id: string, path: string, bytes: number, eligible = true) => ({
      id,
      path,
      eligible,
      personalData: false,
      sizes: { allocatedBytes: bytes, reclaimableBytes: eligible ? bytes : null },
    });
    const f = scanFigures(
      scan({
        candidates: [
          c('a', `${H}/Projects/x/node_modules`, 200),
          c('b', `${H}/Movies/clip.mp4`, 80, false),
        ],
        totals: { candidateCount: 2, allocatedBytes: 280, reclaimableBytes: 200 },
      } as never),
      new Set(['a']),
    );
    expect(f.analysedBytes).toBe(1000);
    expect(f.recognised).toEqual({ count: 2, bytes: 280 });
    expect(f.candidates).toEqual({ count: 1, bytes: 200 });
    expect(f.reclaimableBytes).toBe(200);
    expect(f.recommended).toEqual({ count: 1, bytes: 200 });
    expect(f.trashBytes).toBe(100);
  });
});

describe('Extended Storage Access comparison', () => {
  const entry = (
    id: string,
    over: Partial<NonNullable<ScanHistoryEntry['coverage']>> = {},
    status = 'completed',
  ) =>
    ({
      scanId: id,
      startedAt: '2026-12-16T10:00:00.000Z',
      status,
      coverage: {
        mode: 'full',
        extendedAccess: false,
        inventoried: true,
        inventoryRoots: [H],
        analysedBytes: 900,
        analysedFiles: 90,
        trashBytes: null,
        unscannedCount: { 'needs-extended-access': 2 },
        blocked: [`${H}/.Trash`, `${H}/Library/Mail`],
        ...over,
      },
    }) as unknown as ScanHistoryEntry;
  const now = entry('s2', {
    extendedAccess: true,
    analysedBytes: 1000,
    trashBytes: 100,
    unscannedCount: { excluded: 1 },
    blocked: [],
  });
  const h = (scans: ScanHistoryEntry[]) => ({ scans, cleanups: [] }) as unknown as History;

  it('compares with the last scan of the same scope that ran without access', () => {
    const x = accessComparison(h([entry('s1'), now]), scan())!;
    expect(x.previousBytes).toBe(900);
    expect(x.currentBytes).toBe(1000);
    expect(x.additionalBytes).toBe(100);
    expect(x.newlyAccessible).toEqual([`${H}/.Trash`, `${H}/Library/Mail`]);
    expect(x.trashBytes).toBe(100);
    expect(x.remainingTotal).toBe(1);
  });

  it('never compares different scopes, partial scans or a scan that already had access', () => {
    expect(accessComparison(h([entry('s1', { mode: 'disk' }), now]), scan())).toBeNull();
    expect(
      accessComparison(h([entry('s1', { inventoryRoots: [H, '/Volumes/X'] }), now]), scan()),
    ).toBeNull();
    expect(accessComparison(h([entry('s1', {}, 'cancelled'), now]), scan())).toBeNull();
    expect(
      accessComparison(h([entry('s0'), entry('s1', { extendedAccess: true }), now]), scan()),
    ).toBeNull();
    // Less storage found later is never shown as negative "discovered" storage.
    const less = entry('s2', { extendedAccess: true, analysedBytes: 800, blocked: [] });
    expect(accessComparison(h([entry('s1'), less]), scan())!.additionalBytes).toBe(0);
  });
});
