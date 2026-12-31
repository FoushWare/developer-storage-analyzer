import { describe, expect, it } from 'vitest';
import type { Candidate, History, ScanResult } from '@dsa/contracts';
import { computeTotals, reconcileScanAfterCleanup } from '@dsa/core';
import { reclaimableTotal, savingsSummary } from '@dsa/contracts/selection';
import {
  afterEmptying,
  cleanupMetrics,
  opportunityGroups,
  personalOpportunities,
} from '../../apps/dashboard/src/storageModel.ts';

/**
 * Actionable storage metrics (v0.5.1): Potential savings, its categories, Recommended,
 * Selected and Recovered come from one snapshot and one rule. Synthetic data only.
 */
type Over = Partial<Omit<Candidate, 'sizes'>> & { shared?: number };
let n = 0;
function cand(path: string, bytes: number | null, o: Over = {}): Candidate {
  const { shared = 0, ...rest } = o;
  return {
    id: `c${++n}`,
    scannerId: 'test',
    category: 'node',
    displayName: path.split('/').pop()!,
    path,
    resourceId: null,
    risk: 'low',
    eligible: true,
    personalData: false,
    cleanup: { method: 'trash', native: null },
    sizes: {
      logicalBytes: bytes,
      allocatedBytes: bytes === null ? null : bytes + shared,
      reclaimableBytes: bytes,
      sharedBytes: shared,
    },
    ...rest,
  } as unknown as Candidate;
}

const H = '/Users/demo';
const items = [
  cand(`${H}/p/node_modules`, 1000),
  cand(`${H}/p/node_modules/.cache`, 300), // nested: inside the one above
  cand(`${H}/rusty/target`, 2000, { category: 'rust' }),
  cand(`${H}/.cargo/registry`, 800, { category: 'rust', risk: 'medium' }),
  cand(`${H}/.npm/_cacache`, 500, {
    category: 'package-cache',
    cleanup: { method: 'native', native: null },
  }),
  cand(`${H}/.pnpm-store`, 50, { category: 'package-cache', shared: 4000 }), // hard links
  cand(`${H}/Library/Xcode/Archives`, 7000, { category: 'xcode', eligible: false }), // report-only
  cand(`${H}/Movies/big.mov`, 9000, { category: 'large-files', personalData: true }),
  cand(`${H}/unknown`, null, { category: 'other' }),
  cand(`${H}/.cache/models/shared`, 0, { category: 'ai', shared: 5000 }), // saves nothing
];
const rec = new Set([items[0]!.id, items[2]!.id]);
const isRec = (c: Candidate) => rec.has(c.id);

function scan(candidates: Candidate[]): ScanResult {
  return {
    scanId: 's1',
    scanners: [],
    warnings: [],
    candidates,
    projects: [],
    mode: 'full',
    status: 'completed',
    partial: false,
    warningCount: 0,
    durationMs: 1,
    finishedAt: new Date().toISOString(),
    totals: computeTotals(candidates),
    disk: null,
    inventory: null,
  } as unknown as ScanResult;
}

describe('potential savings by category', () => {
  const { total, groups } = opportunityGroups(items, isRec);

  it('adds up exactly to Potential savings, nested items counted once', () => {
    expect(total).toBe(savingsSummary(items, isRec).potential.bytes);
    expect(groups.reduce((a, g) => a + g.bytes, 0)).toBe(total);
    expect(total).toBe(1000 + 2000 + 800 + 500 + 50);
    const node = groups.find((g) => g.category === 'node')!;
    expect(node.items).toHaveLength(1); // the nested .cache is covered by node_modules
  });

  it('never includes report-only, protected or personal items', () => {
    const ids = groups.flatMap((g) => g.items.map((i) => i.path));
    expect(ids).not.toContain(`${H}/Library/Xcode/Archives`);
    expect(ids).not.toContain(`${H}/Movies/big.mov`);
  });

  it('counts hard-linked (shared) bytes out and unknown sizes apart, never as 0', () => {
    const caches = groups.find((g) => g.category === 'package-cache')!;
    expect(caches.bytes).toBe(550); // not the 4,000 shared bytes
    const other = groups.find((g) => g.category === 'other')!;
    expect(other.unknown).toBe(1);
    expect(other.bytes).toBe(0);
  });

  it('describes each category: largest first, risk, method and the recommended part', () => {
    expect(groups[0]!.category).toBe('rust');
    const rust = groups[0]!;
    expect(rust.risks).toEqual({ low: 1, medium: 1, high: 0 });
    expect(rust.recommended).toEqual({ count: 1, bytes: 2000 });
    const caches = groups.find((g) => g.category === 'package-cache')!;
    expect(caches.methods).toEqual({ trash: 1, native: 1, delete: 0 });
  });

  it('hides categories and items that save nothing (0 B reclaimable)', () => {
    expect(groups.some((g) => g.category === 'ai')).toBe(false);
    expect(savingsSummary(items, isRec).opportunities.some((c) => c.category === 'ai')).toBe(false);
  });

  it('lists large personal files apart, for the user to choose', () => {
    expect(personalOpportunities(items)).toEqual({ count: 1, bytes: 9000 });
  });
});

