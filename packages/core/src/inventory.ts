import { detectProject } from './projects.ts';
import { PROJECT_HINTS } from '@dsa/contracts';
import fs from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import type { ProductionRole, StorageCategory, StorageInventory } from '@dsa/contracts';
import { Classifier, type FolderContext } from './classify.ts';
import { Limiter } from './concurrency.ts';
import { isWithin } from './paths.ts';

/**
 * Storage inventory walker (deep user storage scan and full disk analysis).
 *
 * Streams through the roots once, depth first, with bounded concurrency, and keeps only
 * aggregates: per-category totals, folders above a size threshold, the largest files and
 * the folders it could not analyse. Memory grows with the number of folders kept, not
 * with the number of files.
 *
 * Accounting rules:
 * - sizes come from lstat (allocated = st_blocks × 512; logical = st_size), never contents;
 * - symbolic links are never followed (no loops) and are not counted;
 * - a file with several hard links is counted once (device + inode);
 * - the walk never leaves the root's filesystem (other volumes are reported);
 * - overlapping roots are walked once (a root inside another root is dropped);
 * - cloud files whose contents are not on disk (size > 0, no blocks) count 0 allocated
 *   bytes and are reported separately; they are never opened, so never downloaded;
 * - folders that cannot be listed are reported with their reason and NO size.
 */

export interface InventoryOptions {
  roots: string[];
  home: string;
  trashDir?: string | null;
  applicationDirs?: string[];
  /** User exclusions: skipped and reported as excluded. */
  exclusions?: string[];
  /**
   * Folders skipped by default because listing them makes macOS ask for permission to
   * access other apps' data (reported as app-data-protected).
   */
  protectedFolders?: string[];
  /**
   * Folders macOS protects with Full Disk Access, skipped while Extended Storage Access is
   * off (reported as needs-extended-access, never tried, so no denial is provoked).
   */
  extendedAccessFolders?: string[];
  signal?: AbortSignal;
  concurrency?: number;
  /** Keep folders at or above this many allocated bytes (default 20 MB). */
  keepFolderBytes?: number;
  /** Most folders kept (largest first; default 6,000). */
  maxFolders?: number;
  /** Most files kept in the largest-files list (default 500). */
  maxFiles?: number;
  /** The app macOS checks for Full Disk Access (recorded on the result). */
  permissionHost?: string | null;
  /** Map a walked path to the path shown to the user (e.g. strip the Data volume prefix). */
  displayPath?: (p: string) => string;
  onDirectory?: (p: string) => void;
  onFiles?: (count: number) => void;
  /** Running totals while the walk is in progress (throttled by the caller). */
  onTotals?: (t: InventoryRunningTotals) => void;
  /** Collect timing diagnostics (filesystem call latency by area). Off by default. */
  profile?: InventoryProfile;
}

/** Running totals of an inventory in progress (incremental results for the live view). */
export interface InventoryRunningTotals {
  files: number;
  directories: number;
  allocatedBytes: number;
  unscanned: number;
  byCategory: Partial<Record<StorageCategory, number>>;
}

interface CallStats {
  count: number;
  totalMs: number;
  maxMs: number;
  /** Calls slower than 10 ms / 100 ms. */
  over10ms: number;
  over100ms: number;
}
/**
 * Timing diagnostics for performance investigations (local only, never uploaded). Areas are
 * the first `areaDepth` folders below each root (display paths).
 */
export interface InventoryProfile {
  areaDepth?: number;
  readdir?: CallStats;
  lstat?: CallStats;
  areas?: Record<string, { dirs: number; files: number; readdirMs: number; lstatMs: number }>;
  slowestReaddirs?: Array<{ path: string; ms: number; entries: number }>;
}
const callStats = (): CallStats => ({ count: 0, totalMs: 0, maxMs: 0, over10ms: 0, over100ms: 0 });
const record = (s: CallStats, ms: number) => {
  s.count++;
  s.totalMs += ms;
  if (ms > s.maxMs) s.maxMs = ms;
  if (ms > 10) s.over10ms++;
  if (ms > 100) s.over100ms++;
};

interface Acc {
  files: number;
  logicalBytes: number;
  allocatedBytes: number;
}
const acc = (): Acc => ({ files: 0, logicalBytes: 0, allocatedBytes: 0 });

interface FolderTotals extends Acc {
  incomplete: boolean;
  cats: Map<StorageCategory, number>;
}

type Unscanned = StorageInventory['unscanned'][number];
type Reason = Unscanned['reason'];

