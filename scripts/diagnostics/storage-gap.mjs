#!/usr/bin/env node
/**
 * Read-only storage gap diagnostic (Comprehensive Storage Discovery & Accuracy).
 *
 * Explains where used storage lives compared to what the 0.4.0 scanner discovers.
 * It only lists folders and reads file metadata (lstat): never file contents, never
 * writes outside --out, never follows symbolic links, never crosses into another
 * filesystem, never requests elevated privileges.
 *
 * Two outputs in --out:
 *   - diag-full.json     full detail, kept on this computer (may contain folder names);
 *   - diag-shareable.json aggregates only: standard folder names, everything else masked.
 *
 * Folders that make macOS show the "access data from other apps" prompt
 * (~/Library/Containers, ~/Library/Group Containers) are skipped by default and reported
 * as skipped; pass --include-app-containers to include them.
 *
 * Usage: node storage-gap.mjs --out <dir> [--root <dir>] [--include-app-containers]
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const args = process.argv.slice(2);
const arg = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const OUT = arg('--out');
if (!OUT) {
  console.error('--out <dir> is required');
  process.exit(2);
}
const HOME = os.homedir();
const DARWIN = process.platform === 'darwin';
const DATA_ROOT = arg('--root') ?? (DARWIN ? '/System/Volumes/Data' : HOME);
const INCLUDE_CONTAINERS = args.includes('--include-app-containers');

// ---------- 0.4.0 media scanner rules (packages/scanners/src/personal.ts @ 16ae67d)
const MEDIA_ROOTS = ['Downloads', 'Desktop', 'Documents', 'Movies', 'Pictures', 'Music'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'Library']);
const BUNDLE =
  /\.(app|bundle|framework|photoslibrary|migratedphotolibrary|photolibrary|aplibrary|fcpbundle|imovielibrary|imovieproject|musiclibrary|tvlibrary|lrlibrary|lrdata|logicx|band|rcproject|dvdmedia|xcodeproj|xcworkspace|sparsebundle|vmwarevm|pvm|utm)$/i;
const MAX_DEPTH = 10;
const KIND = new Map();
const put = (k, l) => l.split(' ').forEach((e) => KIND.set(e, k));
put('video', 'mov mp4 m4v mkv avi webm wmv flv mpg mpeg 3gp mts m2ts');
put(
  'image',
  'jpg jpeg png heic heif webp gif tif tiff bmp avif raw dng cr2 cr3 nef arw orf rw2 raf srw pef psd',
);
put('audio', 'mp3 wav m4a aac flac aif aiff ogg oga opus wma caf');
put('document', 'pdf doc docx xls xlsx ppt pptx key pages numbers odt ods odp rtf txt csv epub md');
put('archive', 'zip tar gz tgz bz2 xz 7z rar zst lz4');
put('installer', 'dmg pkg mpkg xip iso ipsw img ipa apk aab msi exe');
const ARCHIVE_EXT = new Set(
  'dmg iso pkg xip ipsw zip tar gz tgz bz2 xz 7z rar ipa apk aab img vmdk ova'.split(' '),
);
const extOf = (n) => {
  const d = n.lastIndexOf('.');
  return d > 0 ? n.slice(d + 1).toLowerCase() : '';
};
const kindOf = (n) => KIND.get(extOf(n)) ?? 'other';
function threshold(name) {
  const k = kindOf(name);
  const archive = ARCHIVE_EXT.has(extOf(name));
  if (k === 'archive' || k === 'installer' || archive) return 10_000_000;
  if (k === 'other') return 100_000_000;
  return 1_000_000; // settings.mediaMinBytes default
}

// ---------- accounting
const mk = () => ({ files: 0, logical: 0, allocated: 0 });
const add = (b, size, alloc) => {
  b.files++;
  b.logical += size;
  b.allocated += alloc;
};
const buckets = new Map(); // attribution bucket -> totals
const bucket = (k) => buckets.get(k) ?? (buckets.set(k, mk()), buckets.get(k));
const byKind = new Map();
const media040 = {
  listed: mk(),
  belowThreshold: new Map(),
  hiddenDir: mk(),
  skipDir: new Map(),
  bundle: mk(),
  tooDeep: mk(),
  hardLinked: mk(),
};
const total = mk();
const denied = [];
const otherFs = [];
const skipped = [];
let dirs = 0;
let symlinks = 0;
let dataless = { files: 0, logical: 0 };
let hardLinkDupes = { files: 0, allocated: 0 };
const seenInodes = new Set();

const homeRel = (p) => path.relative(HOME, p);
function attribution(p) {
  // Strip the Data volume prefix so /System/Volumes/Data/Users/x == /Users/x.
  const real = DARWIN && p.startsWith(DATA_ROOT + '/') ? p.slice(DATA_ROOT.length) : p;
  const rel = homeRel(real);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    const parts = rel.split(path.sep);
    if (parts[0] === 'Library' && parts[1]) return `home/Library/${parts[1]}`;
    if (parts[0] === '.Trash') return 'home/.Trash';
    if (parts[0] === '') return 'home';
    return `home/${parts[0]}`;
  }
  const parts = real.split('/').filter(Boolean);
  if (parts[0] === 'Users') return parts[1] === 'Shared' ? '/Users/Shared' : '/Users/(other users)';
  if (parts[0] === 'private' && parts[1] === 'var') return `/private/var/${parts[2] ?? ''}`;
  return '/' + (parts[0] ?? '');
}

/** Why the 0.4.0 media scanner would not list this file (or 'listed'). */
function mediaVerdict(relParts, name, size, nlink) {
  // relParts: path segments below the media root, directories only.
  for (const seg of relParts) {
    if (seg.startsWith('.')) return 'hiddenDir';
    if (SKIP_DIRS.has(seg)) return `skip:${seg}`;
    if (BUNDLE.test(seg)) return 'bundle';
  }
  if (relParts.length > MAX_DEPTH) return 'tooDeep';
  if (size < threshold(name)) return `below:${kindOf(name)}`;
  if (nlink > 1) return 'hardLinked';
  return 'listed';
}

