import fs from 'node:fs/promises';
import path from 'node:path';
import { extensionOf, mediaKindOf, type MediaKind } from '@dsa/contracts';
import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { Limiter, listEntries, throwIfAborted } from '@dsa/core';

/**
 * Media & large files (#32, #104): the user's own files in the media locations the user
 * authorised (Downloads, Desktop, Documents, Movies, Pictures, Music, chosen folders or
 * external drives).
 *
 * These are the user's own files, so they are handled differently from caches:
 * - the scanner is opt-in: it runs only in a Media & Personal or Full Storage scan, or
 *   when it is turned on in Settings, and only lists the authorised locations;
 * - it reads folder listings and file metadata only, never file contents;
 * - every item is `personalData`: never preselected, never bulk-selected, Trash only;
 * - device backups are report-only (manage them in Finder).
 */

/**
 * Media locations used when the user has not chosen any: the standard user folders for
 * downloads, documents, videos, photos and audio. App libraries inside them (Photos, Music,
 * iMovie…) are packages and are never entered.
 */
export const LARGE_FILE_FOLDERS = [
  'Downloads',
  'Desktop',
  'Documents',
  'Movies',
  'Pictures',
  'Music',
] as const;
/** Standard folders the dashboard offers as media locations. */
export const MEDIA_FOLDER_SUGGESTIONS = [
  'Downloads',
  'Desktop',
  'Documents',
  'Movies',
  'Pictures',
  'Music',
] as const;

/** Installer images and archives: often kept by accident after installing or extracting. */
export const ARCHIVE_EXTENSIONS = new Set([
  '.dmg',
  '.iso',
  '.pkg',
  '.xip',
  '.ipsw',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.7z',
  '.rar',
  '.ipa',
  '.apk',
  '.aab',
  '.img',
  '.vmdk',
  '.ova',
]);

/** 0.3.0 thresholds, still used when no media settings are given (CLI `--scanner`). */
export const ARCHIVE_THRESHOLD = 100 * 1024 * 1024;
export const LARGE_FILE_THRESHOLD = 500 * 1024 * 1024;
/** Archives and installers are listed from 10 MB, unknown file types from 100 MB. */
export const MEDIA_ARCHIVE_MIN = 10_000_000;
export const MEDIA_OTHER_MIN = 100_000_000;
/** Most files one scan lists (largest first). Bounded to keep the result and the UI light. */
export const MAX_MEDIA_RESULTS = 10_000;
const LEGACY_MAX_DEPTH = 4;
const MEDIA_MAX_DEPTH = 10;
const SKIP_DIRS = new Set(['node_modules', '.git', 'Library']);
/**
 * Bundles are opaque user data or apps: never descended (Photos, Music, TV, iMovie,
 * Final Cut, Lightroom, Logic and GarageBand libraries, apps and frameworks).
 */
const BUNDLE =
  /\.(app|bundle|framework|photoslibrary|migratedphotolibrary|photolibrary|aplibrary|fcpbundle|imovielibrary|imovieproject|musiclibrary|tvlibrary|lrlibrary|lrdata|logicx|band|rcproject|dvdmedia|xcodeproj|xcworkspace|sparsebundle|vmwarevm|pvm|utm)$/i;

export interface LargeFile {
  path: string;
  size: number;
  /** Allocated bytes (st_blocks × 512; the logical size where blocks are not reported). */
  allocated: number;
  mtimeMs: number;
  archive: boolean;
  kind: MediaKind;
}

const KIND_REASON: Record<MediaKind, string> = {
  video: 'Video',
  'screen-recording': 'Screen recording',
  image: 'Photo or image',
  screenshot: 'Screenshot',
  audio: 'Audio file or recording',
  document: 'Document',
  archive: 'Archive: check that its contents were extracted before removing',
  installer: 'Installer image: usually safe to remove once the app is installed',
  other: 'Large personal file',
};

export function describeLargeFile(
  f: Pick<LargeFile, 'path' | 'archive'> & { kind?: MediaKind },
): string {
  const ext = path.extname(f.path).toLowerCase();
  if (ext === '.dmg' || ext === '.pkg' || ext === '.xip')
    return 'Installer image: usually safe to remove once the app is installed';
  if (ext === '.iso' || ext === '.img' || ext === '.vmdk' || ext === '.ova')
    return 'Disk or virtual machine image';
  if (ext === '.ipsw') return 'Device firmware image: can be downloaded again';
  if (ext === '.ipa' || ext === '.apk' || ext === '.aab') return 'Mobile app build';
  if (f.archive) return 'Archive: check that its contents were extracted before removing';
  return f.kind ? KIND_REASON[f.kind] : 'Large personal file';
}

/** Smallest size listed for a file of this kind. */
export function thresholdFor(kind: MediaKind, archive: boolean, minBytes: number | null): number {
  if (minBytes === null) return archive ? ARCHIVE_THRESHOLD : LARGE_FILE_THRESHOLD;
  if (kind === 'archive' || kind === 'installer' || archive)
    return Math.max(minBytes, MEDIA_ARCHIVE_MIN);
  if (kind === 'other') return Math.max(minBytes, MEDIA_OTHER_MIN);
  return minBytes;
}