describe('cleanup metrics from one snapshot', () => {
  const s = scan(items);
  it('engine totals (CLI) and the dashboard figure agree', () => {
    expect(s.totals.reclaimableBytes).toBe(cleanupMetrics(s, rec, new Set(), null).potential.bytes);
  });

  it('Recommended ⊆ Potential savings; Selected counts nested items once', () => {
    const sel = new Set([items[0]!.id, items[1]!.id, items[3]!.id]);
    const m = cleanupMetrics(s, rec, sel, null);
    expect(m.recommended.bytes).toBeLessThanOrEqual(m.potential.bytes);
    expect(m.recommended).toEqual({ bytes: 3000, count: 2 });
    expect(m.selected).toEqual({ bytes: 1800, count: 3, unknown: 0 });
    expect(m.recovered).toBeNull();
  });

  it('Recovered is the last real cleanup, measured; a dry run or estimate never counts', () => {
    const entry = (startedAt: string, dryRun: boolean, measured: number | null) => ({
      executionId: startedAt,
      startedAt,
      dryRun,
      succeeded: 1,
      breakdown: { movedToTrashBytes: 700, deletedBytes: 0, toolCleanedBytes: 0 },
      measuredRecoveredBytes: measured,
      estimatedSucceededBytes: 700,
    });
    const history = {
      scans: [],
      cleanups: [
        entry('2026-12-01T10:00:00Z', false, 500),
        entry('2026-12-02T10:00:00Z', false, null),
        entry('2026-12-03T10:00:00Z', true, 9999),
      ],
    } as unknown as History;
    const m = cleanupMetrics(s, rec, new Set(), history);
    expect(m.recovered).toEqual({
      measuredBytes: null, // not measured: never replaced by the estimate
      movedToTrashBytes: 700,
      at: '2026-12-02T10:00:00Z',
    });
  });
});

it('keeps a Trash move distinct from measured recovery and from remaining candidates', () => {
  const moved = cand('/work/old/node_modules', 2e9);
  const remaining = cand('/work/api/target', 3e9);
  const before = scan([moved, remaining]);
  const disk = { freeBytes: 10e9, totalBytes: 100e9 };
  expect(computeTotals(before.candidates).reclaimableBytes).toBe(5e9);
  expect(afterEmptying(disk, { status: 'measured', reclaimable: 3e9 })).toBe(13e9);
  const after = reconcileScanAfterCleanup({ ...before, projects: [] }, new Set([moved.id]));
  expect(after.candidates.map((c) => c.id)).toEqual([remaining.id]);
  expect(after.totals.reclaimableBytes).toBe(3e9);
  expect(afterEmptying(disk, { status: 'measured', reclaimable: 5e9 })).toBe(15e9);
  expect(disk.freeBytes).toBe(10e9);
});

import {
  developerCoverage,
  developerGroups,
  developerSelection,
} from '../../apps/dashboard/src/developerModel.ts';
it('limits developer opportunities to classified eligible, disjoint items even in partial scans', () => {
  const s = scan([
    cand('/npm', 30, { category: 'package-cache' }),
    cand('/npm/nested', 10),
    cand('/pnpm', null, { category: 'package-cache' }),
    cand('/browser', 12, { category: 'browser-caches' }),
    cand('/personal', 20, { personalData: true }),
    cand('/db', 10, { eligible: false }),
    cand('/source', 10, { risk: 'protected' }),
    cand('/app', 30, { category: 'app-leftovers' }),
    cand('/vol', 20, { category: 'docker', resourceId: 'docker:volumes' }),
  ]);
  s.partial = true;
  const { items, groups } = developerGroups(s);
  expect(items.map((c) => c.path)).toEqual(['/npm', '/pnpm']);
  expect(groups.get('packages')).toHaveLength(2);
  expect(developerGroups(scan([])).items).toEqual([]);
});
it('keeps project age separate from risk and includes only supported Docker candidates', () => {
  const project = { id: 'old', root: '/old', name: 'old' };
  const s = scan([
    cand('/old/node_modules', 42, { project, risk: 'medium' }),
    cand('/new/node_modules', 12, { project: { ...project, id: 'new' } }),
    cand('/docker', 99, { category: 'docker', resourceId: 'docker:build-cache' }),
  ]);
  s.finishedAt = '2026-12-30T00:00:00Z';
  s.projects = [
    { ...project, lastModifiedAt: '2026-01-01T00:00:00Z' } as ScanResult['projects'][number],
  ];
  const { groups } = developerGroups(s);
  expect(groups.get('older')?.[0]?.risk).toBe('medium');
  expect(groups.get('deps')).toHaveLength(1);
  expect(groups.get('docker')).toHaveLength(1);
});

