import { describe, expect, it } from 'vitest';
import {
  SNAPSHOT_PROJECT_LIMIT,
  ScanHistoryEntry,
  type CleanupHistoryEntry,
  type ScanSnapshot,
} from '@dsa/contracts';
import { compareScans } from '@dsa/core';

const b = (count: number, allocatedBytes: number, reclaimableBytes = allocatedBytes) => ({
  count,
  allocatedBytes,
  reclaimableBytes,
});
const proj = (root: string, size: number) => ({
  root,
  name: root.split('/').pop()!,
  reclaimableBytes: size,
  dependencyBytes: size,
  buildBytes: 0,
  cacheBytes: 0,
});

function snapshot(over: Partial<ScanSnapshot> = {}): ScanSnapshot {
  return {
    measuredCategories: ['node', 'rust', 'docker'],
    scanners: { node: 'ok', rust: 'ok', docker: 'ok' },
    byCategory: {},
    personal: { count: 0, allocatedBytes: 0 },
    unknownSizeCount: 0,
    projects: [],
    projectsTruncated: false,
    ...over,
  };
}

function entry(
  id: string,
  startedAt: string,
  over: Partial<ScanHistoryEntry> = {},
): ScanHistoryEntry {
  return {
    scanId: id,
    startedAt,
    durationMs: 1000,
    status: 'completed',
    partial: false,
    roots: ['/u/Projects'],
    candidateCount: 0,
    allocatedBytes: 0,
    reclaimableBytes: 0,
    projectCount: 0,
    warningCount: 0,
    ...over,
  };
}

