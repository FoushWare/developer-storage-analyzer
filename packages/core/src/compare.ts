import {
  SNAPSHOT_PROJECT_LIMIT,
  type CleanupHistoryEntry,
  type ScanComparison,
  type ScanCoverageSummary,
  type ScanHistoryEntry,
  type ScanResult,
  type ScanSnapshot,
  type SizeChange,
} from '@dsa/contracts';
import { isWithin } from './paths.ts';

type Bucket = { count: number; allocatedBytes: number; reclaimableBytes: number };

/**
 * What a finished scan could analyse, saved with its history entry so that a later scan of
 * the same scope can show what changed (e.g. after Extended Storage Access was turned on).
 */
export function coverageSummary(
  r: ScanResult,
  extendedAccess: boolean | null,
): ScanCoverageSummary {
  const inv = r.inventory;
  const blocked = new Set<string>();
  for (const u of inv?.unscanned ?? [])
    if (u.reason === 'permission-denied' || u.reason === 'needs-extended-access')
      blocked.add(u.path);
  for (const w of r.warnings) if (w.code === 'permission-denied' && w.path) blocked.add(w.path);
  const trashListed = inv ? !inv.unscanned.some((u) => /[/\\]\.Trash$/.test(u.path)) : false;
  return {
    mode: r.mode,
    extendedAccess,
    inventoried: Boolean(inv),
    inventoryRoots: (inv?.roots.map((x) => x.path) ?? []).sort(),
    analysedBytes: inv?.totals.allocatedBytes ?? 0,
    analysedFiles: inv?.totals.files ?? 0,
    trashBytes: inv && trashListed ? (inv.categories.trash?.allocatedBytes ?? 0) : null,
    unscannedCount: { ...(inv?.unscannedCount ?? {}) },
    blocked: [...blocked].sort().slice(0, 200),
  };
}

/** Compact, comparable breakdown of a finished scan, saved with its history entry. */
export function buildSnapshot(r: ScanResult): ScanSnapshot {
  const measured = new Set(r.scanners.filter((s) => s.status === 'ok').map((s) => s.category));
  const projects = r.projects
    .map((p) => ({
      root: p.root,
      name: p.name,
      reclaimableBytes: p.reclaimableBytes,
      dependencyBytes: p.dependencyBytes,
      buildBytes: p.buildBytes,
      cacheBytes: p.cacheBytes,
    }))
    .sort((a, b) => b.reclaimableBytes - a.reclaimableBytes || a.root.localeCompare(b.root));
  return {
    // An empty category list means "all categories" was requested.
    measuredCategories: [...measured]
      .filter((c) => !r.categories.length || r.categories.includes(c))
      .sort(),
    scanners: Object.fromEntries(r.scanners.map((s) => [s.id, s.status])),
    byCategory: Object.fromEntries(
      Object.entries(r.totals.byCategory).map(([k, v]) => [
        k,
        { count: v.count, allocatedBytes: v.allocatedBytes, reclaimableBytes: v.reclaimableBytes },
      ]),
    ),
    personal: { count: r.totals.personal.count, allocatedBytes: r.totals.personal.allocatedBytes },
    unknownSizeCount: r.totals.unknownSizeCount,
    projects: projects.slice(0, SNAPSHOT_PROJECT_LIMIT),
    projectsTruncated: projects.length > SNAPSHOT_PROJECT_LIMIT,
  };
}

function classify(before: Bucket | null, after: Bucket | null): SizeChange {
  if (!before || !after)
    return { before, after, allocatedDelta: null, reclaimableDelta: null, change: 'unknown' };
  const allocatedDelta = after.allocatedBytes - before.allocatedBytes;
  const reclaimableDelta = after.reclaimableBytes - before.reclaimableBytes;
  const change =
    before.count === 0 && after.count > 0
      ? 'added'
      : before.count > 0 && after.count === 0
        ? 'removed'
        : allocatedDelta > 0
          ? 'grew'
          : allocatedDelta < 0
            ? 'shrank'
            : 'unchanged';
  return { before, after, allocatedDelta, reclaimableDelta, change };
}

const EMPTY: Bucket = { count: 0, allocatedBytes: 0, reclaimableBytes: 0 };
const byMagnitude = (a: SizeChange, b: SizeChange) =>
  Math.abs(b.allocatedDelta ?? 0) - Math.abs(a.allocatedDelta ?? 0) ||
  Number(b.allocatedDelta === null) - Number(a.allocatedDelta === null);

function strip(e: ScanHistoryEntry): Omit<ScanHistoryEntry, 'snapshot'> {
  const { snapshot: _s, ...rest } = e;
  return rest;
}

/**
 * Compare two saved scans (older first). Sizes are scan-time estimates on both sides:
 * the result never claims measured recovery. Scope differences (roots, categories,
 * unavailable scanners, partial scans) are reported and lower `comparability`.
 */