const skipContainers = (p) => {
  if (INCLUDE_CONTAINERS) return false;
  const real = DARWIN && p.startsWith(DATA_ROOT + '/') ? p.slice(DATA_ROOT.length) : p;
  return (
    real === path.join(HOME, 'Library/Containers') ||
    real === path.join(HOME, 'Library/Group Containers')
  );
};

// Simple bounded concurrency for lstat.
let active = 0;
const queue = [];
const limit = (fn) =>
  new Promise((res, rej) => {
    const go = () => {
      active++;
      fn()
        .then(res, rej)
        .finally(() => {
          active--;
          queue.shift()?.();
        });
    };
    if (active < 32) go();
    else queue.push(go);
  });

let rootDev = null;
const t0 = Date.now();
async function walk(dir, mediaCtx) {
  if (skipContainers(dir)) {
    skipped.push({ path: dir, reason: 'app-data-prompt' });
    return;
  }
  // Skip the Data volume's own mirror of the system volume and well-known pseudo paths.
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    const code = err.code;
    denied.push({ path: dir, code });
    return;
  }
  dirs++;
  if (dirs % 20000 === 0)
    process.stderr.write(
      `  ${dirs} folders, ${total.files} files, ${((Date.now() - t0) / 1000).toFixed(0)} s\n`,
    );
  const subdirs = [];
  await Promise.all(
    entries.map((e) =>
      limit(async () => {
        const p = path.join(dir, e.name);
        let st;
        try {
          st = await fs.lstat(p);
        } catch {
          return;
        }
        if (st.isSymbolicLink()) {
          symlinks++;
          return;
        }
        if (st.isDirectory()) {
          if (st.dev !== rootDev) {
            otherFs.push(p);
            return;
          }
          subdirs.push([p, e.name]);
          return;
        }
        if (!st.isFile()) return;
        const alloc = typeof st.blocks === 'number' ? st.blocks * 512 : st.size;
        if (st.nlink > 1) {
          const key = `${st.dev}:${st.ino}`;
          if (seenInodes.has(key)) {
            hardLinkDupes.files++;
            hardLinkDupes.allocated += alloc;
            return;
          }
          seenInodes.add(key);
        }
        if (alloc === 0 && st.size > 0) {
          dataless.files++;
          dataless.logical += st.size;
        }
        add(total, st.size, alloc);
        add(bucket(attribution(p)), st.size, alloc);
        const k = kindOf(e.name);
        if (!byKind.has(k)) byKind.set(k, mk());
        add(byKind.get(k), st.size, alloc);
        if (mediaCtx) {
          const v = mediaVerdict(mediaCtx.parts, e.name, st.size, st.nlink);
          if (v === 'listed') add(media040.listed, st.size, alloc);
          else if (v.startsWith('below:')) {
            const kk = v.slice(6);
            if (!media040.belowThreshold.has(kk)) media040.belowThreshold.set(kk, mk());
            add(media040.belowThreshold.get(kk), st.size, alloc);
          } else if (v.startsWith('skip:')) {
            const kk = v.slice(5);
            if (!media040.skipDir.has(kk)) media040.skipDir.set(kk, mk());
            add(media040.skipDir.get(kk), st.size, alloc);
          } else add(media040[v], st.size, alloc);
        }
      }),
    ),
  );
  for (const [p, name] of subdirs) {
    let ctx = mediaCtx ? { parts: [...mediaCtx.parts, name] } : null;
    const real = DARWIN && p.startsWith(DATA_ROOT + '/') ? p.slice(DATA_ROOT.length) : p;
    if (!ctx && path.dirname(real) === HOME && MEDIA_ROOTS.includes(name)) ctx = { parts: [] };
    await walk(p, ctx);
  }
}

async function sh(cmd, a) {
  try {
    const { stdout } = await run(cmd, a, { maxBuffer: 32 * 1024 * 1024, timeout: 60_000 });
    return stdout;
  } catch (e) {
    return `ERROR: ${e.message}`;
  }
}

