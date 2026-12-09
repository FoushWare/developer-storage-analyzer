import fs from 'node:fs/promises';
import path from 'node:path';
import type { Sizes } from '@dsa/contracts';
import { Limiter, throwIfAborted } from './concurrency.ts';

/**
 * Tracks inodes already counted during a scan so hard-linked files (pnpm stores,
 * Git object sharing, Time Machine local copies...) are never double counted.
 */
export class InodeLedger {
  private readonly seen = new Set<string>();
  /** Returns true if this inode is being counted for the first time. */
  claim(dev: number | bigint, ino: number | bigint): boolean {
    const key = `${dev}:${ino}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
  get size(): number {
    return this.seen.size;
  }
}

export interface MeasureOptions {
  limiter: Limiter;
  ledger: InodeLedger;
  signal?: AbortSignal;
  /** Called occasionally with the number of files processed so far. */
  onProgress?: (files: number, dirs: number) => void;
  /** Stop descending after this many entries; sizes become `partial`. */
  maxEntries?: number;
}

export interface Measurement extends Sizes {
  newestMtimeMs: number | null;
  directories: number;
  crossedDeviceSkipped: number;
  symlinks: number;
}

/**
 * Measure a file or directory tree without following symbolic links and without
 * crossing filesystem boundaries. Never reads file contents.
 */
export async function measurePath(target: string, opts: MeasureOptions): Promise<Measurement> {
  const result: Measurement = {
    logicalBytes: 0,
    allocatedBytes: 0,
    reclaimableBytes: 0,
    sharedBytes: 0,
    fileCount: 0,
    unreadableEntries: 0,
    accuracy: 'exact',
    newestMtimeMs: null,
    directories: 0,
    crossedDeviceSkipped: 0,
    symlinks: 0,
  };
  const maxEntries = opts.maxEntries ?? 5_000_000;
  let entries = 0;
  let truncated = false;

  let rootStat;
  try {
    rootStat = await opts.limiter.run(() => fs.lstat(target, { bigint: true }));
  } catch {
    return {
      ...result,
      logicalBytes: null,
      allocatedBytes: null,
      reclaimableBytes: null,
      fileCount: null,
      unreadableEntries: 1,
      accuracy: 'unknown',
    };
  }
  const rootDev = rootStat.dev;

  const account = (st: import('node:fs').BigIntStats) => {
    const mtime = Number(st.mtimeMs);
    if (result.newestMtimeMs === null || mtime > result.newestMtimeMs) result.newestMtimeMs = mtime;
    if (st.isDirectory()) {
      result.directories++;
      // Directory entries themselves occupy blocks.
      if (opts.ledger.claim(st.dev, st.ino)) {
        result.allocatedBytes! += Number(st.blocks) * 512;
        result.reclaimableBytes! += Number(st.blocks) * 512;
      }
      return;
    }
    if (st.isSymbolicLink()) {
      result.symlinks++;
      return;
    }
    result.fileCount!++;
    const allocated = Number(st.blocks) * 512;
    result.logicalBytes! += Number(st.size);
    if (st.nlink > 1n) result.sharedBytes += allocated; // hard-linked: removing this path alone may free nothing
    if (!opts.ledger.claim(st.dev, st.ino)) return; // blocks already counted elsewhere in this scan
    result.allocatedBytes! += allocated;
    if (st.nlink === 1n) result.reclaimableBytes! += allocated;
  };

  account(rootStat);
  if (!rootStat.isDirectory()) return finalize();

  const walk = async (dir: string): Promise<void> => {
    throwIfAborted(opts.signal);
    if (entries >= maxEntries) {
      truncated = true;
      return;
    }
    let names: string[];
    try {
      names = await opts.limiter.run(() => fs.readdir(dir));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') result.unreadableEntries++;
      return;
    }
    const subdirs: string[] = [];
    // stat children in modest batches to keep memory and fd usage bounded
    for (let i = 0; i < names.length; i += 64) {
      throwIfAborted(opts.signal);
      const batch = names.slice(i, i + 64);
      await Promise.all(
        batch.map(async (name) => {
          const p = path.join(dir, name);
          entries++;
          try {
            const st = await opts.limiter.run(() => fs.lstat(p, { bigint: true }));
            if (st.isDirectory()) {
              if (st.dev !== rootDev) {
                result.crossedDeviceSkipped++;
                return;
              }
              subdirs.push(p);
            }
            account(st);
          } catch (err) {
            // ENOENT: file vanished during the scan — ignore; anything else is unreadable
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') result.unreadableEntries++;
          }
        }),
      );
    }
    opts.onProgress?.(result.fileCount ?? 0, result.directories);
    for (const sub of subdirs) await walk(sub);
  };

  await walk(target);
  return finalize();

  function finalize(): Measurement {
    if (result.unreadableEntries > 0 || truncated || result.crossedDeviceSkipped > 0)
      result.accuracy = 'partial';
    return result;
  }
}

/** Parse human sizes printed by native tools (`1.2GB`, `512kB`, `3.4 GiB`). */
export function parseHumanSize(input: string): number | null {
  const m = /^\s*([\d.]+)\s*([kKmMgGtTpP]?)(i?)[bB]?\s*$/.exec(input);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  const base = m[3] ? 1024 : 1000;
  const power = { '': 0, k: 1, m: 2, g: 3, t: 4, p: 5 }[m[2]!.toLowerCase()] ?? 0;
  return Math.round(value * base ** power);
}

export function formatBytes(bytes: number | null | undefined, digits = 1): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let v = bytes;
  let i = 0;
  while (Math.abs(v) >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 ? v.toFixed(0) : v.toFixed(digits)} ${units[i]}`;
}
