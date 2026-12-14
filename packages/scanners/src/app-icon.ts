import fs from 'node:fs/promises';
import path from 'node:path';
import type { CommandRunner } from '@dsa/core';
import { plistString } from './applications.ts';

/**
 * Real application icons without new dependencies or native image tools.
 *
 * macOS app bundles name their icon in Info.plist (`CFBundleIconFile`) and ship it as an
 * `.icns` file in `Contents/Resources`. Since macOS 10.7 the 128–1024 px entries of an icns
 * file are plain PNG data, so a PNG can be cut out of the file as it is: no decoding, no
 * `sips`, no image library. Apps that only ship an asset catalog (`Assets.car`) or old
 * non-PNG icons return null and the dashboard keeps its generated tile.
 *
 * Read-only and bounded: the icon file must be a regular file inside the bundle's
 * Resources folder (no links, no path parts from the plist), at most 16 MB, and the PNG
 * returned is at most 1 MB.
 */
export const ICNS_MAX_BYTES = 16 * 1024 * 1024;
export const ICON_PNG_MAX_BYTES = 1024 * 1024;

/** Preferred entries: the smallest PNG that still looks sharp at 40 px on a 2× screen. */
const PREFERRED = ['ic07', 'ic13', 'ic08', 'ic12', 'ic14', 'ic09', 'ic10', 'ic11'] as const;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Pick the best PNG entry of an icns file; null when there is none. Never throws. */
export function pngFromIcns(buf: Buffer): Buffer | null {
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'icns') return null;
  const total = Math.min(buf.readUInt32BE(4), buf.length);
  const found = new Map<string, Buffer>();
  let off = 8;
  while (off + 8 <= total) {
    const type = buf.toString('latin1', off, off + 4);
    const len = buf.readUInt32BE(off + 4);
    if (len < 8 || off + len > total) break;
    const data = buf.subarray(off + 8, off + len);
    if (
      (PREFERRED as readonly string[]).includes(type) &&
      data.length > PNG_SIGNATURE.length &&
      data.length <= ICON_PNG_MAX_BYTES &&
      data.subarray(0, 8).equals(PNG_SIGNATURE)
    )
      found.set(type, data);
    off += len;
  }
  for (const t of PREFERRED) {
    const d = found.get(t);
    if (d) return Buffer.from(d);
  }
  return null;
}

/** The icon of an app bundle as PNG bytes, or null (no icon, asset catalog only, unsafe). */
export async function appIconPng(
  bundlePath: string,
  runner: CommandRunner,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  const plist = path.join(bundlePath, 'Contents', 'Info.plist');
  const raw = await plistString(runner, plist, 'CFBundleIconFile', signal).catch(() => null);
  if (!raw) return null;
  // A plain file name only: nothing from the plist may point outside Resources.
  if (raw.includes('/') || raw.includes('\\') || raw.startsWith('.') || raw.includes('\0'))
    return null;
  const name = raw.toLowerCase().endsWith('.icns') ? raw : `${raw}.icns`;
  const resources = path.join(bundlePath, 'Contents', 'Resources');
  const file = path.join(resources, name);
  try {
    const st = await fs.lstat(file);
    if (!st.isFile() || st.size > ICNS_MAX_BYTES || st.size < 8) return null;
    if ((await fs.realpath(file)) !== path.join(await fs.realpath(resources), name)) return null;
    return pngFromIcns(await fs.readFile(file));
  } catch {
    return null;
  }
}