const MAX_UNSCANNED_LISTED = 1000;
const MAX_PARALLEL_FOLDERS = 16;
const ENTRY_CHUNK = 512;

export async function buildInventory(opts: InventoryOptions): Promise<StorageInventory> {
  const t0 = Date.now();
  const classifier = new Classifier(opts.home, {
    trashDir: opts.trashDir ?? null,
    applicationDirs: opts.applicationDirs,
  });
  const show = opts.displayPath ?? ((p: string) => p);
  const keepBytes = opts.keepFolderBytes ?? 20_000_000;
  const maxFolders = opts.maxFolders ?? 6000;
  const maxFiles = opts.maxFiles ?? 500;
  const limiter = new Limiter(opts.concurrency ?? 32);
  const exclusions = opts.exclusions ?? [];
  const protectedFolders = opts.protectedFolders ?? [];
  const extendedOnly = opts.extendedAccessFolders ?? [];

  const totals = acc();
  let directories = 0;
  let symlinks = 0;
  const hardLinks = { files: 0, allocatedBytes: 0 };
  const cloudOnly = { files: 0, logicalBytes: 0 };
  const seenInodes = new Set<string>();
  const categories = new Map<StorageCategory, Acc>();
  const checkouts: NonNullable<StorageInventory['checkouts']> = [];
  let folders: StorageInventory['directories'] = [];
  let files: StorageInventory['largestFiles'] = [];
  let fileFloor = 0;
  const unscanned: Unscanned[] = [];
  const unscannedCount: Record<string, number> = {};
  let cancelled = false;
  let inflight = 0;
  const prof = opts.profile;
  if (prof) {
    prof.readdir = callStats();
    prof.lstat = callStats();
    prof.areas = {};
    prof.slowestReaddirs = [];
  }
  const areaDepth = prof?.areaDepth ?? 3;
  const areaOf = (dir: string, root: string) => {
    const rel = path.relative(root, dir);
    const parts = rel ? rel.split(path.sep).slice(0, areaDepth) : [];
    const key = show(parts.length ? path.join(root, ...parts) : root);
    return (prof!.areas![key] ??= { dirs: 0, files: 0, readdirMs: 0, lstatMs: 0 });
  };
  const runningCats = (): InventoryRunningTotals['byCategory'] =>
    Object.fromEntries([...categories].map(([k, v]) => [k, v.allocatedBytes]));
  const unscannedTotal = () => Object.values(unscannedCount).reduce((a, b) => a + b, 0);
  let lastTotals = 0;
  const emitTotals = () =>
    opts.onTotals?.({
      files: totals.files,
      directories,
      allocatedBytes: totals.allocatedBytes,
      unscanned: unscannedTotal(),
      byCategory: runningCats(),
    });

  const skip = (p: string, reason: Reason) => {
    unscannedCount[reason] = (unscannedCount[reason] ?? 0) + 1;
    if (unscanned.length < MAX_UNSCANNED_LISTED) unscanned.push({ path: show(p), reason });
  };
  const trimFolders = () => {
    folders.sort((a, b) => b.allocatedBytes - a.allocatedBytes);
    folders = folders.slice(0, maxFolders);
  };
  const trimFiles = () => {
    files.sort((a, b) => b.allocatedBytes - a.allocatedBytes);
    files = files.slice(0, maxFiles);
    fileFloor = files.length >= maxFiles ? files[files.length - 1]!.allocatedBytes : 0;
  };

  // Drop roots inside another root (overlapping roots are walked once).
  const roots = [...new Set(opts.roots)].filter(
    (r, _, all) => !all.some((o) => o !== r && isWithin(r, o)),
  );

  async function walk(
    dir: string,
    name: string,
    parent: FolderContext,
    parentEntries: ReadonlySet<string>,
    dev: number,
    depth: number,
    root: string,
  ): Promise<FolderTotals> {
    const here: FolderTotals = { ...acc(), incomplete: false, cats: new Map() };
    if (opts.signal?.aborted) {
      cancelled = true;
      here.incomplete = true;
      return here;
    }
    if (exclusions.some((e) => isWithin(dir, e))) {
      skip(dir, 'excluded');
      here.incomplete = true;
      return here;
    }
    if (protectedFolders.includes(dir)) {
      skip(dir, 'app-data-protected');
      here.incomplete = true;
      return here;
    }
    if (extendedOnly.includes(dir)) {
      skip(dir, 'needs-extended-access');
      here.incomplete = true;
      return here;
    }
    let entries: Dirent[];
    const area = prof ? areaOf(dir, root) : null;
    try {
      let ms = 0;
      entries = await limiter.run(async () => {
        const t = prof ? performance.now() : 0;
        const list = await fs.readdir(dir, { withFileTypes: true });
        if (prof) ms = performance.now() - t;
        return list;
      });
      if (prof && area) {
        record(prof.readdir!, ms);
        area.dirs++;
        area.readdirMs += ms;
        const slow = prof.slowestReaddirs!;
        if (slow.length < 40 || ms > slow[slow.length - 1]!.ms) {
          slow.push({ path: show(dir), ms: Math.round(ms), entries: entries.length });
          slow.sort((a, b) => b.ms - a.ms);
          slow.length = Math.min(slow.length, 40);
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      skip(dir, code === 'ENOENT' ? 'missing' : 'permission-denied');
      here.incomplete = true;
      return here;
    }
    directories++;
    opts.onDirectory?.(dir);
    if (opts.signal?.aborted) {
      cancelled = true;
      here.incomplete = true;
      return here;
    }
    const names = new Set(entries.map((e) => e.name));
    const ctx =
      depth === 0 ? parent : classifier.child(parent, show(dir), name, parentEntries, names);
    const subdirs: string[] = [];
    let fileCount = 0;
    const visit = async (e: Dirent) => {
      // The folder listing already says it is a link: no lstat needed (never followed).
      if (e.isSymbolicLink()) {
        symlinks++;
        return;
      }
      const p = path.join(dir, e.name);
      let st: Stats;
      try {
        const t = prof ? performance.now() : 0;
        st = await fs.lstat(p);
        if (prof && area) {
          const ms = performance.now() - t;
          record(prof.lstat!, ms);
          area.lstatMs += ms;
        }
      } catch {
        return; // vanished while listing
      }
      if (st.isSymbolicLink()) {
        symlinks++;
        return;
      }
      if (st.isDirectory()) {
        if (st.dev !== dev) {
          skip(p, 'other-filesystem');
          here.incomplete = true;
        } else subdirs.push(e.name);
        return;
      }
      if (!st.isFile()) return;
      fileCount++;
      if (area) area.files++;
      const alloc = st.blocks >= 0 ? st.blocks * 512 : st.size;
      if (st.nlink > 1) {
        const key = `${st.dev}:${st.ino}`;
        if (seenInodes.has(key)) {
          hardLinks.files++;
          hardLinks.allocatedBytes += alloc;
          return;
        }
        seenInodes.add(key);
      }
      if (alloc === 0 && st.size > 0) {
        cloudOnly.files++;
        cloudOnly.logicalBytes += st.size;
      }
      const cat = classifier.file(ctx, e.name);
      here.files++;
      here.logicalBytes += st.size;
      here.allocatedBytes += alloc;
      here.cats.set(cat, (here.cats.get(cat) ?? 0) + alloc);
      const c = categories.get(cat) ?? (categories.set(cat, acc()), categories.get(cat)!);
      c.files++;
      c.logicalBytes += st.size;
      c.allocatedBytes += alloc;
      if (alloc > fileFloor) {
        const role: ProductionRole | null =
          cat === 'production-media' ? (ctx.role ?? 'unknown') : null;
        files.push({
          path: show(p),
          allocatedBytes: alloc,
          logicalBytes: st.size,
          modifiedAt: Number.isFinite(st.mtimeMs) ? new Date(st.mtimeMs).toISOString() : null,
          category: cat,
          productionRole: role,
        });
        if (files.length > maxFiles * 2) trimFiles();
      }
    };
    // Entries in bounded chunks: a folder with 100,000 entries never creates 100,000
    // pending calls at once (memory stays flat on 8 GB machines).
    for (let i = 0; i < entries.length; i += ENTRY_CHUNK)
      await Promise.all(entries.slice(i, i + ENTRY_CHUNK).map((e) => limiter.run(() => visit(e))));
    totals.files += here.files;
    totals.logicalBytes += here.logicalBytes;
    totals.allocatedBytes += here.allocatedBytes;
    opts.onFiles?.(fileCount);
    const now = Date.now();
    if (opts.onTotals && now - lastTotals >= 250) {
      lastTotals = now;
      emitTotals();
    }
    subdirs.sort();
    // Bounded parallelism: a child folder runs in parallel only while fewer than
    // MAX_PARALLEL_FOLDERS walks are in flight; otherwise it is walked in place (depth
    // first). This keeps memory proportional to the active folders, never the whole tree.
    const pending: Array<Promise<FolderTotals>> = [];
    for (const n of subdirs) {
      const child = () => walk(path.join(dir, n), n, ctx, names, dev, depth + 1, root);
      if (inflight < MAX_PARALLEL_FOLDERS) {
        inflight++;
        pending.push(child().finally(() => inflight--));
      } else pending.push(Promise.resolve(await child()));
    }
    const children = await Promise.all(pending);
    for (const ch of children) {
      here.files += ch.files;
      here.logicalBytes += ch.logicalBytes;
      here.allocatedBytes += ch.allocatedBytes;
      here.incomplete ||= ch.incomplete;
      for (const [k, v] of ch.cats) here.cats.set(k, (here.cats.get(k) ?? 0) + v);
    }
    // Reuse disjoint inventory counters even outside configured artifact scan roots.
    if (
      !/(^|[/\\])(node_modules|Library|vendor|Pods|venv|dist|build|target|\.[^/\\]+)([/\\]|$)/i.test(
        dir,
      ) &&
      (names.has('.git') || detectProject(dir, names))
    ) {
      const st = await fs.lstat(dir).catch(() => null);
      if (st?.isDirectory())
        checkouts.push({
          root: show(dir),
          size: here.incomplete ? null : here.allocatedBytes,
          git: here.cats.get('git') ?? 0,
          dependencies: here.cats.get('dependencies') ?? 0,
          build: here.cats.get('build-outputs') ?? 0,
          modified: st.mtimeMs,
          hasGit: names.has('.git'),
          dev: st.dev,
          ino: st.ino,
        });
    }
    // Retain project hints under the same global cap, even for small dependencies.
    if (
      here.allocatedBytes >= keepBytes ||
      depth <= 1 ||
      (here.allocatedBytes > 0 && PROJECT_HINTS.has(name))
    ) {
      let top: StorageCategory | null = null;
      let best = -1;
      for (const [k, v] of here.cats)
        if (v > best) {
          best = v;
          top = k;
        }
      const split: Record<string, number> = {};
      for (const [k, v] of [...here.cats].sort((a, b) => b[1] - a[1]).slice(0, 4))
        if (v > 0) split[k] = v;
      folders.push({
        path: show(dir),
        allocatedBytes: here.allocatedBytes,
        logicalBytes: here.logicalBytes,
        files: here.files,
        topCategory: top,
        categories: split,
        incomplete: here.incomplete,
      });
      if (folders.length > maxFolders * 2) trimFolders();
    }
    // Only the parent needs the per-category split: drop small maps early.
    return here;
  }

  const rootsOut: StorageInventory['roots'] = [];
  for (const r of roots) {
    if (opts.signal?.aborted) {
      cancelled = true;
      rootsOut.push({ path: show(r), status: 'cancelled', allocatedBytes: 0 });
      continue;
    }
    let st: Stats;
    try {
      st = await fs.lstat(r);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      const reason: Reason = code === 'ENOENT' ? 'missing' : 'permission-denied';
      skip(r, reason);
      rootsOut.push({
        path: show(r),
        status: reason === 'missing' ? 'missing' : 'denied',
        allocatedBytes: 0,
      });
      continue;
    }
    if (!st.isDirectory()) {
      skip(r, 'missing');
      rootsOut.push({ path: show(r), status: 'missing', allocatedBytes: 0 });
      continue;
    }
    const before = totals.allocatedBytes;
    const dirsBefore = directories;
    const deniedBefore = unscannedTotal();
    const res = await walk(r, path.basename(r), classifier.root(show(r)), new Set(), st.dev, 0, r);
    const deniedAfter = unscannedTotal();
    rootsOut.push({
      path: show(r),
      status: opts.signal?.aborted
        ? 'cancelled'
        : directories === dirsBefore
          ? 'denied'
          : res.incomplete || deniedAfter > deniedBefore
            ? 'partial'
            : 'scanned',
      allocatedBytes: totals.allocatedBytes - before,
    });
  }
  trimFolders();
  trimFiles();
  emitTotals();

  return {
    roots: rootsOut,
    totals: {
      ...totals,
      directories,
      hardLinkDuplicates: hardLinks,
      cloudOnly,
      symlinksNotFollowed: symlinks,
    },
    categories: Object.fromEntries(
      [...categories].sort((a, b) => b[1].allocatedBytes - a[1].allocatedBytes),
    ),
    checkouts: checkouts.sort((a, b) => a.root.localeCompare(b.root)),
    directories: folders,
    largestFiles: files,
    unscanned,
    unscannedCount,
    durationMs: Date.now() - t0,
    complete: !cancelled && rootsOut.every((r) => r.status === 'scanned'),
    permissionHost: opts.permissionHost ?? null,
    trashPath: opts.trashDir ?? null,
  };
}
