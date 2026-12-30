import { expect, it } from 'vitest';
import { afterEmptying } from '../../apps/dashboard/src/storageModel.ts';
import { trashSnapshot } from '@dsa/core';
import { createFixture } from '../helpers/fixtures.ts';
import fs from 'node:fs/promises';
import path from 'node:path';

it('only adds independently reclaimable Trash on this volume and caps capacity', () => {
  const d = { freeBytes: 10e9, totalBytes: 100e9 };
  const trash = { status: 'measured', reclaimable: 3e9 };
  expect(afterEmptying(d, trash)).toBe(13e9);
  expect(afterEmptying({ ...d, totalBytes: 11e9 }, trash)).toBe(11e9);
  for (const status of ['partial', 'unavailable', 'other-volume'])
    expect(afterEmptying(d, { ...trash, status })).toBeNull();
  expect(afterEmptying(null, trash)).toBeNull();
  expect(afterEmptying(d, { ...trash, reclaimable: null })).toBeNull();
});

it('remeasures after a restore and never predicts shared file blocks', async () => {
  const fx = await createFixture();
  try {
    const dir = fx.platform.trashDir!;
    await fs.mkdir(dir, { recursive: true });
    const item = path.join(dir, 'sample');
    await fs.writeFile(item, Buffer.alloc(200000, 2));
    await fs.link(item, path.join(fx.home, 'shared'));
    const actual = await trashSnapshot(fx.platform, []);
    expect(actual.size).toBeGreaterThan(0);
    expect(actual.reclaimable).toBe(0);
    expect((await trashSnapshot(fx.platform, [dir])).size).toBeNull();
    await fs.rename(item, path.join(fx.home, 'restored'));
    expect((await trashSnapshot(fx.platform, [])).size).toBe(0);
  } finally {
    await fx.cleanup();
  }
});
