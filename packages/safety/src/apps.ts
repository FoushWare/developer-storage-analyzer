import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileFingerprint, InstalledApplication } from '@dsa/contracts';
import { isWithin, normalizeAbsolute, type PlatformAdapter } from '@dsa/core';

/**
 * Removal policy for installed applications (#67), approved by the maintainer on
 * 2026-12-11: only apps the user ticks, nothing preselected, typed confirmation, Trash only
 * (recoverable), no sudo, no force quit, no running / Apple / admin-owned apps, and
 * associated data is never removed. This is the only place that decides whether an app
 * bundle may be moved to the Trash; it runs immediately before each move.
 */
export interface AppRemovalCheck {
  ok: boolean;
  reason: string;
}

export async function verifyAppRemoval(
  p: string,
  /** A fresh assessment of this bundle, taken just now. */
  fresh: InstalledApplication | null,
  /** Identity recorded when the plan was reviewed. */
  expected: FileFingerprint | null,
  platform: PlatformAdapter,
): Promise<AppRemovalCheck> {
  let normalized: string;
  try {
    normalized = normalizeAbsolute(p);
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
  if (normalized !== p) return { ok: false, reason: 'Path is not in canonical form' };
  if (!p.endsWith('.app')) return { ok: false, reason: 'Not an application bundle' };
  if (!platform.applicationDirs().some((d) => path.dirname(p) === d))
    return { ok: false, reason: 'Not directly inside an Applications folder' };
  if (p.startsWith('/System/')) return { ok: false, reason: 'System location' };
  // In an isolated (test/acceptance) home, never touch apps outside that home.
  if (platform.isolatedHome && !isWithin(p, platform.homeDir))
    return { ok: false, reason: 'Outside the isolated home used for this run' };
  if (!platform.trashDir) return { ok: false, reason: 'No Trash available on this system' };

  if (!fresh || fresh.path !== p) return { ok: false, reason: 'App is no longer installed here' };
  if (fresh.eligibility !== 'removable')
    return {
      ok: false,
      reason: fresh.reasons.find((r) => !r.startsWith('Standalone')) ?? 'No longer eligible',
    };
  if (fresh.running !== false)
    return { ok: false, reason: 'App is running or could not be checked' };

  let st;
  try {
    st = await fs.lstat(p);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ok: false,
      reason: code === 'ENOENT' ? 'App no longer exists' : `Cannot inspect app (${code})`,
    };
  }
  if (st.isSymbolicLink() || !st.isDirectory())
    return { ok: false, reason: 'App was replaced by a link or a file' };
  if (!expected || st.dev !== expected.dev || st.ino !== expected.ino)
    return { ok: false, reason: 'App changed since you reviewed it; review again' };
  const uid = process.getuid?.();
  if (uid !== undefined && st.uid !== uid)
    return { ok: false, reason: 'Owned by another user or the system (needs a password)' };
  try {
    await fs.access(path.dirname(p), fs.constants.W_OK);
  } catch {
    return { ok: false, reason: 'The Applications folder is not writable without a password' };
  }
  return { ok: true, reason: 'Verified: standalone app you own, not running' };
}