describe('compareScans (#60)', () => {
  it('classifies added, removed, grew, shrank and unchanged categories and projects', () => {
    const before = entry('a', '2026-12-01T00:00:00Z', {
      allocatedBytes: 600,
      reclaimableBytes: 600,
      candidateCount: 3,
      projectCount: 3,
      snapshot: snapshot({
        byCategory: { node: b(2, 500), rust: b(1, 100) },
        projects: [
          proj('/u/Projects/web', 300),
          proj('/u/Projects/old', 200),
          proj('/u/Projects/same', 100),
        ],
      }),
    });
    const after = entry('b', '2026-12-08T00:00:00Z', {
      allocatedBytes: 1000,
      reclaimableBytes: 900,
      candidateCount: 4,
      projectCount: 3,
      snapshot: snapshot({
        byCategory: { node: b(2, 400), docker: b(2, 600, 500) },
        projects: [
          proj('/u/Projects/web', 250),
          proj('/u/Projects/new', 400),
          proj('/u/Projects/same', 100),
        ],
      }),
    });
    // Order of arguments does not matter: the older scan is "before".
    const cmp = compareScans(after, before);
    expect(cmp.before.scanId).toBe('a');
    expect(cmp.comparability).toBe('full');
    expect(cmp.reasons).toEqual([]);
    expect(cmp.totals).toEqual({
      allocatedDelta: 400,
      reclaimableDelta: 300,
      candidateDelta: 1,
      projectDelta: 0,
    });
    const cat = Object.fromEntries(cmp.categories.map((c) => [c.category, c]));
    expect(cat.docker!.change).toBe('added');
    expect(cat.docker!.allocatedDelta).toBe(600);
    expect(cat.rust!.change).toBe('removed');
    expect(cat.rust!.after).toEqual(b(0, 0));
    expect(cat.node!.change).toBe('shrank');
    expect(cat.node!.allocatedDelta).toBe(-100);
    // Sorted by size of change.
    expect(cmp.categories.map((c) => c.category)).toEqual(['docker', 'node', 'rust']);
    const p = Object.fromEntries(cmp.projects.map((x) => [x.name, x.change]));
    expect(p).toEqual({ new: 'added', old: 'removed', web: 'shrank', same: 'unchanged' });
    // Snapshots are not echoed back.
    expect('snapshot' in cmp.before).toBe(false);
  });

  it('marks a category not measured in one scan as unknown, never as removed', () => {
    const before = entry('a', '2026-12-01T00:00:00Z', {
      snapshot: snapshot({ byCategory: { docker: b(1, 900) } }),
    });
    const after = entry('b', '2026-12-02T00:00:00Z', {
      snapshot: snapshot({
        measuredCategories: ['node', 'rust'],
        scanners: { node: 'ok', rust: 'ok', docker: 'unavailable' },
      }),
    });
    const cmp = compareScans(before, after);
    expect(cmp.comparability).toBe('limited');
    expect(cmp.reasons.join(' ')).toMatch(/measured in only one scan: docker/);
    expect(cmp.reasons.join(' ')).toMatch(/Scanner availability changed between scans: docker/);
    const docker = cmp.categories.find((c) => c.category === 'docker')!;
    expect(docker.change).toBe('unknown');
    expect(docker.after).toBeNull();
    expect(docker.allocatedDelta).toBeNull();
    expect(docker.scanned).toBe(false);
  });

  it('reports different roots and partial scans, and treats out-of-scope projects as unknown', () => {
    const before = entry('a', '2026-12-01T00:00:00Z', {
      roots: ['/u/Projects', '/u/Work'],
      snapshot: snapshot({ projects: [proj('/u/Work/api', 500)] }),
    });
    const after = entry('b', '2026-12-02T00:00:00Z', {
      partial: true,
      snapshot: snapshot(),
    });
    const cmp = compareScans(before, after);
    expect(cmp.comparability).toBe('limited');
    expect(cmp.roots).toEqual({ common: ['/u/Projects'], onlyBefore: ['/u/Work'], onlyAfter: [] });
    expect(cmp.reasons).toContain('The scans searched different folders.');
    expect(cmp.reasons.some((r) => /later scan is partial/.test(r))).toBe(true);
    expect(cmp.projects[0]!.change).toBe('unknown');
    expect(cmp.projects[0]!.after).toBeNull();
  });

  it('does not call a small project removed when the later snapshot was truncated', () => {
    const many = Array.from({ length: SNAPSHOT_PROJECT_LIMIT }, (_, i) =>
      proj(`/u/Projects/p${i}`, 1000 + i),
    );
    const before = entry('a', '2026-12-01T00:00:00Z', {
      snapshot: snapshot({ projects: [...many, proj('/u/Projects/tiny', 5)] }),
    });
    const after = entry('b', '2026-12-02T00:00:00Z', {
      snapshot: snapshot({ projects: many, projectsTruncated: true }),
    });
    const cmp = compareScans(before, after);
    expect(cmp.projectsTruncated).toBe(true);
    expect(cmp.projects.find((p) => p.name === 'tiny')!.change).toBe('unknown');
  });

  it('falls back to totals for entries saved before snapshots existed', () => {
    const before = ScanHistoryEntry.parse(
      entry('a', '2026-12-01T00:00:00Z', { allocatedBytes: 100 }),
    );
    const after = entry('b', '2026-12-02T00:00:00Z', {
      allocatedBytes: 50,
      snapshot: snapshot(),
    });
    const cmp = compareScans(before, after);
    expect(cmp.comparability).toBe('summary-only');
    expect(cmp.totals.allocatedDelta).toBe(-50);
    expect(cmp.categories).toEqual([]);
    expect(cmp.reasons[0]).toMatch(/older version/);
  });

  it('lists cleanups between the scans with estimated and measured bytes kept apart', () => {
    const cleanup = (id: string, startedAt: string, measured: number | null) =>
      ({
        executionId: id,
        startedAt,
        dryRun: false,
        estimatedSucceededBytes: 700,
        measuredRecoveredBytes: measured,
      }) as CleanupHistoryEntry;
    const cmp = compareScans(
      entry('a', '2026-12-01T00:00:00Z', { snapshot: snapshot() }),
      entry('b', '2026-12-03T00:00:00Z', { snapshot: snapshot() }),
      [
        cleanup('x', '2026-11-30T00:00:00Z', 1),
        cleanup('y', '2026-12-02T00:00:00Z', null),
        cleanup('z', '2026-12-04T00:00:00Z', 1),
      ],
    );
    expect(cmp.cleanupsBetween).toEqual([
      {
        executionId: 'y',
        startedAt: '2026-12-02T00:00:00Z',
        dryRun: false,
        estimatedSucceededBytes: 700,
        measuredRecoveredBytes: null,
      },
    ]);
  });
});