export interface FindOptions {
  /** Smallest media file listed; null keeps the 0.3.0 thresholds (100 MB / 500 MB). */
  minBytes?: number | null;
  maxResults?: number;
  maxDepth?: number;
}

/**
 * Walk the given folders (no links, hidden folders, bundles, node_modules or excluded
 * folders) and return the files at or above the threshold for their kind, largest first.
 * Hard-linked files are skipped (removing one link frees nothing) and counted; a file
 * reachable from two overlapping roots is listed once (device + inode).
 */
export async function findLargeFiles(
  ctx: ScanContext,
  roots: readonly string[],
  opts: FindOptions = {},
): Promise<LargeFile[] & { hardLinked?: number; truncated?: boolean }> {
  const minBytes = opts.minBytes ?? null;
  const cap = opts.maxResults ?? (minBytes === null ? 200 : MAX_MEDIA_RESULTS);
  const maxDepth = opts.maxDepth ?? (minBytes === null ? LEGACY_MAX_DEPTH : MEDIA_MAX_DEPTH);
  let found: LargeFile[] = [];
  const seen = new Set<string>();
  const stats = new Limiter(16);
  let hardLinked = 0;
  let truncated = false;
  const trim = () => {
    found.sort((a, b) => b.size - a.size);
    if (found.length > cap) {
      truncated = true;
      found = found.slice(0, cap);
    }
  };
  const walk = async (dir: string, depth: number) => {
    throwIfAborted(ctx.signal);
    if (ctx.isExcluded?.(dir)) return;
    ctx.onDirectory?.(dir);
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM')
        ctx.warn({
          code: 'permission-denied',
          message: 'Folder could not be listed (macOS may require permission for this folder)',
          path: dir,
        });
      return;
    }
    const subdirs: string[] = [];
    const files: string[] = [];
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (depth >= maxDepth || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
        if (BUNDLE.test(e.name)) continue;
        subdirs.push(p);
      } else if (e.isFile()) files.push(p);
    }
    ctx.onFiles?.(files.length);
    await Promise.all(
      files.map((p) =>
        stats.run(async () => {
          let st;
          try {
            st = await fs.lstat(p, { bigint: false });
          } catch {
            return; // vanished or unreadable: not listed
          }
          if (!st.isFile()) return;
          const name = path.basename(p);
          const kind = mediaKindOf(name);
          const archive = ARCHIVE_EXTENSIONS.has(path.extname(name).toLowerCase());
          if (st.size < thresholdFor(kind, archive, minBytes)) return;
          if (st.nlink > 1) {
            hardLinked++;
            return;
          }
          const key = `${st.dev}:${st.ino}`;
          if (seen.has(key)) return;
          seen.add(key);
          found.push({
            path: p,
            size: st.size,
            allocated: typeof st.blocks === 'number' && st.blocks >= 0 ? st.blocks * 512 : st.size,
            mtimeMs: st.mtimeMs,
            archive,
            kind,
          });
        }),
      ),
    );
    if (found.length > cap * 2) trim();
    for (const d of subdirs) await walk(d, depth + 1);
  };
  for (const r of roots) await walk(r, 0);
  trim();
  return Object.assign(found, { hardLinked, truncated });
}

function where(ctx: ScanContext, p: string): string {
  const rel = path.relative(ctx.platform.homeDir, path.dirname(p));
  return rel.startsWith('..') || path.isAbsolute(rel)
    ? path.dirname(p)
    : `~/${rel}`.replace(/\/$/, '');
}

async function scanLargeFiles(ctx: ScanContext): Promise<RawCandidate[]> {
  const roots: string[] = [];
  if (ctx.media) roots.push(...ctx.media.roots);
  else
    for (const f of LARGE_FILE_FOLDERS)
      if ((await ctx.exists(ctx.home(f))) === 'directory') roots.push(ctx.home(f));
  const files = await findLargeFiles(ctx, roots, { minBytes: ctx.media?.minBytes ?? null });
  if (files.hardLinked)
    ctx.warn({
      code: 'other',
      message: `${files.hardLinked} hard-linked file(s) not listed: removing one link frees no space`,
      path: null,
    });
  if (files.truncated)
    ctx.warn({
      code: 'other',
      message: `Only the largest ${files.length} files are listed; raise the minimum size to see the rest`,
      path: null,
    });
  return files.map((f) => {
    const ageDays = Math.floor((Date.now() - f.mtimeMs) / 86_400_000);
    const extension = extensionOf(f.path);
    return {
      scannerId: '',
      category: 'large-files',
      kind: 'file',
      path: f.path,
      resourceId: null,
      displayName: path.basename(f.path),
      proposedRisk: 'high',
      method: 'trash',
      reason: describeLargeFile(f),
      evidence: [
        `In ${where(ctx, f.path)}`,
        // Modified, not "last used": macOS does not record when a file was last opened here.
        `Last modified ${ageDays} day(s) ago`,
        f.archive
          ? 'Archive or installer file type'
          : `${KIND_REASON[f.kind].split(':')[0]} (${extension || 'no extension'})`,
      ],
      safetyNotes: [
        'Your own file: review it individually. It is moved to the Trash, never deleted permanently',
      ],
      regeneration:
        f.archive || f.kind === 'installer'
          ? 'Download again from its source if needed'
          : 'Not regenerable',
      personalData: true,
      modifiedAt: new Date(f.mtimeMs).toISOString(),
      // Sizes come from the listing's lstat: no second walk, contents never read.
      measure: false,
      sizes: {
        logicalBytes: f.size,
        allocatedBytes: f.allocated,
        reclaimableBytes: f.allocated,
        sharedBytes: 0,
        fileCount: 1,
        unreadableEntries: 0,
        accuracy: 'exact',
      },
      media: { kind: f.kind, extension },
    } satisfies RawCandidate;
  });
}

