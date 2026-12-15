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
  signal?: AbortSignal;
  concurrency?: number;
  /** Keep folders at or above this many allocated bytes (default 50 MB). */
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
}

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
  const keepBytes = opts.keepFolderBytes ?? 50_000_000;
  const maxFolders = opts.maxFolders ?? 6000;
  const maxFiles = opts.maxFiles ?? 500;
  const limiter = new Limiter(opts.concurrency ?? 32);
  const exclusions = opts.exclusions ?? [];
  const protectedFolders = opts.protectedFolders ?? [];

  const totals = acc();
  let directories = 0;
  let symlinks = 0;
  const hardLinks = { files: 0, allocatedBytes: 0 };
  const cloudOnly = { files: 0, logicalBytes: 0 };
  const seenInodes = new Set<string>();
  const categories = new Map<StorageCategory, Acc>();
  let folders: StorageInventory['directories'] = [];
  let files: StorageInventory['largestFiles'] = [];
  let fileFloor = 0;
  const unscanned: Unscanned[] = [];
  const unscannedCount: Record<string, number> = {};
  let cancelled = false;
  let inflight = 0;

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
    let entries: Dirent[];
    try {
      entries = await limiter.run(() => fs.readdir(dir, { withFileTypes: true }));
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
      const p = path.join(dir, e.name);
      let st: Stats;
      try {
        st = await fs.lstat(p);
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
    subdirs.sort();
    // Bounded parallelism: a child folder runs in parallel only while fewer than
    // MAX_PARALLEL_FOLDERS walks are in flight; otherwise it is walked in place (depth
    // first). This keeps memory proportional to the active folders, never the whole tree.
    const pending: Array<Promise<FolderTotals>> = [];
    for (const n of subdirs) {
      const child = () => walk(path.join(dir, n), n, ctx, names, dev, depth + 1);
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
    if (here.allocatedBytes >= keepBytes || depth <= 1) {
      let top: StorageCategory | null = null;
      let best = -1;
      for (const [k, v] of here.cats)
        if (v > best) {
          best = v;
          top = k;
        }
      folders.push({
        path: show(dir),
        allocatedBytes: here.allocatedBytes,
        logicalBytes: here.logicalBytes,
        files: here.files,
        topCategory: top,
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
    const deniedBefore = Object.values(unscannedCount).reduce((a, b) => a + b, 0);
    const res = await walk(r, path.basename(r), classifier.root(show(r)), new Set(), st.dev, 0);
    const deniedAfter = Object.values(unscannedCount).reduce((a, b) => a + b, 0);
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
    directories: folders,
    largestFiles: files,
    unscanned,
    unscannedCount,
    durationMs: Date.now() - t0,
    complete: !cancelled && rootsOut.every((r) => r.status === 'scanned'),
    permissionHost: opts.permissionHost ?? null,
  };
}
