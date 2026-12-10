import fs from 'node:fs/promises';
import path from 'node:path';
import type { BrowseEntry, BrowseResult, Candidate, MeasureResult } from '@dsa/contracts';
import { InodeLedger, isWithin, Limiter, measurePath, normalizeAbsolute } from '@dsa/core';
import { browseRestriction } from '@dsa/safety';
import type { PlatformAdapter } from '@dsa/core';

/** Directory listings are capped so a folder with 100k entries stays responsive. */
export const BROWSE_MAX_ENTRIES = 5_000;

export class BrowseError extends Error {
  constructor(
    readonly code: 'invalid-path' | 'outside-roots' | 'restricted',
    message: string,
  ) {
    super(message);
    this.name = 'BrowseError';
  }
}

const TYPES: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript (JSX)',
  '.js': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.jsx': 'JavaScript (JSX)',
  '.json': 'JSON',
  '.md': 'Markdown',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.toml': 'TOML',
  '.lock': 'Lockfile',
  '.py': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.rb': 'Ruby',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.swift': 'Swift',
  '.c': 'C',
  '.h': 'C header',
  '.cpp': 'C++',
  '.sh': 'Shell script',
  '.html': 'HTML',
  '.css': 'CSS',
  '.svg': 'SVG image',
  '.png': 'PNG image',
  '.jpg': 'JPEG image',
  '.jpeg': 'JPEG image',
  '.gif': 'GIF image',
  '.pdf': 'PDF',
  '.zip': 'ZIP archive',
  '.gz': 'Gzip archive',
  '.tgz': 'Tarball',
  '.tar': 'Tar archive',
  '.dmg': 'Disk image',
  '.pkg': 'Installer package',
  '.ipa': 'iOS app archive',
  '.app': 'Application',
  '.log': 'Log',
  '.db': 'Database',
  '.sqlite': 'Database',
  '.plist': 'Property list',
  '.gguf': 'Model weights',
  '.safetensors': 'Model weights',
  '.bin': 'Binary',
  '.node': 'Native module',
  '.dylib': 'Dynamic library',
  '.so': 'Shared library',
};

function fileType(name: string, kind: BrowseEntry['kind']): string {
  if (kind === 'directory') return name.endsWith('.app') ? 'Application bundle' : 'Folder';
  if (kind === 'symlink') return 'Symbolic link';
  if (kind === 'other') return 'Special file';
  const ext = path.extname(name).toLowerCase();
  if (TYPES[ext]) return TYPES[ext]!;
  if (name.startsWith('.') && !ext) return 'Dotfile';
  return ext ? `${ext.slice(1).toUpperCase()} file` : 'File';
}

export interface BrowseDeps {
  platform: PlatformAdapter;
  /** Roots the explorer may open: home plus scan roots. */
  roots: string[];
  candidates: readonly Candidate[];
}

/** Resolve and authorise a browse path: canonical, absolute, inside an allowed root, no symlinked ancestors. */
async function authorise(
  input: string,
  deps: BrowseDeps,
): Promise<{ target: string; root: string }> {
  let target: string;
  try {
    target = normalizeAbsolute(input);
  } catch {
    throw new BrowseError('invalid-path', 'Invalid path');
  }
  // Outermost root, so breadcrumbs and Up lead from a project folder back to home.
  const root = deps.roots.filter((r) => isWithin(target, r)).sort((a, b) => a.length - b.length)[0];
  if (!root) throw new BrowseError('outside-roots', 'Outside the folders this tool may browse');
  const restriction = browseRestriction(target, deps.platform);
  if (restriction)
    throw new BrowseError(
      'restricted',
      restriction === 'protected'
        ? 'Credential stores are never opened'
        : 'Privacy-protected folder: not opened by the explorer',
    );
  // Every component from the root down must be a real directory, not a link.
  const rel = path.relative(root, target);
  let cur = root;
  for (const seg of rel ? rel.split(path.sep) : []) {
    cur = path.join(cur, seg);
    try {
      const st = await fs.lstat(cur);
      if (st.isSymbolicLink())
        throw new BrowseError('restricted', 'Symbolic links are shown but never followed');
    } catch (err) {
      if (err instanceof BrowseError) throw err;
      break; // missing: reported as not-found by the listing
    }
  }
  return { target, root };
}