it('distinguishes targeted, incomplete and broad developer coverage', () => {
  const s = scan([]);
  expect(developerCoverage(s)).toBe('targeted');
  const inventory = {
    complete: true,
    roots: [],
    totals: { allocatedBytes: 90, logicalBytes: 90, files: 1 },
    categories: {},
    unscanned: [],
    unscannedCount: {},
  } as unknown as NonNullable<ScanResult['inventory']>;
  const broad = {
    ...s,
    inventory,
    disk: { totalBytes: 100, usedBytes: 95, freeBytes: 5, mount: '/' },
  };
  expect(developerCoverage(broad)).toBe('broad');
  expect(developerCoverage({ ...broad, partial: true })).toBe('partial');
  expect(developerCoverage({ ...broad, status: 'cancelled' })).toBe('partial');
  expect(developerCoverage({ ...broad, mode: 'media' })).toBe('targeted');
  expect(developerCoverage({ ...broad, disk: null })).toBe('partial');
  expect(developerCoverage({ ...broad, inventory: { ...inventory, complete: false } })).toBe(
    'partial',
  );
  expect(
    developerCoverage({
      ...broad,
      inventory: { ...inventory, unscannedCount: { 'permission-denied': 1 } },
    }),
  ).toBe('partial');
});

it('counts developer and other selections without modifying the shared selection', () => {
  const { eligible } = developerGroups(scan(items));
  const selection = new Set([items[0]!.id, items[1]!.id, items[7]!.id, items[8]!.id]);
  const { selected, otherCount } = developerSelection(eligible, selection);
  expect(selected.map((c) => c.id)).toEqual([items[0]!.id, items[1]!.id]);
  expect(otherCount).toBe(2);
  expect(reclaimableTotal(selected).bytes).toBe(1000);
  expect(selection.size).toBe(4);
});

import { treeRows, selectable, estimateText } from '../../apps/dashboard/src/cleanupTree.ts';

it('keeps inventory discoverable without inventing eligible targets', () => {
  const s = scan([]);
  s.inventory = {
    categories: {
      dependencies: { files: 3, allocatedBytes: 99 },
      videos: { files: 1, allocatedBytes: 24 },
    },
    largestFiles: [],
    directories: [],
    unscanned: [{ path: '/demo/private', reason: 'permission-denied' }],
  } as unknown as ScanResult['inventory'];
  const rows = treeRows(s);
  expect(rows.map((r) => r.group)).toEqual(['other', 'deps', 'media']);
  expect(rows[0]?.size).toBeNull();
  expect(rows.some((r) => selectable(r.c))).toBe(false);
  expect(selectable(cand('/demo/config', 10, { risk: 'protected' }))).toBe(false);
  expect(selectable(cand('/demo/file', 10, { eligible: false }))).toBe(false);
  expect(
    estimateText(
      [cand('/demo/lib', 100), cand('/demo/lib/file', 30), cand('/demo/unknown', null)],
      String,
      'unknown',
    ),
  ).toBe('100 + unknown');
});

import { manualScope } from '../../apps/dashboard/src/cleanupTree.ts';
it('counts nested multi-GB projects and personal files only once and preserves unknowns', () => {
  const s = scan([
    cand('/demo/app/media.mov', 4e9, { personalData: true }),
    cand('/demo/movie.mp4', 3e9, { personalData: true }),
  ]);
  s.inventory = {
    checkouts: [
      { root: '/demo/app', size: 24e9 },
      { root: '/demo/app/sub', size: 8e9 },
    ],
  } as unknown as NonNullable<ScanResult['inventory']>;
  expect(manualScope(s)).toEqual({ projects: 24e9, personal: 3e9 });
  s.inventory.checkouts![0]!.size = null;
  expect(manualScope(s).projects).toBeNull();
});
