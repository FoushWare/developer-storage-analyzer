import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { DuplicateReport } from '@dsa/contracts';
import { findDuplicates } from '@dsa/core';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

/** #62: read-only duplicate discovery over adversarial fixtures. */
let fx: Fixture;
let root: string;
const big = (seed: number, size = 200_000) => {
  const b = Buffer.alloc(size, seed);
  return b;
};

beforeEach(async () => {
  fx = await createFixture();
  root = path.join(fx.home, 'Projects');
  const w = (rel: string, data: Buffer) => write(path.join(root, rel), data as unknown as string);
  await w('a/video.mov', big(1));
  await w('b/video-copy.mov', big(1));
  await w('c/video-again.mov', big(1));
  // Same size, same first 64 KB, different tail: not a duplicate.
  const tail = big(1);
  tail[tail.length - 1] = 9;
  await w('d/almost.mov', tail);
  // Same size, different content.
  await w('e/other.bin', big(2));
  // Below the minimum size.
  await w('small/x.txt', Buffer.alloc(10, 1));
  await w('small/y.txt', Buffer.alloc(10, 1));
  // Hard link: same data, not an extra copy.
  await fs.link(path.join(root, 'a/video.mov'), path.join(root, 'a/video-hardlink.mov'));
  // Symlinks are never followed (file or folder).
  await fs.symlink(path.join(root, 'a/video.mov'), path.join(root, 'link.mov'));
  await fs.mkdir(path.join(fx.root, 'outside'), { recursive: true });
  await write(path.join(fx.root, 'outside', 'copy.mov'), big(1) as unknown as string);
  await fs.symlink(path.join(fx.root, 'outside'), path.join(root, 'linked-folder'));
  // Skipped folders: dependencies and credentials.
  await w('proj/node_modules/pkg/video.mov', big(1));
  await w('.ssh/key-backup.mov', big(1));
  await w('excluded/video.mov', big(1));
});
afterEach(async () => fx.cleanup());

describe('duplicate discovery (#62)', () => {
  it('groups by size then content, counts hard links once, follows no links', async () => {
    const r = DuplicateReport.parse(
      await findDuplicates({
        roots: [root],
        exclusions: [path.join(root, 'excluded')],
        minBytes: 1000,
      }),
    );
    expect(r.status).toBe('completed');
    expect(r.groups).toHaveLength(1);
    const g = r.groups[0]!;
    const rel = g.files.map((f) => path.relative(root, f.path));
    expect(rel).toHaveLength(3);
    expect(rel).toEqual(expect.arrayContaining(['b/video-copy.mov', 'c/video-again.mov']));
    expect(g.hardLinks).toHaveLength(1);
    expect(g.extraBytes).toBe(2 * 200_000);
    const all = [...rel, ...g.hardLinks.map((p) => path.relative(root, p))];
    expect(all.filter((p) => p.startsWith('a/'))).toHaveLength(2); // video.mov and its hard link
    expect(all).not.toContain('link.mov');
    for (const never of [
      'almost',
      'other',
      'linked-folder',
      'node_modules',
      '.ssh',
      'excluded',
      'small',
    ])
      expect(all.join(' ')).not.toContain(never);
    expect(r.totals).toEqual({ groups: 1, extraBytes: 400_000 });
    expect(r.stats.skippedFolders).toBeGreaterThanOrEqual(3);
  });

  it('reports nothing when the only "copies" are hard links', async () => {
    const only = path.join(fx.home, 'only');
    await write(path.join(only, 'f.bin'), big(5) as unknown as string);
    await fs.link(path.join(only, 'f.bin'), path.join(only, 'g.bin'));
    const r = await findDuplicates({ roots: [only], exclusions: [], minBytes: 1 });
    expect(r.groups).toEqual([]);
  });

  it('can be cancelled and stops at the file limit', async () => {
    const c = new AbortController();
    c.abort();
    const r = await findDuplicates({
      roots: [root],
      exclusions: [],
      minBytes: 1,
      signal: c.signal,
    });
    expect(r.status).toBe('cancelled');
    const t = await findDuplicates({ roots: [root], exclusions: [], minBytes: 1, maxFiles: 2 });
    expect(t.status).toBe('truncated');
    expect(t.warnings.join(' ')).toMatch(/Stopped after 2 files/);
  });

  it('never modifies files', async () => {
    const before = await fs.stat(path.join(root, 'b/video-copy.mov'));
    await findDuplicates({ roots: [root], exclusions: [], minBytes: 1 });
    const after = await fs.stat(path.join(root, 'b/video-copy.mov'));
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.size).toBe(before.size);
  });

  it('runs through the app: default roots, private folders skipped, system roots refused, results revealable', async () => {
    await write(path.join(fx.home, 'Documents', 'video.mov'), big(1) as unknown as string);
    const app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
    await expect(app.findDuplicates({ roots: ['/'], minBytes: 1 })).rejects.toMatchObject({
      code: 'invalid-path',
    });
    const r = await app.findDuplicates({ roots: ['~'], minBytes: 1000 });
    const paths = r.groups.flatMap((g) => g.files.map((f) => f.path)).join(' ');
    expect(paths).not.toContain('/Documents/'); // a private folder, skipped by default
    expect(await app.isRevealablePath(path.join(root, 'b/video-copy.mov'))).toBe(true);
    expect(app.cancelDuplicates()).toBe(false);
  });
});
