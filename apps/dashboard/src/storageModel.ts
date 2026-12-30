/**
 * One vocabulary for the scan journey (v0.5.1). Every page that shows scan figures uses
 * these definitions, so the same word always means the same number:
 *
 * - Total analysed storage: every byte this scan measured, each counted once (the storage
 *   inventory plus cleanup items it did not cover). Quick developer and media scans have
 *   no inventory: there it is the recognised items only.
 * - Recognised items: what the scanners identified by name (caches, build output, large
 *   personal files…). A subset of the analysed storage, never added to it.
 * - Cleanup candidates: recognised items the safety policy allows to clean.
 * - Potential savings: the estimated reclaimable space of the cleanup opportunities
 *   (eligible, not personal files), nested items counted once.
 * - Recommended cleanup: the verified low-risk part of it (an estimate).
 * - Selected: what the user picked for review (nested items counted once).
 * - Measured recovered: free space measured after a real cleanup (History).
 *
 * Nothing here turns report-only inventory into a cleanup candidate.
 */
import {
  CATEGORY_GROUP,
  PROJECT_HINTS,
  CATEGORY_POSTURE,
  scanIssues,
  storageAccounting,
  type CoverageReason,
  type History,
  type ScanCoverageSummary,
  type ScanHistoryEntry,
  type ScanResult,
  type StorageCategory,
  type StorageGroup,
} from '@dsa/contracts';
import { outermostOnly, savingsSummary, selectionEstimate } from '@dsa/contracts/selection';

// ------------------------------------------------------------------ colours and icons

/** Storage group colours: the same on the Overview map, the Scan results and the Explorer. */
export const GROUP_COLOR: Record<StorageGroup, string> = {
  developer: 'var(--accent)',
  media: 'var(--cat-personal)',
  personal: 'var(--cat-3)',
  applications: 'var(--cat-2)',
  system: 'var(--cat-6)',
  other: 'var(--cat-other)',
};

export const categoryColor = (c: StorageCategory): string =>
  GROUP_COLOR[CATEGORY_GROUP[c] ?? 'other'];

/** Report-only or protected storage: never offered for cleanup from the inventory. */
export const isProtectedCategory = (c: StorageCategory) =>
  CATEGORY_POSTURE[c] === 'protected' || CATEGORY_POSTURE[c] === 'report-only';

// ------------------------------------------------------------------ scan outcome

export type OutcomeKind = 'completed' | 'partial' | 'cancelled' | 'failed' | 'empty';

export interface ScanOutcome {
  kind: OutcomeKind;
  /** Locations the system refused to list (permission denied). */
  unreadable: number;
  /** Locations skipped on purpose, by reason (exclusions, protected app data…). */
  skipped: Partial<Record<CoverageReason, number>>;
  skippedTotal: number;
  /** Scanners that failed. */
  scannerErrors: number;
  /** Locations that were missing when the scan ran. */
  missing: number;
}

export function scanOutcome(scan: ScanResult): ScanOutcome {
  // Same accounting as the CLI and the status line (contracts/accounting scanIssues).
  const { unreadable, skipped, skippedTotal, scannerErrors, missing } = scanIssues(scan);
  const analysed = storageAccounting(scan).discoveredBytes;
  const kind: OutcomeKind =
    scan.status === 'failed'
      ? 'failed'
      : scan.status === 'cancelled'
        ? 'cancelled'
        : scan.candidates.length === 0 && analysed === 0
          ? 'empty'
          : scan.partial || unreadable > 0 || scannerErrors > 0
            ? 'partial'
            : 'completed';
  return { kind, unreadable, skipped, skippedTotal, scannerErrors, missing };
}

// ------------------------------------------------------------------ figures

export interface ScanFigures {
  inventoried: boolean;
  analysedBytes: number;
  analysedFiles: number | null;
  recognised: { count: number; bytes: number };
  candidates: { count: number; bytes: number };
  reclaimableBytes: number;
  recommended: { count: number; bytes: number };
  trashBytes: number | null;
  /** Largest storage categories (inventory) or recognised groups (targeted scans). */
  largest: Array<{ category: StorageCategory; bytes: number; files: number }>;
}

