import fs from 'node:fs/promises';
import type { PlatformAdapter } from './platform.ts';
import { Limiter } from './concurrency.ts';
import { InodeLedger, measurePath } from './size.ts';
import { isWithin } from './paths.ts';

// Measure only the platform's own Trash. A cross-volume, incomplete or unstable
// observation can never be used to predict free space on the home volume.
export async function trashSnapshot(platform: PlatformAdapter, exclusions: readonly string[]) {
  const { homeDir, trashDir } = platform;
  const unavailable = { size: null, reclaimable: null, status: 'unavailable' as const };
  if (!trashDir || exclusions.some((p) => isWithin(trashDir, p) || isWithin(p, trashDir)))
    return unavailable;
  try {
    const [home, root, real] = await Promise.all([
      fs.stat(homeDir),
      fs.lstat(trashDir),
      fs.realpath(trashDir),
    ]);
    if (real !== trashDir || !root.isDirectory()) return unavailable;
    if (home.dev !== root.dev) return { ...unavailable, status: 'other-volume' as const };
    const m = await measurePath(trashDir, {
      ledger: new InodeLedger(),
      limiter: new Limiter(8),
      maxEntries: 250000,
    });
    const end = await fs.lstat(trashDir);
    if (
      m.accuracy !== 'exact' ||
      root.ino !== end.ino ||
      root.dev !== end.dev ||
      root.mtimeMs !== end.mtimeMs
    )
      return { ...unavailable, status: 'partial' as const };
    // The Trash folder itself remains after emptying.
    const overhead = root.blocks * 512;
    return {
      status: 'measured' as const,
      size: Math.max(0, m.allocatedBytes! - overhead),
      reclaimable: Math.max(0, m.reclaimableBytes! - overhead),
    };
  } catch {
    return unavailable;
  }
}
