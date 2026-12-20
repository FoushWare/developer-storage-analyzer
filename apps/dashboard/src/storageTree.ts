/**
 * Storage Explorer data model (v0.5.1): what to show at a location of the storage inventory.
 * Works on the inventory's bounded aggregates only (kept folders and the largest files),
 * never on per-file records, so a home folder with millions of files costs a few thousand
 * entries in the browser. Every list returned here is non-overlapping: a byte is shown in
 * one tile only, so tile areas add up to the parent's size.
 */
import type { StorageCategory, StorageInventory } from '@dsa/contracts';
import { isProtectedCategory } from './storageModel.ts';

type Dir = StorageInventory['directories'][number];
type File = StorageInventory['largestFiles'][number];

export type EntryKind = 'category' | 'folder' | 'file' | 'rest';
export interface Entry {
  id: string;
  kind: EntryKind;
  name: string;
  /** Folder or file path; for a "rest" entry the folder it belongs to (null at the top). */
  path: string | null;
  bytes: number;
  files: number | null;
  category: StorageCategory | null;
  modifiedAt: string | null;
  /** A folder whose size is a lower bound (something inside could not be listed). */
  incomplete: boolean;
  /** Opening it shows more entries (a category, or a folder with known contents). */
  navigable: boolean;
}

export type BrowseScope = 'all' | 'protected' | 'trash';
export interface Location {
  scope: BrowseScope;
  category: StorageCategory | null;
  path: string | null;
}

const sepOf = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
export const parentOf = (p: string): string | null => {
  const s = sepOf(p);
  const i = p.lastIndexOf(s);
  return i <= 0 ? (i === 0 && p.length > 1 ? s : null) : p.slice(0, i);
};
export const baseName = (p: string) => p.slice(p.lastIndexOf(sepOf(p)) + 1) || p;
const within = (child: string, parent: string) =>
  child === parent ||
  child.startsWith(parent.endsWith(sepOf(parent)) ? parent : parent + sepOf(parent));

export class InventoryIndex {
  readonly byPath = new Map<string, Dir>();
  readonly children = new Map<string, Dir[]>();
  /** Files by the nearest kept folder that contains them. */
  readonly filesAt = new Map<string, File[]>();
  readonly roots: Dir[];
  constructor(readonly inv: StorageInventory) {
    for (const d of inv.directories) this.byPath.set(d.path, d);
    for (const d of inv.directories) {
      const p = parentOf(d.path);
      if (!p || !this.byPath.has(p)) continue;
      const l = this.children.get(p) ?? [];
      l.push(d);
      this.children.set(p, l);
    }
    for (const f of inv.largestFiles) {
      const home = this.nearest(f.path);
      if (!home) continue;
      const l = this.filesAt.get(home) ?? [];
      l.push(f);
      this.filesAt.set(home, l);
    }
    const rootPaths = new Set(inv.roots.map((r) => r.path));
    this.roots = inv.directories.filter((d) => rootPaths.has(d.path));
  }
  /** Nearest kept folder containing a path (the path itself excluded). */
  nearest(p: string): string | null {
    for (let q = parentOf(p); q; q = parentOf(q)) if (this.byPath.has(q)) return q;
    return null;
  }
  hasContents(path: string): boolean {
    return (this.children.get(path)?.length ?? 0) > 0 || (this.filesAt.get(path)?.length ?? 0) > 0;
  }
  /** Breadcrumb trail from the inventory root down to a folder. */
  trail(path: string): string[] {
    const out: string[] = [];
    for (let p: string | null = path; p; p = parentOf(p)) {
      out.unshift(p);
      if (this.roots.some((r) => r.path === p)) break;
    }
    return out;
  }
}

const catBytes = (d: Dir, c: StorageCategory | null): number | null =>
  c === null ? d.allocatedBytes : (d.categories?.[c] ?? null);

const folderEntry = (ix: InventoryIndex, d: Dir, bytes: number): Entry => ({
  id: `d:${d.path}`,
  kind: 'folder',
  name: baseName(d.path),
  path: d.path,
  bytes,
  files: d.files,
  category: d.topCategory,
  modifiedAt: null,
  incomplete: d.incomplete,
  navigable: ix.hasContents(d.path),
});
const fileEntry = (f: File): Entry => ({
  id: `f:${f.path}`,
  kind: 'file',
  name: baseName(f.path),
  path: f.path,
  bytes: f.allocatedBytes,
  files: 1,
  category: f.category,
  modifiedAt: f.modifiedAt,
  incomplete: false,
  navigable: false,
});
const restEntry = (path: string | null, bytes: number): Entry => ({
  id: `r:${path ?? ''}`,
  kind: 'rest',
  name: '',
  path,
  bytes,
  files: null,
  category: null,
  modifiedAt: null,
  incomplete: false,
  navigable: false,
});

/** Storage categories at the top of a scope (largest first). */
export function categoryEntries(inv: StorageInventory, scope: BrowseScope): Entry[] {
  return Object.entries(inv.categories)
    .map(([k, v]) => ({ c: k as StorageCategory, v }))
    .filter(({ c, v }) => v.allocatedBytes > 0 && (scope !== 'protected' || isProtectedCategory(c)))
    .map(({ c, v }) => ({
      id: `c:${c}`,
      kind: 'category' as const,
      name: c,
      path: null,
      bytes: v.allocatedBytes,
      files: v.files,
      category: c,
      modifiedAt: null,
      incomplete: false,
      navigable: true,
    }))
    .sort((a, b) => b.bytes - a.bytes);
}

