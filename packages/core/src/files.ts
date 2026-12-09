import fs from 'node:fs/promises';

/**
 * Reads the start of a small text file without following symbolic links.
 * Used only for tiny metadata files (version pins, .gitignore); returns null on any error.
 */
export async function readSmallText(p: string, maxBytes = 4096): Promise<string | null> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const st = await fh.stat();
    if (!st.isFile()) return null;
    const buf = Buffer.alloc(Math.min(maxBytes, Math.max(0, st.size)));
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

/** Lists directory entries (no recursion, no link following); returns [] on error. */
export async function listEntries(
  p: string,
): Promise<Array<{ name: string; kind: 'directory' | 'file' | 'symlink' | 'other' }>> {
  try {
    const entries = await fs.readdir(p, { withFileTypes: true });
    return entries.map((e) => ({
      name: e.name,
      kind: e.isSymbolicLink()
        ? 'symlink'
        : e.isDirectory()
          ? 'directory'
          : e.isFile()
            ? 'file'
            : 'other',
    }));
  } catch {
    return [];
  }
}
