import { describe, expect, it } from 'vitest';
import type { ScanHistoryEntry, ScanSnapshot } from '@dsa/contracts';
import { scanTrends } from '@dsa/contracts/trends';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-31T00:00:00Z');
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

function snap(
  byCategory: Record<string, number>,
  measured = Object.keys(byCategory),
): ScanSnapshot {
  return {
    measuredCategories: measured as ScanSnapshot['measuredCategories'],
    scanners: {},
    byCategory: Object.fromEntries(
      Object.entries(byCategory).map(([k, v]) => [
        k,
        { count: 1, allocatedBytes: v, reclaimableBytes: v },
      ]),
    ),
    personal: { count: 0, allocatedBytes: 0 },
    unknownSizeCount: 0,
    projects: [],
    projectsTruncated: false,
  };
}

function scan(
  id: string,
  daysAgo: number,
  bytes: number,
  over: Partial<ScanHistoryEntry> = {},
): ScanHistoryEntry {
  return {
    scanId: id,
    startedAt: at(daysAgo),
    durationMs: 1,
    status: 'completed',
    partial: false,
    roots: ['/u/Projects'],
    candidateCount: 1,
    allocatedBytes: bytes,
    reclaimableBytes: bytes / 2,
    projectCount: 1,
    warningCount: 0,
    ...over,
  };
}

describe('scanTrends (#61)', () => {
  it('plots completed scans in time order and summarises growth per day and category', () => {
    const t = scanTrends(
      [
        scan('c', 0, 3000, { snapshot: snap({ node: 2500, rust: 500 }) }),
        scan('a', 10, 1000, { snapshot: snap({ node: 500, rust: 500 }) }),
        scan('x', 5, 9999, { status: 'cancelled' }),
        scan('b', 5, 2000),
      ],
      { now: NOW, days: 30 },
    );
    expect(t.points.map((p) => p.scanId)).toEqual(['a', 'b', 'c']);
    expect(t.points[1]!.byCategory).toBeNull();
    expect(t.summary).toMatchObject({
      fromScanId: 'a',
      toScanId: 'c',
      days: 10,
      allocatedDelta: 2000,
      reclaimableDelta: 1000,
      allocatedPerDay: 200,
    });
    expect(t.summary!.categories).toEqual([
      { category: 'node', firstBytes: 500, lastBytes: 2500, deltaBytes: 2000 },
      { category: 'rust', firstBytes: 500, lastBytes: 500, deltaBytes: 0 },
    ]);
  });

  it('honours the time range', () => {
    const scans = [scan('old', 60, 1), scan('a', 10, 2), scan('b', 1, 3)];
    expect(scanTrends(scans, { now: NOW, days: 30 }).points).toHaveLength(2);
    expect(scanTrends(scans, { now: NOW, days: null }).points).toHaveLength(3);
    expect(scanTrends(scans, { now: NOW, days: 7 }).summary).toBeNull();
  });

  it('leaves partial scans and scans of other folders out of the summary', () => {
    const t = scanTrends(
      [
        scan('a', 9, 100, { roots: ['/u/Other'] }),
        scan('b', 8, 200),
        scan('c', 4, 50, { partial: true }),
        scan('d', 1, 400),
      ],
      { now: NOW, days: null },
    );
    expect(t.points.map((p) => p.scopeChanged)).toEqual([false, true, false, false]);
    expect(t.excluded).toEqual({ partial: 1, otherFolders: 1 });
    expect(t.summary).toMatchObject({ fromScanId: 'b', toScanId: 'd', allocatedDelta: 200 });
  });

  it('only ranks categories measured at both ends and gives no per-day rate under a day', () => {
    const t = scanTrends(
      [
        scan('a', 0.5, 1, { snapshot: snap({ node: 1, docker: 5 }, ['node']) }),
        scan('b', 0, 2, { snapshot: snap({ node: 3, docker: 50 }) }),
      ],
      { now: NOW, days: null },
    );
    expect(t.summary!.allocatedPerDay).toBeNull();
    expect(t.summary!.categories.map((c) => c.category)).toEqual(['node']);
  });

  it('has no summary with fewer than two usable scans', () => {
    expect(scanTrends([], { now: NOW, days: 30 })).toEqual({
      points: [],
      summary: null,
      excluded: { partial: 0, otherFolders: 0 },
    });
    expect(scanTrends([scan('a', 1, 1)], { now: NOW, days: 30 }).summary).toBeNull();
  });
});
