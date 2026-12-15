import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildInventory, Classifier, typeCategory } from '@dsa/core';

/**
 * Storage inventory (Comprehensive Storage Discovery & Accuracy): synthetic trees in a
 * temp folder only. Nothing outside the fixture is read or changed.
 */
let root: string;
let home: string;
const w = async (rel: string, bytes = 4096) => {
  const p = path.join(home, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, Buffer.alloc(bytes, 7));
  return p;
};
const isRoot = process.getuid?.() === 0;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-inv-')));
  home = path.join(root, 'home');
  await fs.mkdir(home, { recursive: true });
});
afterEach(async () => {
  await fs.chmod(path.join(home, 'locked'), 0o755).catch(() => undefined);
  await fs.rm(root, { recursive: true, force: true });
});

const run = (extra: Partial<Parameters<typeof buildInventory>[0]> = {}) =>
  buildInventory({
    roots: [home],
    home,
    trashDir: path.join(home, '.Trash'),
    keepFolderBytes: 1,
    ...extra,
  });
const sumCats = (inv: Awaited<ReturnType<typeof run>>) =>
  Object.values(inv.categories).reduce((a, c) => a + c.allocatedBytes, 0);

describe('storage inventory: discovery', () => {
  it('finds nested files at any depth and adds up small files', async () => {
    let deep = 'Documents';
    for (let i = 0; i < 25; i++) deep += `/level${i}`;
    await w(`${deep}/notes.txt`, 100);
    for (let i = 0; i < 200; i++) await w(`Documents/many/small-${i}.dat`, 1000);
    const inv = await run();
    expect(inv.totals.files).toBe(201);
    expect(inv.totals.logicalBytes).toBe(200 * 1000 + 100);
    expect(inv.totals.allocatedBytes).toBeGreaterThanOrEqual(inv.totals.logicalBytes);
    expect(inv.largestFiles.some((f) => f.path.endsWith('notes.txt'))).toBe(true);
    expect(inv.complete).toBe(true);
    expect(inv.roots[0]!.status).toBe('scanned');
  });

  it('includes hidden files and folders, and lists the largest files first', async () => {
    await w('.hidden/secret-cache.bin', 50_000);
    await w('Movies/clip.mov', 300_000);
    await w('.dotfile', 10);
    const inv = await run();
    expect(inv.totals.files).toBe(3);
    expect(inv.largestFiles[0]!.path).toBe(path.join(home, 'Movies/clip.mov'));
    expect(inv.largestFiles[0]!.category).toBe('videos');
  });

  it('keeps per-folder totals that include everything below them (no double counting)', async () => {
    await w('Projects/app/src/a.ts', 10_000);
    await w('Projects/app/node_modules/x/index.js', 20_000);
    const inv = await run();
    const dir = (rel: string) => inv.directories.find((d) => d.path === path.join(home, rel))!;
    expect(dir('Projects').allocatedBytes).toBe(dir('Projects/app').allocatedBytes);
    // The sum of all category totals equals the total: each file counted once.
    expect(sumCats(inv)).toBe(inv.totals.allocatedBytes);
    expect(dir('Projects/app/node_modules').topCategory).toBe('dependencies');
  });

  it('walks overlapping roots once and multiple roots separately', async () => {
    await w('Documents/a.pdf', 10_000);
    const other = path.join(root, 'external');
    await fs.mkdir(other);
    await fs.writeFile(path.join(other, 'b.zip'), Buffer.alloc(20_000));
    const inv = await run({ roots: [home, path.join(home, 'Documents'), other] });
    expect(inv.roots.map((r) => r.path)).toEqual([home, other]);
    expect(inv.totals.files).toBe(2);
    // The external root is under the temp folder, so its files are "temporary" here.
    expect(sumCats(inv)).toBe(inv.totals.allocatedBytes);
  });
});

