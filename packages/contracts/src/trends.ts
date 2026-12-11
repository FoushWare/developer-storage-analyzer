/**
 * Dependency-free growth trends over saved scan history (#61), shared by the dashboard
 * and tests. Kept out of `index.ts` so the dashboard bundle does not pull in zod.
 * Everything is computed locally from the history file; nothing leaves the computer.
 */
import type { ScanHistoryEntry } from './index.ts';

export interface TrendPoint {
  scanId: string;
  startedAt: string;
  allocatedBytes: number;
  reclaimableBytes: number;
  /** Some items could not be read: the point may be low. */
  partial: boolean;
  /** This scan searched different folders than the one before it. */
  scopeChanged: boolean;
  /** Per-category on-disk bytes; null for scans saved before snapshots existed. */
  byCategory: Record<string, number> | null;
}

export interface CategoryGrowth {
  category: string;
  firstBytes: number;
  lastBytes: number;
  deltaBytes: number;
}

export interface TrendSummary {
  /** First and last complete scans over the same folders as the latest scan. */
  fromScanId: string;
  toScanId: string;
  days: number;
  allocatedDelta: number;
  reclaimableDelta: number;
  /** Average change per day across that span; null when the span is under one day. */
  allocatedPerDay: number | null;
  /** Categories measured in both ends, largest growth first (shrinking ones last). */
  categories: CategoryGrowth[];
}

export interface Trends {
  points: TrendPoint[];
  /** Null with fewer than two comparable complete scans. */
  summary: TrendSummary | null;
  /** Completed scans that were left out of the summary, and why. */
  excluded: { partial: number; otherFolders: number };
}

const DAY = 86_400_000;
const rootsKey = (e: ScanHistoryEntry) => [...e.roots].sort().join('\u0000');

/**
 * Trend over completed scans in the last `days` days (all when `days` is null).
 * Failed and cancelled scans are never plotted.
 */
export function scanTrends(
  scans: readonly ScanHistoryEntry[],
  opts: { now: number; days: number | null },
): Trends {
  const since = opts.days === null ? -Infinity : opts.now - opts.days * DAY;
  const done = scans
    .filter((s) => s.status === 'completed' && Date.parse(s.startedAt) >= since)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const points: TrendPoint[] = done.map((s, i) => ({
    scanId: s.scanId,
    startedAt: s.startedAt,
    allocatedBytes: s.allocatedBytes,
    reclaimableBytes: s.reclaimableBytes,
    partial: s.partial,
    scopeChanged: i > 0 && rootsKey(done[i - 1]!) !== rootsKey(s),
    byCategory: s.snapshot
      ? Object.fromEntries(
          Object.entries(s.snapshot.byCategory).map(([k, v]) => [k, v.allocatedBytes]),
        )
      : null,
  }));

  const last = done.at(-1);
  if (!last) return { points, summary: null, excluded: { partial: 0, otherFolders: 0 } };
  const key = rootsKey(last);
  const otherFolders = done.filter((s) => rootsKey(s) !== key).length;
  const span = done.filter((s) => rootsKey(s) === key);
  const partial = span.filter((s) => s.partial).length;
  const usable = span.filter((s) => !s.partial);
  const excluded = { partial, otherFolders };
  if (usable.length < 2) return { points, summary: null, excluded };

  const first = usable[0]!;
  const end = usable.at(-1)!;
  const ms = Date.parse(end.startedAt) - Date.parse(first.startedAt);
  const allocatedDelta = end.allocatedBytes - first.allocatedBytes;
  const categories: CategoryGrowth[] = [];
  if (first.snapshot && end.snapshot) {
    const a = first.snapshot;
    const b = end.snapshot;
    const measured = a.measuredCategories.filter((c) => b.measuredCategories.includes(c));
    for (const category of measured) {
      const firstBytes = a.byCategory[category]?.allocatedBytes ?? 0;
      const lastBytes = b.byCategory[category]?.allocatedBytes ?? 0;
      if (firstBytes || lastBytes)
        categories.push({ category, firstBytes, lastBytes, deltaBytes: lastBytes - firstBytes });
    }
    categories.sort((x, y) => y.deltaBytes - x.deltaBytes || x.category.localeCompare(y.category));
  }
  return {
    points,
    excluded,
    summary: {
      fromScanId: first.scanId,
      toScanId: end.scanId,
      days: ms / DAY,
      allocatedDelta,
      reclaimableDelta: end.reclaimableBytes - first.reclaimableBytes,
      allocatedPerDay: ms >= DAY ? allocatedDelta / (ms / DAY) : null,
      categories,
    },
  };
}
