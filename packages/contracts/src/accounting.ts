/**
 * Storage accounting model (Comprehensive Storage Discovery & Accuracy). One definition
 * for the CLI and the dashboard, dependency-free.
 *
 * - Volume figures (capacity, used, available) come from the filesystem (statfs).
 * - Discovered storage is what this scan measured, each byte counted once:
 *   the storage inventory (deep / full disk scans) plus cleanup items the inventory did
 *   not cover (e.g. outside the home folder, or inside a folder it could not list).
 *   Without an inventory (quick developer or media scans) it is the cleanup items only.
 * - Unresolved = used − discovered. It is NOT a category: it is storage this scan could
 *   not attribute (system volumes and snapshots, other users, folders without permission,
 *   purgeable space, APFS clones counted once by the volume but once per file here…).
 * - The discovery ratio compares allocated file sizes with the volume's used space. These
 *   are close but not identical bases on APFS, so it is always labelled approximate.
 */
import type { StorageCategory, StorageGroup } from './storage.ts';
import { CATEGORY_GROUP, CATEGORY_POSTURE } from './storage.ts';
import { outermostOnly } from './selection.ts';

interface Sizes {
  allocatedBytes: number | null;
}
interface CandidateLike {
  id: string;
  path: string | null;
  personalData: boolean;
  sizes: Sizes;
}
interface InventoryLike {
  roots: Array<{ path: string; status: string; allocatedBytes: number }>;
  totals: {
    files: number;
    allocatedBytes: number;
    logicalBytes: number;
    cloudOnly: { files: number; logicalBytes: number };
    hardLinkDuplicates: { files: number; allocatedBytes: number };
  };
  categories: Record<string, { files: number; allocatedBytes: number; logicalBytes: number }>;
  unscanned: Array<{ path: string; reason: string }>;
  unscannedCount: Record<string, number>;
  complete: boolean;
}
interface ScanLike {
  mode: string | null;
  status: string;
  partial: boolean;
  disk: { totalBytes: number; usedBytes: number; freeBytes: number } | null;
  candidates: CandidateLike[];
  totals: { reclaimableBytes: number };
  inventory?: InventoryLike | null;
  stats: { directoriesVisited: number; filesVisited: number };
  durationMs: number;
}

export type CoverageLevel = 'targeted' | 'low' | 'partial' | 'broad';

export interface StorageAccounting {
  /** The scan inventoried storage (deep scan or full disk analysis). */
  inventoried: boolean;
  capacityBytes: number | null;
  usedBytes: number | null;
  availableBytes: number | null;
  /** Discovered allocated bytes, each counted once. */
  discoveredBytes: number;
  discoveredLogicalBytes: number | null;
  discoveredFiles: number | null;
  /** Cleanup items outside the inventory's coverage that were added to the discovered total. */
  extraCandidateBytes: number;
  /** used − discovered (never below 0). Null when the volume size is unknown. */
  unresolvedBytes: number | null;
  /** discovered / used, approximate. Null when the volume size is unknown. */
  discoveryRatio: number | null;
  coverage: CoverageLevel;
  /** Allocated bytes per storage group (inventory) or developer/personal (targeted scans). */
  byGroup: Record<StorageGroup, number>;
  byCategory: Array<{ category: StorageCategory; files: number; allocatedBytes: number }>;
  /** Trash measured by the inventory; null when not measured (or not listable). */
  trashBytes: number | null;
  /** Protected and report-only storage (documents, projects, git, backups, containers…). */
  protectedBytes: number;
  reclaimableBytes: number;
  cloudOnly: { files: number; logicalBytes: number } | null;
  hardLinkDuplicates: { files: number; allocatedBytes: number } | null;
  notAnalysed: Record<string, number>;
  notAnalysedTotal: number;
  /** The scan finished its requested scope (still not every byte on the disk). */
  scopeCompleted: boolean;
}