describe('storage inventory: accounting safety', () => {
  it('never follows symbolic links (no loops, no double counting)', async () => {
    await w('Documents/real/file.txt', 10_000);
    await fs.symlink(path.join(home, 'Documents'), path.join(home, 'Documents/real/loop'));
    await fs.symlink(path.join(home, 'Documents/real/file.txt'), path.join(home, 'link.txt'));
    const inv = await run();
    expect(inv.totals.files).toBe(1);
    expect(inv.totals.symlinksNotFollowed).toBe(2);
  });

  it('counts a hard-linked file once', async () => {
    const a = await w('Documents/a.bin', 100_000);
    await fs.link(a, path.join(home, 'Desktop-b.bin'));
    const inv = await run();
    expect(inv.totals.files).toBe(1);
    expect(inv.totals.hardLinkDuplicates.files).toBe(1);
    expect(inv.totals.logicalBytes).toBe(100_000);
  });

  it('reports files with no allocated blocks (cloud placeholders, sparse) separately', async () => {
    const p = path.join(home, 'Library/Mobile Documents/com~apple~CloudDocs/big.mov');
    await fs.mkdir(path.dirname(p), { recursive: true });
    const fh = await fs.open(p, 'w');
    await fh.truncate(5_000_000); // sparse: size without blocks, like a dataless file
    await fh.close();
    const inv = await run();
    expect(inv.totals.cloudOnly.files).toBe(1);
    expect(inv.totals.cloudOnly.logicalBytes).toBe(5_000_000);
    expect(inv.totals.allocatedBytes).toBeLessThan(5_000_000);
  });

  it.skipIf(isRoot)('reports permission-denied folders without inventing a size', async () => {
    await w('locked/inside.txt', 10_000);
    await w('open.txt', 1000);
    await fs.chmod(path.join(home, 'locked'), 0o000);
    const inv = await run();
    expect(inv.unscanned).toContainEqual({
      path: path.join(home, 'locked'),
      reason: 'permission-denied',
    });
    expect(inv.totals.files).toBe(1);
    expect(inv.roots[0]!.status).toBe('partial');
    expect(inv.complete).toBe(false);
    const parent = inv.directories.find((d) => d.path === home)!;
    expect(parent.incomplete).toBe(true);
  });

  it('skips excluded and app-data folders and says why', async () => {
    await w('Private/a.txt', 1000);
    await w('Library/Containers/com.example.app/Data/x.db', 1000);
    await w('keep.txt', 1000);
    const inv = await run({
      exclusions: [path.join(home, 'Private')],
      protectedFolders: [path.join(home, 'Library/Containers')],
    });
    expect(inv.totals.files).toBe(1);
    expect(inv.unscannedCount).toEqual({ excluded: 1, 'app-data-protected': 1 });
  });

  it('stops when cancelled and marks the result incomplete', async () => {
    for (let i = 0; i < 50; i++) await w(`d${i}/f.txt`, 100);
    const ac = new AbortController();
    let seen = 0;
    const inv = await run({
      signal: ac.signal,
      onDirectory: () => {
        if (++seen === 3) ac.abort();
      },
    });
    expect(inv.complete).toBe(false);
    expect(inv.totals.files).toBeLessThan(50);
    expect(inv.roots[0]!.status).toBe('cancelled');
  });

  it('reports a missing root without a size', async () => {
    const inv = await run({ roots: [path.join(root, 'nope')] });
    expect(inv.roots[0]).toEqual({
      path: path.join(root, 'nope'),
      status: 'missing',
      allocatedBytes: 0,
    });
    expect(inv.totals.files).toBe(0);
  });
});

describe('storage inventory: diagnostics and running totals', () => {
  it('profiles filesystem calls by area without changing the result', async () => {
    await w('Projects/a/one.bin', 8192);
    await w('Projects/b/two.bin', 4096);
    await w('Music/x.mp3', 4096);
    await fs.symlink(path.join(home, 'Music'), path.join(home, 'link'));
    const plain = await run();
    const profile: NonNullable<Parameters<typeof buildInventory>[0]['profile']> = {
      areaDepth: 1,
    };
    const profiled = await run({ profile });
    expect(profiled.totals).toEqual(plain.totals);
    expect(profiled.categories).toEqual(plain.categories);
    // One readdir per folder listed; links are counted from the listing, never lstat'ed.
    expect(profile.readdir!.count).toBe(profiled.totals.directories);
    expect(profiled.totals.symlinksNotFollowed).toBe(1);
    expect(profile.lstat!.count).toBe(profiled.totals.files + profiled.totals.directories - 1);
    const areas = profile.areas!;
    expect(areas[path.join(home, 'Projects')]).toMatchObject({ dirs: 3, files: 2 });
    expect(areas[path.join(home, 'Music')]).toMatchObject({ dirs: 1, files: 1 });
  });

  it('reports running totals that end at the final totals', async () => {
    for (let i = 0; i < 30; i++) await w(`d${i}/f.bin`, 4096);
    const seen: Array<{ allocatedBytes: number; files: number }> = [];
    const inv = await run({ onTotals: (t) => seen.push(t) });
    expect(seen.at(-1)).toMatchObject({
      allocatedBytes: inv.totals.allocatedBytes,
      files: inv.totals.files,
      directories: inv.totals.directories,
    });
  });
});