export function scanFigures(scan: ScanResult, recommended: ReadonlySet<string>): ScanFigures {
  const acct = storageAccounting(scan);
  const items = outermostOnly(scan.candidates);
  const sum = (l: typeof items) => l.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  // Potential savings and Recommended cleanup come from one rule (savingsSummary), so the
  // recommended part is always contained in the potential savings.
  const s = savingsSummary(scan.candidates, (c) => recommended.has(c.id));
  const opp = outermostOnly(s.opportunities);
  return {
    inventoried: acct.inventoried,
    analysedBytes: acct.discoveredBytes,
    analysedFiles: acct.discoveredFiles,
    recognised: { count: items.length, bytes: sum(items) },
    candidates: { count: opp.length, bytes: sum(opp) },
    reclaimableBytes: s.potential.bytes,
    recommended: { count: s.recommended.items.length, bytes: s.recommended.bytes },
    trashBytes: acct.trashBytes,
    largest: acct.byCategory
      .filter((c) => c.allocatedBytes > 0)
      .map((c) => ({ category: c.category, bytes: c.allocatedBytes, files: c.files })),
  };
}

// ------------------------------------------------------------------ Extended Access comparison

export interface AccessComparison {
  previous: ScanHistoryEntry;
  previousBytes: number;
  currentBytes: number;
  /** Additional storage analysed (never negative; 0 when nothing new was found). */
  additionalBytes: number;
  newlyAccessible: string[];
  trashBytes: number | null;
  previousTrashBytes: number | null;
  /** Locations still not analysed, by reason. */
  remaining: Record<string, number>;
  remainingTotal: number;
}

const sameRoots = (a: ScanCoverageSummary, b: ScanCoverageSummary) =>
  a.inventoryRoots.length === b.inventoryRoots.length &&
  a.inventoryRoots.every((r, i) => r === b.inventoryRoots[i]);

const within = (child: string, parent: string) =>
  child === parent || child.startsWith(parent.endsWith('/') ? parent : parent + '/');

/**
 * What Extended Storage Access changed: the latest scan (access on) against the most recent
 * earlier scan of the SAME scope (same mode and inventory roots) that ran with access off.
 * Null when there is no such pair: differences between unrelated scopes are never shown as
 * a permission improvement.
 */
export function accessComparison(
  history: History | null,
  scan: ScanResult | null,
): AccessComparison | null {
  if (!history || !scan) return null;
  const idx = history.scans.findIndex((s) => s.scanId === scan.scanId);
  if (idx < 0) return null;
  const cur = history.scans[idx]!;
  const c = cur.coverage;
  if (!c || !c.inventoried || c.extendedAccess !== true || cur.status !== 'completed') return null;
  for (let i = idx - 1; i >= 0; i--) {
    const prev = history.scans[i]!;
    const p = prev.coverage;
    if (!p || !p.inventoried || p.mode !== c.mode || !sameRoots(p, c)) continue;
    if (prev.status !== 'completed') continue;
    if (p.extendedAccess !== false) return null; // the last comparable scan already had access
    const stillBlocked = (x: string) => c.blocked.some((b) => within(x, b) || within(b, x));
    const remaining = { ...c.unscannedCount };
    return {
      previous: prev,
      previousBytes: p.analysedBytes,
      currentBytes: c.analysedBytes,
      additionalBytes: Math.max(0, c.analysedBytes - p.analysedBytes),
      newlyAccessible: p.blocked.filter((b) => !stillBlocked(b)),
      trashBytes: c.trashBytes,
      previousTrashBytes: p.trashBytes,
      remaining,
      remainingTotal: Object.values(remaining).reduce((a, b) => a + b, 0),
    };
  }
  return null;
}