/** The inventory roots as folders (largest first). */
export function rootEntries(ix: InventoryIndex): Entry[] {
  return ix.roots
    .map((d) => folderEntry(ix, d, d.allocatedBytes))
    .sort((a, b) => b.bytes - a.bytes);
}

/**
 * Where a category's storage is: folders that hold it, opened level by level while one
 * level down still accounts for most of it (so 40 GB of videos in ~/Movies/Archive shows
 * that folder, not just the home folder). Non-overlapping, plus one "elsewhere" remainder
 * per opened folder for what the kept folders do not explain.
 */
export function categoryFolders(
  ix: InventoryIndex,
  category: StorageCategory,
  maxEntries = 24,
): Entry[] {
  const total = ix.inv.categories[category]?.allocatedBytes ?? 0;
  type Node = { d: Dir; bytes: number };
  let frontier: Node[] = ix.roots
    .map((d) => ({ d, bytes: catBytes(d, category) ?? 0 }))
    .filter((n) => n.bytes > 0);
  const rests: Entry[] = [];
  const inRoots = frontier.reduce((a, n) => a + n.bytes, 0);
  if (total - inRoots > total * 0.01) rests.push(restEntry(null, total - inRoots));
  const opened = new Set<string>();
  for (let guard = 0; guard < 200 && frontier.length + rests.length < maxEntries; guard++) {
    const candidates = frontier
      .filter((n) => !opened.has(n.d.path))
      .sort((a, b) => b.bytes - a.bytes);
    let expanded = false;
    for (const n of candidates) {
      opened.add(n.d.path);
      const kids = (ix.children.get(n.d.path) ?? [])
        .map((d) => ({ d, bytes: catBytes(d, category) ?? 0 }))
        .filter((k) => k.bytes > 0);
      const kidSum = kids.reduce((a, k) => a + k.bytes, 0);
      if (!kids.length || kidSum < n.bytes * 0.5) continue;
      frontier = frontier.filter((x) => x !== n).concat(kids);
      const rest = n.bytes - kidSum;
      if (rest > Math.max(total * 0.01, 1)) rests.push(restEntry(n.d.path, rest));
      expanded = true;
      break;
    }
    if (!expanded) break;
  }
  return [...frontier.map((n) => folderEntry(ix, n.d, n.bytes)), ...rests].sort(
    (a, b) => b.bytes - a.bytes,
  );
}

/**
 * Contents of a kept folder: its kept subfolders, the largest files directly in it (or in
 * folders too small to keep), and one "smaller items" remainder. With a category, sizes are
 * that category's bytes where known.
 */
export function folderEntries(
  ix: InventoryIndex,
  path: string,
  category: StorageCategory | null = null,
  knownTotal: number | null = null,
): Entry[] {
  const d = ix.byPath.get(path);
  const kids: Entry[] = [];
  for (const k of ix.children.get(path) ?? []) {
    const b = catBytes(k, category);
    if (b && b > 0) kids.push(folderEntry(ix, k, b));
  }
  const files = (ix.filesAt.get(path) ?? [])
    .filter((f) => !category || f.category === category)
    .map(fileEntry);
  const total = d ? catBytes(d, category) : knownTotal;
  const listed = [...kids, ...files].reduce((a, e) => a + e.bytes, 0);
  const out = [...kids, ...files];
  if (total !== null && total - listed > 0) out.push(restEntry(path, total - listed));
  return out.sort((a, b) => b.bytes - a.bytes);
}

/** Trash contents: kept folders and the largest files inside the Trash. */
export function trashEntries(ix: InventoryIndex, trashPath: string, trashBytes: number): Entry[] {
  if (ix.byPath.has(trashPath)) return folderEntries(ix, trashPath);
  // The Trash itself was too small to keep: list the largest files found inside it.
  const files = ix.inv.largestFiles.filter((f) => within(f.path, trashPath)).map(fileEntry);
  const listed = files.reduce((a, e) => a + e.bytes, 0);
  const out = [...files];
  if (trashBytes - listed > 0) out.push(restEntry(trashPath, trashBytes - listed));
  return out.sort((a, b) => b.bytes - a.bytes);
}

/** Search folders and files by name (within a scope and category), largest first. */
export function searchEntries(
  ix: InventoryIndex,
  query: string,
  scope: BrowseScope,
  category: StorageCategory | null,
  limit = 500,
): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const ok = (c: StorageCategory | null) =>
    (!category || c === category) &&
    (scope !== 'protected' || (c !== null && isProtectedCategory(c)));
  const out: Entry[] = [];
  for (const d of ix.inv.directories)
    if (baseName(d.path).toLowerCase().includes(q) && ok(d.topCategory))
      out.push(folderEntry(ix, d, d.allocatedBytes));
  for (const f of ix.inv.largestFiles)
    if (baseName(f.path).toLowerCase().includes(q) && ok(f.category)) out.push(fileEntry(f));
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, limit);
}

export type SortKey = 'size' | 'name' | 'modified';
export function sortEntries(list: Entry[], key: SortKey): Entry[] {
  const rest = list.filter((e) => e.kind === 'rest');
  const main = list.filter((e) => e.kind !== 'rest');
  main.sort((a, b) =>
    key === 'name'
      ? a.name.localeCompare(b.name)
      : key === 'modified'
        ? (b.modifiedAt ? Date.parse(b.modifiedAt) : 0) -
          (a.modifiedAt ? Date.parse(a.modifiedAt) : 0)
        : b.bytes - a.bytes,
  );
  return [...main, ...rest];
}