describe('storage inventory: classification', () => {
  it('classifies Trash, media, documents, archives, installers and downloads', async () => {
    await w('.Trash/old.mov', 1000);
    await w('Pictures/photo.heic', 1000);
    await w('Desktop/Screenshot 2026-01-01 at 10.00.00.png', 1000);
    await w('Music/song.m4a', 1000);
    await w('Documents/report.pdf', 1000);
    await w('Downloads/backup.zip', 1000);
    await w('Downloads/Installer.dmg', 1000);
    await w('Downloads/ubuntu.iso', 1000);
    await w('Downloads/data.bin', 1000);
    await w('Documents/unknown.xyz', 1000);
    const inv = await run();
    const cat = (rel: string) =>
      inv.largestFiles.find((f) => f.path === path.join(home, rel))!.category;
    expect(cat('.Trash/old.mov')).toBe('trash');
    expect(cat('Pictures/photo.heic')).toBe('images');
    expect(cat('Desktop/Screenshot 2026-01-01 at 10.00.00.png')).toBe('screenshots');
    expect(cat('Music/song.m4a')).toBe('audio');
    expect(cat('Documents/report.pdf')).toBe('documents');
    expect(cat('Downloads/backup.zip')).toBe('archives');
    expect(cat('Downloads/Installer.dmg')).toBe('installers');
    expect(cat('Downloads/ubuntu.iso')).toBe('disk-images');
    expect(cat('Downloads/data.bin')).toBe('downloads');
    expect(cat('Documents/unknown.xyz')).toBe('other');
  });

  it('classifies developer storage by where it lives', async () => {
    await w('Projects/web/package.json', 100);
    await w('Projects/web/src/index.ts', 100);
    await w('Projects/web/node_modules/react/index.js', 100);
    await w('Projects/web/.next/cache/x', 100);
    await w('Projects/web/.git/objects/ab/cdef', 100);
    await w('Projects/rs/Cargo.toml', 100);
    await w('Projects/rs/target/debug/app', 100);
    await w('Projects/notes/target/keep.txt', 100); // not a Cargo project: not build output
    await w('.npm/_cacache/x', 100);
    await w('.ollama/models/blobs/sha256-1', 100);
    await w('Library/Developer/Xcode/DerivedData/App/x', 100);
    await w('Library/Developer/CoreSimulator/Devices/1/data', 100);
    await w('Library/Caches/com.example/x', 100);
    await w('Library/Logs/app.log', 100);
    await w('Library/Application Support/Example/db', 100);
    await w('Library/Application Support/MobileSync/Backup/0001/Manifest.db', 100);
    await w('Applications/Tool.app/Contents/MacOS/tool', 100);
    await w('VMs/dev.utm/disk.img', 100);
    const inv = await run();
    const cat = (rel: string) =>
      inv.largestFiles.find((f) => f.path === path.join(home, rel))!.category;
    expect(cat('Projects/web/src/index.ts')).toBe('developer-projects');
    expect(cat('Projects/web/node_modules/react/index.js')).toBe('dependencies');
    expect(cat('Projects/web/.next/cache/x')).toBe('build-outputs');
    expect(cat('Projects/web/.git/objects/ab/cdef')).toBe('git');
    expect(cat('Projects/rs/target/debug/app')).toBe('build-outputs');
    expect(cat('Projects/notes/target/keep.txt')).toBe('documents');
    expect(cat('.npm/_cacache/x')).toBe('package-caches');
    expect(cat('.ollama/models/blobs/sha256-1')).toBe('ai-models');
    expect(cat('Library/Developer/Xcode/DerivedData/App/x')).toBe('build-outputs');
    expect(cat('Library/Developer/CoreSimulator/Devices/1/data')).toBe('developer-tools');
    expect(cat('Library/Caches/com.example/x')).toBe('temporary');
    expect(cat('Library/Logs/app.log')).toBe('logs');
    expect(cat('Library/Application Support/Example/db')).toBe('app-support');
    expect(cat('Library/Application Support/MobileSync/Backup/0001/Manifest.db')).toBe(
      'device-backups',
    );
    expect(cat('Applications/Tool.app/Contents/MacOS/tool')).toBe('applications');
    expect(cat('VMs/dev.utm/disk.img')).toBe('virtual-machines');
  });

  it('marks media inside a project as production media with a role, never as cache', async () => {
    await w('Studio/video/package.json', 100);
    await w('Studio/video/remotion.config.ts', 100);
    await w('Studio/video/public/intro.mp4', 3000);
    await w('Studio/video/out/final.mp4', 5000);
    await w('Studio/video/frames/0001.png', 2000);
    await w('Studio/video/notes.mov', 1000);
    const inv = await run();
    const f = (rel: string) => inv.largestFiles.find((x) => x.path === path.join(home, rel))!;
    expect(f('Studio/video/out/final.mp4')).toMatchObject({
      category: 'production-media',
      productionRole: 'output',
    });
    expect(f('Studio/video/public/intro.mp4').productionRole).toBe('source');
    expect(f('Studio/video/frames/0001.png').productionRole).toBe('intermediate');
    expect(f('Studio/video/notes.mov').productionRole).toBe('unknown');
  });

  it('classifies file types by name only', () => {
    expect(typeCategory('a.MOV')).toBe('videos');
    expect(typeCategory('noext')).toBeNull();
    expect(typeCategory('x.log')).toBe('logs');
    const c = new Classifier('/h');
    expect(c.root('/h/Downloads').downloads).toBe(true);
    expect(c.root('/h/Library/Caches/x').category).toBe('temporary');
  });
});