export async function browseDirectory(
  input: string,
  showHidden: boolean,
  deps: BrowseDeps,
): Promise<BrowseResult> {
  const { target, root } = await authorise(input, deps);
  const crumbs: BrowseResult['breadcrumbs'] = [{ name: root, path: root }];
  const rel = path.relative(root, target);
  let cur = root;
  for (const seg of rel ? rel.split(path.sep) : []) {
    cur = path.join(cur, seg);
    crumbs.push({ name: seg, path: cur });
  }
  const base: Omit<BrowseResult, 'entries' | 'hiddenCount' | 'truncated' | 'error'> = {
    path: target,
    root,
    parent: target === root ? null : path.dirname(target),
    breadcrumbs: crumbs,
    roots: deps.roots,
  };

  let rootDev: number;
  let dirents: import('node:fs').Dirent[];
  try {
    const st = await fs.lstat(target);
    if (!st.isDirectory())
      return { ...base, entries: [], hiddenCount: 0, truncated: false, error: 'not-a-directory' };
    rootDev = st.dev;
    dirents = await fs.readdir(target, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ...base,
      entries: [],
      hiddenCount: 0,
      truncated: false,
      error: code === 'ENOENT' ? 'not-found' : 'permission-denied',
    };
  }

  const hiddenCount = dirents.filter((d) => d.name.startsWith('.')).length;
  const visible = dirents.filter((d) => showHidden || !d.name.startsWith('.'));
  const truncated = visible.length > BROWSE_MAX_ENTRIES;
  const byPath = new Map(deps.candidates.filter((c) => c.path).map((c) => [c.path!, c]));
  const limiter = new Limiter(16);

  const entries = await Promise.all(
    visible.slice(0, BROWSE_MAX_ENTRIES).map((d) =>
      limiter.run(async (): Promise<BrowseEntry> => {
        const p = path.join(target, d.name);
        const kind: BrowseEntry['kind'] = d.isSymbolicLink()
          ? 'symlink'
          : d.isDirectory()
            ? 'directory'
            : d.isFile()
              ? 'file'
              : 'other';
        let sizeBytes: number | null = null;
        let sizeSource: BrowseEntry['sizeSource'] = 'none';
        let modifiedAt: string | null = null;
        let linkTarget: string | null = null;
        let restriction: BrowseEntry['restriction'] = null;
        try {
          const st = await fs.lstat(p);
          modifiedAt = new Date(st.mtimeMs).toISOString();
          if (kind === 'file') {
            sizeBytes = st.blocks * 512;
            sizeSource = 'stat';
          }
          if (kind === 'directory' && st.dev !== rootDev) restriction = 'other-filesystem';
        } catch {
          restriction = 'permission-denied';
        }
        if (kind === 'symlink') {
          linkTarget = await fs.readlink(p).catch(() => null);
          restriction = 'symlink';
        }
        const cand = byPath.get(p);
        if (kind === 'directory' && !restriction) {
          restriction = browseRestriction(p, deps.platform);
          if (!restriction) {
            try {
              await fs.access(p, fs.constants.R_OK | fs.constants.X_OK);
            } catch {
              restriction = 'permission-denied';
            }
          }
        }
        if (cand && cand.sizes.allocatedBytes !== null && sizeSource === 'none') {
          sizeBytes = cand.sizes.allocatedBytes;
          sizeSource = 'scan';
        }
        let inside = 0;
        if (kind === 'directory')
          for (const c of deps.candidates)
            if (c.path && isWithin(c.path, p) && c.path !== p) inside++;
        return {
          name: d.name,
          path: p,
          kind,
          hidden: d.name.startsWith('.'),
          sizeBytes,
          sizeSource,
          modifiedAt,
          type: fileType(d.name, kind),
          linkTarget,
          browsable: kind === 'directory' && restriction === null,
          restriction,
          candidate: cand
            ? {
                id: cand.id,
                displayName: cand.displayName,
                risk: cand.risk,
                eligible: cand.eligible,
                category: cand.category,
                reclaimableBytes: cand.sizes.reclaimableBytes,
              }
            : null,
          candidatesInside: inside,
        };
      }),
    ),
  );
  return { ...base, entries, hiddenCount, truncated, error: null };
}

/** Measure one folder on demand (read-only, no links followed, one filesystem). */
export async function measureDirectory(
  input: string,
  deps: BrowseDeps,
  signal?: AbortSignal,
): Promise<MeasureResult> {
  const { target } = await authorise(input, deps);
  const m = await measurePath(target, {
    limiter: new Limiter(8),
    ledger: new InodeLedger(),
    signal,
    maxEntries: 500_000,
  });
  return {
    path: target,
    allocatedBytes: m.allocatedBytes,
    fileCount: m.fileCount,
    accuracy: m.accuracy,
    unreadableEntries: m.unreadableEntries,
  };
}

/** Paths the explorer may reveal in Finder: anything it may list (non-destructive). */
export async function isBrowsablePath(p: string, deps: BrowseDeps): Promise<boolean> {
  try {
    const parent = path.dirname(p);
    await authorise(parent, deps);
    return browseRestriction(p, deps.platform) === null;
  } catch {
    return false;
  }
}