export const largeFilesScanner: ScannerDefinition = {
  id: 'large-files',
  name: 'Media & large files',
  category: 'large-files',
  description:
    'Opt-in: videos, photos, screenshots, recordings, audio, documents, archives, installers and other large files in the media locations you authorise.',
  platforms: ['darwin', 'linux'],
  detection:
    'Lists the authorised media locations (default Downloads, Desktop, Documents and Movies) using file names and metadata only: no hidden folders, bundles or libraries, node_modules or links. Media and documents from the minimum size (default 1 MB), archives and installers from 10 MB, other files from 100 MB; largest 10,000 kept.',
  permissions:
    'macOS may ask for permission to access Downloads, Desktop, Documents, Pictures or Music. Denied folders are reported, not retried.',
  riskPolicy:
    'Personal data: always high risk, never preselected or bulk-selected, Trash only (permanent deletion is refused).',
  cleanupStrategy: 'Move to Trash only.',
  regeneration: 'Installers and archives can usually be downloaded again; other files cannot.',
  cancellation: 'Abort checked for every folder.',
  errorHandling: 'Permission-denied folders become warnings.',
  optIn: true,
  scan: scanLargeFiles,
};

async function scanBackups(ctx: ScanContext): Promise<RawCandidate[]> {
  if (ctx.platform.platform !== 'darwin') return [];
  const out: RawCandidate[] = [];
  const backupDir = ctx.home('Library/Application Support/MobileSync/Backup');
  try {
    const entries = await fs.readdir(backupDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue;
      out.push({
        scannerId: '',
        category: 'backups',
        kind: 'directory',
        path: path.join(backupDir, e.name),
        resourceId: null,
        // The folder name is a device identifier; device names (in Info.plist) are not read.
        displayName: `Device backup …${e.name.slice(-6)}`,
        proposedRisk: 'protected',
        method: 'none',
        reason:
          'Local iPhone/iPad backup. Manage backups in Finder (select the device → Manage Backups)',
        evidence: ['Folder in ~/Library/Application Support/MobileSync/Backup'],
        safetyNotes: [
          'Backups may be the only copy of messages, photos and health data',
          'Never selected or removed by this tool',
        ],
        regeneration: 'Not regenerable: make a new backup from the device',
        personalData: true,
      });
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EACCES' || code === 'EPERM')
      ctx.warn({
        code: 'permission-denied',
        message:
          'Device backups could not be listed. Grant Full Disk Access to your terminal to include them (optional)',
        path: backupDir,
      });
  }

  // Firmware downloaded by Finder/iTunes for device restores: can be downloaded again.
  for (const dir of [
    'Library/iTunes/iPhone Software Updates',
    'Library/iTunes/iPad Software Updates',
  ]) {
    for (const e of await listEntries(ctx.home(dir))) {
      if (e.kind !== 'file' || !e.name.toLowerCase().endsWith('.ipsw')) continue;
      out.push({
        scannerId: '',
        category: 'backups',
        kind: 'file',
        path: ctx.home(dir, e.name),
        resourceId: null,
        displayName: e.name,
        proposedRisk: 'medium',
        method: 'trash',
        reason: 'Downloaded device firmware used for restores',
        evidence: [`File in ~/${dir}`],
        regeneration: 'Downloaded again by Finder when a restore or update needs it',
        personalData: true,
      });
    }
  }
  return out;
}

export const backupsScanner: ScannerDefinition = {
  id: 'device-backups',
  name: 'Device backups',
  category: 'backups',
  description: 'Opt-in: local iPhone/iPad backups (report-only) and downloaded device firmware.',
  platforms: ['darwin'],
  detection:
    'Lists ~/Library/Application Support/MobileSync/Backup and the iTunes software-update folders. Backup contents and device names are never read.',
  permissions:
    'Listing backups needs Full Disk Access; without it a warning explains how to include them.',
  riskPolicy:
    'Backups are protected and report-only (never selectable). Firmware files are medium risk, personal data, Trash only.',
  cleanupStrategy: 'Backups: manage in Finder. Firmware: move to Trash.',
  regeneration: 'Backups cannot be regenerated; firmware is downloaded again on demand.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Permission denied becomes a single explanatory warning.',
  optIn: true,
  scan: scanBackups,
};