describe('Full Disk Access host', () => {
  it('names the terminal or app the analyzer runs in, or null', async () => {
    const { permissionHost } = await import('@dsa/app');
    expect(permissionHost({ TERM_PROGRAM: 'Apple_Terminal' })).toBe('Terminal');
    expect(permissionHost({ __CFBundleIdentifier: 'com.googlecode.iterm2' })).toBe('iTerm');
    expect(permissionHost({ __CFBundleIdentifier: 'com.example.app' })).toBe('com.example.app');
    expect(permissionHost({})).toBeNull();
  });

  it('says how sure it is, and never assumes a particular app', async () => {
    const { permissionHostInfo } = await import('@dsa/app');
    // Both signals agree: likely.
    expect(
      permissionHostInfo({
        TERM_PROGRAM: 'iTerm.app',
        __CFBundleIdentifier: 'com.googlecode.iterm2',
      }),
    ).toEqual({ name: 'iTerm', confidence: 'likely', alternatives: [] });
    // VS Code's terminal, and editors built on it, told apart by the bundle.
    expect(
      permissionHostInfo({ TERM_PROGRAM: 'vscode', __CFBundleIdentifier: 'com.microsoft.VSCode' })
        .name,
    ).toBe('Visual Studio Code');
    expect(
      permissionHostInfo({
        TERM_PROGRAM: 'vscode',
        __CFBundleIdentifier: 'com.todesktop.230313mzl4w4u92',
      }),
    ).toMatchObject({ name: 'Cursor', confidence: 'likely' });
    // Started by Claude (for example a remote session): Claude, not a terminal.
    expect(
      permissionHostInfo({ __CFBundleIdentifier: 'com.anthropic.claudefordesktop' }),
    ).toMatchObject({ name: 'Claude', confidence: 'likely' });
    // Signals disagree (Terminal variables inherited into another app): uncertain.
    expect(
      permissionHostInfo({
        TERM_PROGRAM: 'Apple_Terminal',
        __CFBundleIdentifier: 'com.anthropic.claudefordesktop',
      }),
    ).toEqual({ name: 'Claude', confidence: 'uncertain', alternatives: ['Terminal'] });
    // A multiplexer alone says nothing about the app.
    expect(permissionHostInfo({ TERM_PROGRAM: 'tmux' })).toEqual({
      name: null,
      confidence: 'unknown',
      alternatives: [],
    });
  });

  it('summarises the read-only access check', async () => {
    const { accessFromProbes } = await import('@dsa/app');
    const p = (...st: Array<'accessible' | 'denied' | 'missing'>) =>
      st.map((status) => ({ status }));
    expect(accessFromProbes(p('accessible', 'missing', 'accessible'))).toBe('granted');
    expect(accessFromProbes(p('accessible', 'denied'))).toBe('partial');
    expect(accessFromProbes(p('denied', 'denied', 'missing'))).toBe('denied');
    expect(accessFromProbes(p('missing', 'missing'))).toBe('unknown');
  });
});