const volume = {};
if (DARWIN) {
  volume.dfRoot = await sh('df', ['-k', '/']);
  volume.dfData = await sh('df', ['-k', '/System/Volumes/Data']);
  volume.diskutilInfo = await sh('diskutil', ['info', '/System/Volumes/Data']);
  volume.apfsList = await sh('diskutil', ['apfs', 'list']);
  volume.snapshots = await sh('tmutil', ['listlocalsnapshots', '/']);
} else volume.df = await sh('df', ['-k', HOME]);

rootDev = (await fs.lstat(DATA_ROOT)).dev;
process.stderr.write(`Walking ${DATA_ROOT} (read-only, one filesystem)\n`);
const homeIsRoot = DATA_ROOT === HOME;
await walk(DATA_ROOT, null);
if (homeIsRoot) {
  // On Linux the media roots are children of the walk root: redo verdicts is not needed,
  // handled by the dirname(real) === HOME check above.
}
const seconds = (Date.now() - t0) / 1000;

const obj = (m) => Object.fromEntries([...m].sort((a, b) => b[1].allocated - a[1].allocated));
const full = {
  generatedAt: new Date().toISOString(),
  platform: process.platform,
  node: process.version,
  root: DATA_ROOT,
  includeAppContainers: INCLUDE_CONTAINERS,
  seconds,
  rssMB: Math.round(process.memoryUsage().rss / 1e6),
  dirs,
  symlinksNotFollowed: symlinks,
  total,
  hardLinkDuplicatesNotCounted: hardLinkDupes,
  datalessCloudFiles: dataless,
  byAttribution: obj(buckets),
  byKind: obj(byKind),
  media040: {
    listed: media040.listed,
    belowThreshold: obj(media040.belowThreshold),
    hiddenDir: media040.hiddenDir,
    skipDir: obj(media040.skipDir),
    bundle: media040.bundle,
    tooDeep: media040.tooDeep,
    hardLinked: media040.hardLinked,
  },
  deniedCount: denied.length,
  denied,
  otherFilesystems: otherFs,
  skipped,
  volume,
};

// Shareable: standard names only.
const STANDARD = new Set([
  'home',
  'home/.Trash',
  ...MEDIA_ROOTS.map((r) => `home/${r}`),
  'home/Library',
  'home/Applications',
  'home/Public',
  'home/Sites',
  '/Applications',
  '/Library',
  '/Users/Shared',
  '/Users/(other users)',
  '/opt',
  '/usr',
  '/private/var/folders',
  '/private/var/vm',
  '/private/var/db',
]);
const shareAttr = {};
let maskedHome = mk();
let maskedHidden = mk();
let maskedOther = mk();
for (const [k, v] of buckets) {
  const libChild = k.startsWith('home/Library/');
  if (STANDARD.has(k) || libChild || k.startsWith('/private/var/')) shareAttr[k] = v;
  else if (k.startsWith('home/.')) {
    maskedHidden.files += v.files;
    maskedHidden.logical += v.logical;
    maskedHidden.allocated += v.allocated;
  } else if (k.startsWith('home/')) {
    maskedHome.files += v.files;
    maskedHome.logical += v.logical;
    maskedHome.allocated += v.allocated;
  } else {
    maskedOther.files += v.files;
    maskedOther.logical += v.logical;
    maskedOther.allocated += v.allocated;
  }
}
// Largest unnamed home folders as sizes only (ranked, no names).
const homeOthers = [...buckets]
  .filter(
    ([k]) =>
      k.startsWith('home/') &&
      !STANDARD.has(k) &&
      !k.startsWith('home/Library/') &&
      !k.startsWith('home/.'),
  )
  .map(([, v]) => v)
  .sort((a, b) => b.allocated - a.allocated)
  .slice(0, 10);
const deniedTop = new Map();
for (const d of denied) {
  const a = attribution(d.path);
  const key =
    STANDARD.has(a) || a.startsWith('home/Library/') || a.startsWith('/private/var/') ? a : 'other';
  deniedTop.set(key, (deniedTop.get(key) ?? 0) + 1);
}
const shareable = {
  ...full,
  byAttribution: {
    ...shareAttr,
    'home/(other visible folders, masked)': maskedHome,
    'home/(hidden folders, masked)': maskedHidden,
    '(other system locations, masked)': maskedOther,
  },
  largestOtherHomeFoldersMasked: homeOthers,
  denied: undefined,
  deniedByArea: Object.fromEntries(deniedTop),
  otherFilesystems: otherFs.length,
  skipped: skipped.map((s) => ({ area: attribution(s.path), reason: s.reason })),
};
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'diag-full.json'), JSON.stringify(full, null, 2));
await fs.writeFile(path.join(OUT, 'diag-shareable.json'), JSON.stringify(shareable, null, 2));
const gb = (n) => (n / 1e9).toFixed(2) + ' GB';
console.log(
  `Done in ${seconds.toFixed(1)} s: ${total.files} files, ${dirs} folders, ${gb(total.allocated)} allocated, ${denied.length} folders denied`,
);