// ------------------------------------------------------------------ Explorer hand-off

export type ExplorerScope = 'all' | 'candidates' | 'protected' | 'trash' | 'files';
export interface ExplorerTarget {
  scope: ExplorerScope;
  category?: StorageCategory | null;
  path?: string | null;
  /** Cleanup candidates: only the opportunities that make up Potential savings. */
  opportunities?: boolean;
  /** Cleanup candidates: only the recommended part of Potential savings. */
  recommendedOnly?: boolean;
  /** Cleanup candidates: one candidate category (rail filter). */
  candidateCategory?: string | null;
}
const OPEN_KEY = 'dsa-explorer-open';

/** Open the Explorer at a scope, category or folder (read once by the Explorer). */
export function openExplorer(go: (p: string) => void, target: ExplorerTarget) {
  sessionStorage.setItem(OPEN_KEY, JSON.stringify(target));
  go('explorer');
}

export function takeExplorerTarget(): ExplorerTarget | null {
  const raw = sessionStorage.getItem(OPEN_KEY);
  sessionStorage.removeItem(OPEN_KEY);
  // Older hand-offs (0.5.0): a category picked on the storage map.
  const legacy = sessionStorage.getItem('dsa-inv-category');
  sessionStorage.removeItem('dsa-inv-category');
  if (legacy) return { scope: 'all', category: legacy as StorageCategory };
  try {
    const v = raw ? (JSON.parse(raw) as ExplorerTarget) : null;
    return v && typeof v.scope === 'string' ? v : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ cleanup opportunities

type OppCandidate = ScanResult['candidates'][number];

export interface OpportunityGroup {
  category: OppCandidate['category'];
  /** Reclaimable bytes of the group's items (outermost only, so groups add up to the total). */
  bytes: number;
  /** Items whose reclaimable size could not be measured (never counted as 0). */
  unknown: number;
  items: OppCandidate[];
  recommended: { count: number; bytes: number };
  risks: { low: number; medium: number; high: number };
  methods: { trash: number; native: number; delete: number };
}

/**
 * Potential savings by category, from the same rule as the figure itself
 * (savingsSummary): eligible, non-personal items, nested ones counted once. The groups'
 * bytes add up exactly to the Potential savings shown on every page.
 */
export function opportunityGroups(
  candidates: readonly OppCandidate[],
  isRecommended: (c: OppCandidate) => boolean,
): { total: number; groups: OpportunityGroup[] } {
  const s = savingsSummary(candidates, isRecommended);
  const outer = outermostOnly(s.opportunities);
  const by = new Map<OppCandidate['category'], OpportunityGroup>();
  for (const c of outer) {
    let g = by.get(c.category);
    if (!g) {
      g = {
        category: c.category,
        bytes: 0,
        unknown: 0,
        items: [],
        recommended: { count: 0, bytes: 0 },
        risks: { low: 0, medium: 0, high: 0 },
        methods: { trash: 0, native: 0, delete: 0 },
      };
      by.set(c.category, g);
    }
    const b = c.sizes.reclaimableBytes;
    if (b == null) g.unknown++;
    else g.bytes += b;
    g.items.push(c);
    if (isRecommended(c)) {
      g.recommended.count++;
      g.recommended.bytes += b ?? 0;
    }
    if (c.risk === 'low' || c.risk === 'medium' || c.risk === 'high') g.risks[c.risk]++;
    if (
      c.cleanup.method === 'trash' ||
      c.cleanup.method === 'native' ||
      c.cleanup.method === 'delete'
    )
      g.methods[c.cleanup.method]++;
  }
  const groups = [...by.values()].sort((a, b) => b.bytes - a.bytes);
  for (const g of groups)
    g.items.sort((a, b) => (b.sizes.reclaimableBytes ?? -1) - (a.sizes.reclaimableBytes ?? -1));
  return { total: s.potential.bytes, groups };
}

/** Large personal files: eligible for the Trash only, never preselected, not in Potential savings. */
export function personalOpportunities(candidates: readonly OppCandidate[]) {
  const items = outermostOnly(candidates.filter((c) => c.eligible && c.personalData));
  return {
    count: items.length,
    bytes: items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0),
  };
}

export interface CleanupMetrics {
  potential: { bytes: number; count: number };
  recommended: { bytes: number; count: number };
  selected: { bytes: number; count: number; unknown: number };
  /** The last real cleanup: measured recovery (null when not measured) and what went to the Trash. */
  recovered: {
    measuredBytes: number | null;
    movedToTrashBytes: number;
    at: string;
  } | null;
  trashBytes: number | null;
}

/**
 * The cleanup figures, all from the same scan snapshot and rules: Potential savings ⊇
 * Recommended cleanup; Selected is what the user picked (nested items once); Recovered is
 * measured after a real cleanup and never inferred from an estimate.
 */
export function cleanupMetrics(
  scan: ScanResult,
  recommended: ReadonlySet<string>,
  selection: ReadonlySet<string>,
  history: History | null,
): CleanupMetrics {
  const s = savingsSummary(scan.candidates, (c) => recommended.has(c.id));
  const sel = selectionEstimate(scan.candidates.filter((c) => selection.has(c.id)));
  const last = [...(history?.cleanups ?? [])]
    .filter((c) => !c.dryRun && c.succeeded > 0)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  return {
    potential: { bytes: s.potential.bytes, count: outermostOnly(s.opportunities).length },
    recommended: { bytes: s.recommended.bytes, count: s.recommended.items.length },
    selected: { bytes: sel.bytes, count: selection.size, unknown: sel.unknown },
    recovered: last
      ? {
          measuredBytes: last.measuredRecoveredBytes,
          movedToTrashBytes: last.breakdown.movedToTrashBytes,
          at: last.startedAt,
        }
      : null,
    trashBytes: storageAccounting(scan).trashBytes,
  };
}

// Inventory can see dependency folders beyond the project scanner's configured roots.
// Suggest only the immediate project, never the home folder or a shared ancestor.
export function suggestedProjects(
  directories: readonly { path: string; allocatedBytes: number }[],
  roots: string[],
  home?: string,
) {
  const normalize = (p: string) => p.replaceAll('\\', '/').replace(/\/$/, '');
  const covered = roots.map((root) =>
    normalize(home && /^~(\/|$)/.test(root) ? home + root.slice(1) : root),
  );
  const projects = new Set<string>();

  for (const { path } of [...directories].sort((a, b) => b.allocatedBytes - a.allocatedBytes)) {
    const parts = normalize(path).split('/');
    const marker = parts.pop();
    if (
      !marker ||
      !PROJECT_HINTS.has(marker) ||
      parts.length < 3 ||
      parts.some(
        (p) => p.startsWith('.') || p === 'node_modules' || p === 'Library' || p.endsWith('.app'),
      )
    )
      continue;
    const parent = parts.join('/');
    if (home && (parent === normalize(home) || normalize(home).startsWith(parent + '/'))) continue;
    if (covered.some((root) => parent === root || parent.startsWith(root + '/'))) continue;
    projects.add(path.slice(0, -(marker.length + 1)));
  }
  return [...projects];
}

// No candidate estimates enter this projection. The volume may still retain
// shared APFS blocks, so only a subsequent measurement shows the actual change.
export function afterEmptying(
  disk: { freeBytes: number; totalBytes: number } | null,
  trash: { status: string; reclaimable: number | null },
) {
  if (
    !disk ||
    trash.status !== 'measured' ||
    trash.reclaimable === null ||
    ![disk.freeBytes, disk.totalBytes, trash.reclaimable].every(
      (n) => Number.isFinite(n) && n >= 0,
    ) ||
    disk.freeBytes > disk.totalBytes
  )
    return null;
  return Math.min(disk.totalBytes, disk.freeBytes + trash.reclaimable);
}
