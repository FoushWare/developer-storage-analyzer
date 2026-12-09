import fs from 'node:fs/promises';
import path from 'node:path';

export interface TrashResult {
  ok: boolean;
  trashedTo: string | null;
  reason: string | null;
}

/**
 * Move a file or directory into the user's Trash with a same-volume rename.
 * `rename` never follows symbolic links. Cross-volume moves are refused rather
 * than copied, so an interrupted operation can never leave a half-deleted tree.
 * Items moved to Trash still occupy disk space until the Trash is emptied by the user.
 */
export async function moveToTrash(
  target: string,
  trashDir: string,
  now = new Date(),
): Promise<TrashResult> {
  try {
    const st = await fs.lstat(trashDir);
    if (!st.isDirectory() || st.isSymbolicLink())
      return { ok: false, trashedTo: null, reason: 'Trash folder is not a regular directory' };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      await fs.mkdir(trashDir, { recursive: true, mode: 0o700 });
    } else {
      return {
        ok: false,
        trashedTo: null,
        reason: `Cannot access Trash (${code}); on macOS the terminal may need Full Disk Access`,
      };
    }
  }
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const base = path.basename(target);
  let dest = path.join(trashDir, `${base} ${stamp}`);
  for (let i = 1; i < 100; i++) {
    try {
      await fs.lstat(dest);
      dest = path.join(trashDir, `${base} ${stamp} ${i}`);
    } catch {
      break;
    }
  }
  try {
    await fs.rename(target, dest);
    return { ok: true, trashedTo: dest, reason: null };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EXDEV')
      return {
        ok: false,
        trashedTo: null,
        reason:
          'Item is on a different volume than the Trash; not moved (use permanent deletion if intended)',
      };
    if (code === 'EPERM' || code === 'EACCES')
      return {
        ok: false,
        trashedTo: null,
        reason:
          'Permission denied moving to Trash; grant Full Disk Access to your terminal or choose permanent deletion',
      };
    return { ok: false, trashedTo: null, reason: `Move to Trash failed (${code})` };
  }
}
