import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileFingerprint } from '@dsa/contracts';
import { isWithin, PLATFORM_NAMES } from '@dsa/core';
import { checkPathPolicy, type PolicyOptions } from './policy.ts';

export interface GuardResult {
  ok: boolean;
  reason: string;
  fingerprint?: FileFingerprint;
}

/** Take a no-follow fingerprint of a path (used when building a plan). */
export async function fingerprint(p: string): Promise<FileFingerprint | null> {
  try {
    const st = await fs.lstat(p);
    if (st.isSymbolicLink()) return null;
    if (!st.isDirectory() && !st.isFile()) return null;
    return {
      dev: st.dev,
      ino: st.ino,
      mtimeMs: Math.trunc(st.mtimeMs),
      type: st.isDirectory() ? 'directory' : 'file',
    };
  } catch {
    return null;
  }
}

/**
 * Filesystem-level revalidation immediately before a destructive action:
 *  - lexical policy (roots, protected paths, names, project roots)
 *  - the target itself is not a symbolic link and still exists
 *  - no ancestor between the allowed root and the target is a symbolic link
 *  - identity (device + inode + type) and mtime match the approved fingerprint
 */
export async function verifyTarget(
  p: string,
  expected: FileFingerprint | null,
  opts: PolicyOptions,
  projectRoots: ReadonlySet<string> = new Set(),
): Promise<GuardResult> {
  if (!opts.platform.cleanupSupported)
    return {
      ok: false,
      reason: `Cleanup is not available on ${PLATFORM_NAMES[opts.platform.platform]} in this version`,
    };
  const lexical = checkPathPolicy(p, opts, projectRoots);
  if (!lexical.ok) return { ok: false, reason: lexical.reason };
  if (!expected) return { ok: false, reason: 'No approved fingerprint for this target' };

  let st;
  try {
    st = await fs.lstat(p);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ok: false,
      reason: code === 'ENOENT' ? 'Target no longer exists' : `Cannot inspect target (${code})`,
    };
  }
  if (st.isSymbolicLink()) return { ok: false, reason: 'Target was replaced by a symbolic link' };

  // Ancestor symlink check: realpath(parent) must equal realpath(root) + the lexical remainder.
  const parent = path.dirname(p);
  const roots = [opts.platform.homeDir, ...(opts.allowedRoots ?? [])].filter((r) => isWithin(p, r));
  if (roots.length === 0) return { ok: false, reason: 'Outside the approved cleanup roots' };
  const root = roots.sort((a, b) => b.length - a.length)[0]!;
  try {
    const realRoot = await fs.realpath(root);
    const realParent = await fs.realpath(parent);
    const expectedParent = path.join(realRoot, path.relative(root, parent));
    if (realParent !== expectedParent)
      return { ok: false, reason: 'A parent directory is a symbolic link' };
  } catch {
    return { ok: false, reason: 'Could not resolve parent directory' };
  }

  const type = st.isDirectory() ? 'directory' : st.isFile() ? 'file' : null;
  if (!type) return { ok: false, reason: 'Unsupported file type' };
  if (st.dev !== expected.dev || st.ino !== expected.ino || type !== expected.type) {
    return { ok: false, reason: 'Target identity changed since the plan was approved' };
  }
  if (Math.trunc(st.mtimeMs) !== expected.mtimeMs) {
    return {
      ok: false,
      reason: 'Target was modified since the plan was approved; rescan to refresh',
    };
  }
  return { ok: true, reason: 'Verified', fingerprint: expected };
}
