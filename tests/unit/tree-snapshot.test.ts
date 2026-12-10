import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ES module script without type declarations
import { describeDiff, diffSnapshots, snapshotTree } from '../../scripts/lib/tree-snapshot.mjs';

/** The acceptance harness's proof that a real cache was not touched (#57). */

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-snap-'));
  await fs.mkdir(path.join(dir, '_cacache', 'index-v5', 'ab'), { recursive: true });
  await fs.writeFile(path.join(dir, '_cacache', 'index-v5', 'ab', 'entry'), 'x');
});
afterEach(async () => fs.rm(dir, { recursive: true, force: true }));

describe('tree snapshot', () => {
  it('is identical when nothing changed', async () => {
    const a = await snapshotTree(dir);
    const b = await snapshotTree(dir);
    const d = diffSnapshots(a, b);
    expect(d.same).toBe(true);
    expect(describeDiff(a, b, d)).toMatch(/identical/);
  });

  it('reports a new record deep inside the cache, as npm install writes', async () => {
    const a = await snapshotTree(dir);
    await fs.mkdir(path.join(dir, '_cacache', 'content-v2', 'sha512', '23'), { recursive: true });
    await fs.writeFile(path.join(dir, '_cacache', 'content-v2', 'sha512', '23', 'blob'), 'y');
    await fs.mkdir(path.join(dir, '_logs'));
    await fs.writeFile(path.join(dir, '_logs', 'debug-0.log'), 'log');
    const b = await snapshotTree(dir);
    const d = diffSnapshots(a, b);
    expect(d.same).toBe(false);
    expect(d.added).toContain('_cacache/content-v2/sha512/23/blob');
    expect(d.added).toContain('_logs/debug-0.log');
  });

  it('reports removed and modified entries', async () => {
    await fs.writeFile(path.join(dir, 'keep'), 'a');
    const a = await snapshotTree(dir);
    await fs.rm(path.join(dir, '_cacache', 'index-v5', 'ab', 'entry'));
    await fs.writeFile(path.join(dir, 'keep'), 'longer');
    const b = await snapshotTree(dir);
    const d = diffSnapshots(a, b);
    expect(d.removed).toEqual(['_cacache/index-v5/ab/entry']);
    expect(d.changed).toContain('keep');
  });

  it('does not follow symbolic links out of the tree', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-snap-out-'));
    try {
      await fs.writeFile(path.join(outside, 'secret'), 's');
      await fs.symlink(outside, path.join(dir, 'link'));
      const a = await snapshotTree(dir);
      expect([...a.entries.keys()].some((k: string) => k.startsWith('link/'))).toBe(false);
      expect(a.entries.get('link')).toMatch(/^l /);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('treats a missing cache as absent, and its creation as a change', async () => {
    const missing = path.join(dir, 'nope');
    const a = await snapshotTree(missing);
    expect(a.exists).toBe(false);
    await fs.mkdir(missing);
    const d = diffSnapshots(a, await snapshotTree(missing));
    expect(d.same).toBe(false);
  });

  it('stops at the entry limit and says the listing is truncated', async () => {
    const s = await snapshotTree(dir, { maxEntries: 2 });
    expect(s.truncated).toBe(true);
  });
});