export function compareScans(
  a: ScanHistoryEntry,
  b: ScanHistoryEntry,
  cleanups: readonly CleanupHistoryEntry[] = [],
): ScanComparison {
  const [before, after] = Date.parse(a.startedAt) <= Date.parse(b.startedAt) ? [a, b] : [b, a];
  const reasons: string[] = [];
  const rootsBefore = new Set(before.roots);
  const rootsAfter = new Set(after.roots);
  const roots = {
    common: before.roots.filter((r) => rootsAfter.has(r)),
    onlyBefore: before.roots.filter((r) => !rootsAfter.has(r)),
    onlyAfter: after.roots.filter((r) => !rootsBefore.has(r)),
  };
  if (roots.onlyBefore.length || roots.onlyAfter.length)
    reasons.push('The scans searched different folders.');
  for (const [label, e] of [
    ['earlier', before],
    ['later', after],
  ] as const) {
    if (e.status !== 'completed') reasons.push(`The ${label} scan was ${e.status}.`);
    else if (e.partial)
      reasons.push(`The ${label} scan is partial (some items could not be read).`);
  }

  const totals = {
    allocatedDelta: after.allocatedBytes - before.allocatedBytes,
    reclaimableDelta: after.reclaimableBytes - before.reclaimableBytes,
    candidateDelta: after.candidateCount - before.candidateCount,
    projectDelta: after.projectCount - before.projectCount,
  };
  const cleanupsBetween = cleanups
    .filter((c) => c.startedAt > before.startedAt && c.startedAt < after.startedAt)
    .map((c) => ({
      executionId: c.executionId,
      startedAt: c.startedAt,
      dryRun: c.dryRun,
      estimatedSucceededBytes: c.estimatedSucceededBytes,
      measuredRecoveredBytes: c.measuredRecoveredBytes,
    }));

  const sb = before.snapshot;
  const sa = after.snapshot;
  if (!sb || !sa) {
    reasons.unshift(
      'One of the scans was saved by an older version without a category breakdown; only totals can be compared.',
    );
    return {
      before: strip(before),
      after: strip(after),
      comparability: 'summary-only',
      reasons,
      roots,
      totals,
      categories: [],
      projects: [],
      projectsTruncated: false,
      cleanupsBetween,
    };
  }

  const measuredB = new Set<string>(sb.measuredCategories);
  const measuredA = new Set<string>(sa.measuredCategories);
  const onlyOne = [...new Set([...measuredB, ...measuredA])].filter(
    (c) => measuredB.has(c) !== measuredA.has(c),
  );
  if (onlyOne.length)
    reasons.push(`Some categories were measured in only one scan: ${onlyOne.sort().join(', ')}.`);
  const scannerDiffs = Object.keys({ ...sb.scanners, ...sa.scanners })
    .filter((id) => sb.scanners[id] && sa.scanners[id] && sb.scanners[id] !== sa.scanners[id])
    .sort();
  if (scannerDiffs.length)
    reasons.push(`Scanner availability changed between scans: ${scannerDiffs.join(', ')}.`);

  const catKeys = new Set([
    ...Object.keys(sb.byCategory),
    ...Object.keys(sa.byCategory),
    ...measuredB,
    ...measuredA,
  ]);
  const categories = [...catKeys]
    .map((category) => {
      const bb = sb.byCategory[category] ?? (measuredB.has(category) ? EMPTY : null);
      const ba = sa.byCategory[category] ?? (measuredA.has(category) ? EMPTY : null);
      return {
        category,
        scanned: measuredB.has(category) && measuredA.has(category),
        ...classify(bb, ba),
      };
    })
    .filter((c) => (c.before?.count ?? 0) > 0 || (c.after?.count ?? 0) > 0)
    .sort((x, y) => byMagnitude(x, y) || x.category.localeCompare(y.category));

  const projBucket = (p: ScanSnapshot['projects'][number]): Bucket => ({
    count: 1,
    allocatedBytes: p.dependencyBytes + p.buildBytes + p.cacheBytes,
    reclaimableBytes: p.reclaimableBytes,
  });
  const smallest = (s: ScanSnapshot) =>
    s.projects.length ? Math.min(...s.projects.map((p) => p.reclaimableBytes)) : 0;
  const inScope = (root: string, scanRoots: readonly string[]) =>
    scanRoots.some((r) => r === root || isWithin(root, r));
  const pb = new Map(sb.projects.map((p) => [p.root, p]));
  const pa = new Map(sa.projects.map((p) => [p.root, p]));
  const projects = [...new Set([...pb.keys(), ...pa.keys()])]
    .map((root) => {
      const x = pb.get(root);
      const y = pa.get(root);
      const name = (y ?? x)!.name;
      if (x && y) return { root, name, ...classify(projBucket(x), projBucket(y)) };
      // Present on one side only: it is new/gone only if the other scan looked there and
      // would have kept it (it was not below the other snapshot's cut-off).
      const [present, other, otherRoots] = x
        ? ([x, sa, after.roots] as const)
        : ([y!, sb, before.roots] as const);
      const belowCut = other.projectsTruncated && present.reclaimableBytes <= smallest(other);
      const known = inScope(root, otherRoots) && !belowCut;
      const bucket = projBucket(present);
      const change = !known
        ? classify(x ? bucket : null, y ? bucket : null)
        : x
          ? classify(bucket, EMPTY)
          : classify(EMPTY, bucket);
      return { root, name, ...change };
    })
    .sort((x, y) => byMagnitude(x, y) || x.root.localeCompare(y.root));

  return {
    before: strip(before),
    after: strip(after),
    comparability: reasons.length ? 'limited' : 'full',
    reasons,
    roots,
    totals,
    categories,
    projects,
    projectsTruncated: sb.projectsTruncated || sa.projectsTruncated,
    cleanupsBetween,
  };
}