const isWithin = (child: string, parent: string) =>
  child === parent ||
  child.startsWith(parent.endsWith('/') || parent.endsWith('\\') ? parent : parent + '/') ||
  child.startsWith(parent + '\\');

/** Thresholds for the coverage label (discovered share of used storage). */
export const COVERAGE_LOW = 0.5;
export const COVERAGE_BROAD = 0.85;

export function storageAccounting(scan: ScanLike): StorageAccounting {
  const inv = scan.inventory ?? null;
  const disk = scan.disk;
  const items = outermostOnly(scan.candidates);
  const byGroup: Record<StorageGroup, number> = {
    developer: 0,
    personal: 0,
    applications: 0,
    media: 0,
    system: 0,
    other: 0,
  };
  let discovered = 0;
  let extra = 0;
  let byCategory: StorageAccounting['byCategory'] = [];
  let trash: number | null = null;
  let protectedBytes = 0;
  if (inv) {
    const scannedRoots = inv.roots.filter((r) => r.status === 'scanned' || r.status === 'partial');
    const covered = (p: string) =>
      scannedRoots.some((r) => isWithin(p, r.path)) &&
      !inv.unscanned.some((u) => isWithin(p, u.path));
    for (const c of items) {
      const b = c.sizes.allocatedBytes ?? 0;
      if (!c.path || covered(c.path)) continue;
      extra += b;
      byGroup[c.personalData ? 'personal' : 'developer'] += b;
    }
    for (const [cat, v] of Object.entries(inv.categories)) {
      const k = cat as StorageCategory;
      byGroup[CATEGORY_GROUP[k] ?? 'other'] += v.allocatedBytes;
      const posture = CATEGORY_POSTURE[k];
      if (posture === 'protected' || posture === 'report-only') protectedBytes += v.allocatedBytes;
    }
    byCategory = Object.entries(inv.categories)
      .map(([category, v]) => ({
        category: category as StorageCategory,
        files: v.files,
        allocatedBytes: v.allocatedBytes,
      }))
      .sort((a, b) => b.allocatedBytes - a.allocatedBytes);
    discovered = inv.totals.allocatedBytes + extra;
    const trashListed = !inv.unscanned.some((u) => /[/\\]\.Trash$/.test(u.path));
    trash = trashListed ? (inv.categories.trash?.allocatedBytes ?? 0) : null;
  } else {
    for (const c of items) {
      const b = c.sizes.allocatedBytes ?? 0;
      discovered += b;
      byGroup[c.personalData ? 'personal' : 'developer'] += b;
    }
  }
  const used = disk?.usedBytes ?? null;
  const ratio = used && used > 0 ? Math.min(1, discovered / used) : null;
  const coverage: CoverageLevel = !inv
    ? 'targeted'
    : ratio === null
      ? 'partial'
      : ratio < COVERAGE_LOW
        ? 'low'
        : ratio < COVERAGE_BROAD
          ? 'partial'
          : 'broad';
  const notAnalysed = inv ? { ...inv.unscannedCount } : {};
  return {
    inventoried: Boolean(inv),
    capacityBytes: disk?.totalBytes ?? null,
    usedBytes: used,
    availableBytes: disk?.freeBytes ?? null,
    discoveredBytes: discovered,
    discoveredLogicalBytes: inv ? inv.totals.logicalBytes : null,
    discoveredFiles: inv ? inv.totals.files : null,
    extraCandidateBytes: extra,
    unresolvedBytes: used === null ? null : Math.max(0, used - discovered),
    discoveryRatio: ratio,
    coverage,
    byGroup,
    byCategory,
    trashBytes: trash,
    protectedBytes,
    reclaimableBytes: scan.totals.reclaimableBytes,
    cloudOnly: inv ? inv.totals.cloudOnly : null,
    hardLinkDuplicates: inv ? inv.totals.hardLinkDuplicates : null,
    notAnalysed,
    notAnalysedTotal: Object.values(notAnalysed).reduce((a, b) => a + b, 0),
    scopeCompleted: scan.status === 'completed',
  };
}
