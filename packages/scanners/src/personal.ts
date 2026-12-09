import fs from 'node:fs/promises';
import path from 'node:path';
import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { listEntries, throwIfAborted } from '@dsa/core';

/**
 * Personal large files and device backups (#32).
 *
 * These are the user's own files, so they are handled differently from caches:
 * - the large-file scanner is opt-in (it reads folder listings in Downloads, Desktop,
 *   Documents and Movies, which macOS may ask permission for);
 * - every item is `personalData`: never preselected, Trash only, never permanent;
 * - device backups are report-only (manage them in Finder).
 */

export const LARGE_FILE_FOLDERS = ['Downloads', 'Desktop', 'Documents', 'Movies'] as const;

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

export const ARCHIVE_THRESHOLD = 100 * 1024 * 1024;
export const LARGE_FILE_THRESHOLD = 500 * 1024 * 1024;
const MAX_DEPTH = 4;
const MAX_RESULTS = 200;
const SKIP_DIRS = new Set(['node_modules', '.git', 'Library']);

export interface LargeFile {
  path: string;
  size: number;
  mtimeMs: number;
  archive: boolean;
}

export function describeLargeFile(f: Pick<LargeFile, 'path' | 'archive'>): string {
  const ext = path.extname(f.path).toLowerCase();
  if (ext === '.dmg' || ext === '.pkg' || ext === '.xip')
    return 'Installer image: usually safe to remove once the app is installed';
  if (ext === '.iso' || ext === '.img' || ext === '.vmdk' || ext === '.ova')
    return 'Disk or virtual machine image';
  if (ext === '.ipsw') return 'Device firmware image: can be downloaded again';
  if (ext === '.ipa' || ext === '.apk' || ext === '.aab') return 'Mobile app build';
  if (f.archive) return 'Archive: check that its contents were extracted before removing';
  return 'Large personal file';
}

export async function findLargeFiles(ctx: ScanContext, roots: string[]): Promise<LargeFile[]> {
  const found: LargeFile[] = [];
  const walk = async (dir: string, depth: number) => {
    throwIfAborted(ctx.signal);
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
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (depth >= MAX_DEPTH || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
        // Bundles (apps, Photos/Final Cut libraries) are opaque user data: not descended.
        if (/\.(app|photoslibrary|fcpbundle|imovielibrary|musiclibrary|tvlibrary)$/i.test(e.name))
          continue;
        await walk(p, depth + 1);
      } else if (e.isFile()) {
        let st;
        try {
          st = await fs.lstat(p);
        } catch {
          continue;
        }
        if (st.nlink > 1) continue; // hard-linked: removing one link frees nothing
        const archive = ARCHIVE_EXTENSIONS.has(path.extname(e.name).toLowerCase());
        if (st.size >= (archive ? ARCHIVE_THRESHOLD : LARGE_FILE_THRESHOLD))
          found.push({ path: p, size: st.size, mtimeMs: st.mtimeMs, archive });
      }
    }
  };
  for (const r of roots) await walk(r, 0);
  found.sort((a, b) => b.size - a.size);
  return found.slice(0, MAX_RESULTS);
}

async function scanLargeFiles(ctx: ScanContext): Promise<RawCandidate[]> {
  const roots: string[] = [];
  for (const f of LARGE_FILE_FOLDERS)
    if ((await ctx.exists(ctx.home(f))) === 'directory') roots.push(ctx.home(f));
  const files = await findLargeFiles(ctx, roots);
  return files.map((f) => {
    const ageDays = Math.floor((Date.now() - f.mtimeMs) / 86_400_000);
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
        `In ~/${path.relative(ctx.platform.homeDir, path.dirname(f.path))}`,
        `Last modified ${ageDays} day(s) ago`,
        f.archive ? 'Archive or installer file type' : 'Larger than 500 MB',
      ],
      safetyNotes: [
        'Your own file: review it individually. It is moved to the Trash, never deleted permanently',
      ],
      regeneration: f.archive ? 'Download again from its source if needed' : 'Not regenerable',
      personalData: true,
      modifiedAt: new Date(f.mtimeMs).toISOString(),
    } satisfies RawCandidate;
  });
}

export const largeFilesScanner: ScannerDefinition = {
  id: 'large-files',
  name: 'Large files & archives',
  category: 'large-files',
  description:
    'Opt-in: installer images, archives and files over 500 MB in Downloads, Desktop, Documents and Movies.',
  platforms: ['darwin', 'linux'],
  detection:
    'Walks those folders up to 4 levels (no hidden folders, bundles, node_modules or links) using file metadata only. Archives ≥100 MB, other files ≥500 MB; largest 200 shown.',
  permissions:
    'macOS may ask for permission to access Downloads, Desktop and Documents. Denied folders are reported, not retried.',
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
