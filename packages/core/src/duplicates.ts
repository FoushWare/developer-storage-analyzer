import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DuplicateReport } from '@dsa/contracts';
import { Limiter } from './concurrency.ts';
import { isWithin } from './paths.ts';

/**
 * Read-only duplicate discovery (#62). Files are grouped by size first; only files that
 * share a size are read, first a 64 KB prefix and then in full (SHA-256, streamed).
 * Symbolic links are never followed, filesystem boundaries are not crossed, hard links
 * to one file count as one copy, and private or tool folders are skipped. It reports
 * only: nothing is selected or deleted.
 */

/** Folders never entered: VCS, dependency trees, caches and credential stores. */
export const DUPLICATE_SKIP_NAMES = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.pnpm-store',
  '.venv',
  'venv',
  '__pycache__',
  'Pods',
  'DerivedData',
  '.gradle',
  '.Trash',
  '.ssh',
  '.gnupg',
  '.aws',
  '.kube',
  '.password-store',
  'Keychains',
]);

const PREFIX_BYTES = 64 * 1024;
const MAX_FILES = 500_000;
const MAX_GROUPS = 500;

export interface DuplicateOptions {
  roots: string[];
  /** Folders to skip (the platform's private folders plus user exclusions). */
  exclusions: string[];
  minBytes: number;
  signal?: AbortSignal;
  concurrency?: number;
  maxFiles?: number;
  now?: () => Date;
}

interface FileInfo {
  path: string;
  size: number;
  dev: number;
  ino: number;
  mtimeMs: number;
}

async function hashFile(
  p: string,
  limit: number | null,
  signal?: AbortSignal,
): Promise<string | null> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const st = await fh.stat();
    if (!st.isFile()) return null;
    const h = createHash('sha256');
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let pos = 0;
    while (limit === null || pos < limit) {
      if (signal?.aborted) return null;
      const want = limit === null ? buf.length : Math.min(buf.length, limit - pos);
      const { bytesRead } = await fh.read(buf, 0, want, pos);
      if (bytesRead === 0) break;
      h.update(buf.subarray(0, bytesRead));
      pos += bytesRead;
    }
    return h.digest('hex');
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

export async function findDuplicates(opts: DuplicateOptions): Promise<DuplicateReport> {
  const now = opts.now ?? (() => new Date());
  const started = now();
  const limiter = new Limiter(opts.concurrency ?? 4);
  const maxFiles = opts.maxFiles ?? MAX_FILES;
  const warnings: string[] = [];
  const stats = { filesSeen: 0, candidates: 0, bytesHashed: 0, skippedFolders: 0 };
  const bySize = new Map<number, FileInfo[]>();
  let truncated = false;
  const roots = [...new Set(opts.roots)];
  // An explicit root inside an excluded folder is searched; the exclusion still hides siblings.
  const excluded = (p: string) =>
    opts.exclusions.some(
      (e) => isWithin(p, e) && !roots.some((r) => isWithin(r, e) && isWithin(p, r)),
    );

  const walk = async (dir: string, dev: number): Promise<void> => {
    if (opts.signal?.aborted || truncated) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      stats.skippedFolders++;
      if (warnings.length < 50)
        warnings.push(`Could not read ${dir} (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
      return;
    }
    const subdirs: string[] = [];
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (DUPLICATE_SKIP_NAMES.has(e.name) || e.name.endsWith('.app') || excluded(p)) {
          stats.skippedFolders++;
          continue;
        }
        subdirs.push(p);
      } else if (e.isFile()) {
        if (++stats.filesSeen > maxFiles) {
          truncated = true;
          return;
        }
        try {
          const st = await fs.lstat(p);
          if (!st.isFile() || st.size < opts.minBytes || st.dev !== dev) continue;
          const list = bySize.get(st.size) ?? [];
          list.push({ path: p, size: st.size, dev: st.dev, ino: st.ino, mtimeMs: st.mtimeMs });
          bySize.set(st.size, list);
        } catch {
          /* vanished */
        }
      }
    }
    for (const d of subdirs) {
      try {
        const st = await fs.lstat(d);
        if (st.dev === dev) await walk(d, dev);
        else stats.skippedFolders++; // another filesystem
      } catch {
        /* vanished */
      }
    }
  };

  for (const r of roots) {
    try {
      const st = await fs.lstat(r);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        warnings.push(`${r} is not a folder (links are not followed).`);
        continue;
      }
      await walk(r, st.dev);
    } catch {
      warnings.push(`${r} was not found.`);
    }
  }

  const groups: DuplicateReport['groups'] = [];
  const sizes = [...bySize.entries()].filter(([, l]) => l.length > 1).sort((a, b) => b[0] - a[0]);
  for (const [size, list] of sizes) {
    if (opts.signal?.aborted) break;
    // Hard links: one inode is one copy.
    const byInode = new Map<string, FileInfo[]>();
    for (const f of list) {
      const k = `${f.dev}:${f.ino}`;
      byInode.set(k, [...(byInode.get(k) ?? []), f]);
    }
    if (byInode.size < 2) continue;
    const reps = [...byInode.values()].map((l) => l[0]!);
    stats.candidates += reps.length;
    const hashAll = async (files: FileInfo[], limit: number | null) => {
      const out = new Map<string, FileInfo[]>();
      await Promise.all(
        files.map((f) =>
          limiter.run(async () => {
            const h = await hashFile(f.path, limit, opts.signal);
            if (h === null) return;
            stats.bytesHashed += limit === null ? f.size : Math.min(f.size, limit);
            out.set(h, [...(out.get(h) ?? []), f]);
          }),
        ),
      );
      return [...out.entries()].filter(([, l]) => l.length > 1);
    };
    const prefixGroups =
      size > PREFIX_BYTES ? await hashAll(reps, PREFIX_BYTES) : [['', reps] as const];
    for (const [, same] of prefixGroups) {
      for (const [hash, copies] of await hashAll([...same], null)) {
        const linked = copies.flatMap((c) =>
          byInode
            .get(`${c.dev}:${c.ino}`)!
            .slice(1)
            .map((x) => x.path),
        );
        groups.push({
          sizeBytes: size,
          hash: hash.slice(0, 12),
          extraBytes: size * (copies.length - 1),
          files: copies
            .map((c) => ({ path: c.path, mtime: new Date(c.mtimeMs).toISOString() }))
            .sort((a, b) => a.path.localeCompare(b.path)),
          hardLinks: linked.sort(),
        });
      }
    }
  }
  groups.sort(
    (a, b) => b.extraBytes - a.extraBytes || a.files[0]!.path.localeCompare(b.files[0]!.path),
  );
  if (groups.length > MAX_GROUPS)
    warnings.push(`Showing the ${MAX_GROUPS} largest of ${groups.length} groups.`);
  const shown = groups.slice(0, MAX_GROUPS);
  if (truncated)
    warnings.push(
      `Stopped after ${maxFiles.toLocaleString('en')} files; choose a smaller folder for a complete result.`,
    );
  return {
    startedAt: started.toISOString(),
    durationMs: now().getTime() - started.getTime(),
    status: opts.signal?.aborted ? 'cancelled' : truncated ? 'truncated' : 'completed',
    roots,
    minBytes: opts.minBytes,
    groups: shown,
    totals: { groups: groups.length, extraBytes: groups.reduce((s, g) => s + g.extraBytes, 0) },
    stats,
    warnings,
  };
}
