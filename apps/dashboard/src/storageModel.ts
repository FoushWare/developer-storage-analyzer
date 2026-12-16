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
 * - Estimated reclaimable: the safety policy's estimate for the cleanup candidates.
 * - Recommended cleanup: low-risk candidates the recommendation picked (an estimate).
 * - Measured recovered: free space measured after a real cleanup (History).
 *
 * Nothing here turns report-only inventory into a cleanup candidate.
 */
import {
  CATEGORY_GROUP,
  CATEGORY_POSTURE,
  storageAccounting,
  type CoverageReason,
  type History,
  type ScanCoverageSummary,
  type ScanHistoryEntry,
  type ScanResult,
  type StorageCategory,
  type StorageGroup,
} from '@dsa/contracts';
import { outermostOnly, selectionEstimate } from '@dsa/contracts/selection';
import type { IconName } from './components/Icon';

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

export const CATEGORY_ICON: Record<StorageCategory, IconName> = {
  trash: 'trash',
  applications: 'applications',
  dependencies: 'package',
  'package-caches': 'package',
  'build-outputs': 'cpu',
  git: 'projects',
  'ai-models': 'sparkle',
  containers: 'layers',
  'virtual-machines': 'monitor',
  'device-backups': 'shield',
  'developer-tools': 'sliders',
  'system-data': 'cpu',
  logs: 'doc',
  temporary: 'clock',
  'app-support': 'applications',
  videos: 'video',
  audio: 'music',
  images: 'image',
  screenshots: 'image',
  archives: 'archive',
  'disk-images': 'disk',
  installers: 'download',
  documents: 'doc',
  'production-media': 'media',
  downloads: 'download',
  'developer-projects': 'projects',
  other: 'file',
};

export const categoryColor = (c: StorageCategory): string =>
  GROUP_COLOR[CATEGORY_GROUP[c] ?? 'other'];

/** Report-only or protected storage: never offered for cleanup from the inventory. */
export const isProtectedCategory = (c: StorageCategory) =>
  CATEGORY_POSTURE[c] === 'protected' || CATEGORY_POSTURE[c] === 'report-only';

// ------------------------------------------------------------------ scan outcome

export type OutcomeKind = 'completed' | 'partial' | 'cancelled' | 'failed' | 'empty';

/** Reasons a folder was skipped on purpose (not a failure). */
const BY_DESIGN: CoverageReason[] = [
  'excluded',
  'app-data-protected',
  'needs-extended-access',
  'system-protected',
  'other-filesystem',
];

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
  const inv = scan.inventory ?? null;
  const deniedPaths = new Set(
    scan.warnings.filter((w) => w.code === 'permission-denied').map((w) => w.path ?? ''),
  );
  const unscanned = inv?.unscannedCount ?? {};
  const unreadable = deniedPaths.size + (unscanned['permission-denied'] ?? 0);
  const skipped: ScanOutcome['skipped'] = {};
  for (const r of BY_DESIGN) if (unscanned[r]) skipped[r] = unscanned[r];
  const skippedTotal = Object.values(skipped).reduce((a, b) => a + (b ?? 0), 0);
  const scannerErrors = scan.scanners.filter((s) => s.status === 'error').length;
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
  return {
    kind,
    unreadable,
    skipped,
    skippedTotal,
    scannerErrors,
    missing: unscanned.missing ?? 0,
  };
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
  const cands = items.filter((c) => c.eligible);
  const rec = scan.candidates.filter((c) => recommended.has(c.id));
  return {
    inventoried: acct.inventoried,
    analysedBytes: acct.discoveredBytes,
    analysedFiles: acct.discoveredFiles,
    recognised: { count: items.length, bytes: sum(items) },
    candidates: { count: cands.length, bytes: sum(cands) },
    reclaimableBytes: scan.totals.reclaimableBytes,
    recommended: { count: rec.length, bytes: selectionEstimate(rec).bytes },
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
