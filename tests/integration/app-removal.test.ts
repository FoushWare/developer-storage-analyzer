import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

/**
 * #67 part 2: moving apps the user ticked to the Trash, under the policy approved on
 * 2026-12-11. Everything happens inside a disposable fixture home.
 */
let fx: Fixture;
let userApps: string;
let sysApps: string;
let running: string[];
let app: App;

const plist = (id: string) =>
  `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`;
async function bundle(dir: string, name: string, id: string) {
  const p = path.join(dir, `${name}.app`);
  await write(path.join(p, 'Contents', 'Info.plist'), plist(id));
  await write(path.join(p, 'Contents', 'MacOS', name), 5000);
  return p;
}
const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  fx = await createFixture();
  userApps = path.join(fx.home, 'Applications');
  sysApps = path.join(fx.root, 'Applications');
  running = [];
  await bundle(userApps, 'Once', 'com.example.once');
  await bundle(userApps, 'Busy', 'com.example.busy');
  await bundle(userApps, 'Notes', 'com.apple.Notes');
  await bundle(sysApps, 'Outside', 'com.example.outside'); // outside the isolated home
  await write(path.join(fx.home, 'Library', 'Caches', 'com.example.once', 'c'), 1000);
  app = new App({
    platform: fx.platform,
    runner: fakeRunner({ ps: () => ({ stdout: running.join('\n') }) }),
    toolVersion: 'test',
    caskroomDirs: [],
  });
});
afterEach(async () => fx.cleanup());

const idOf = async (name: string, dir = userApps) =>
  (await app.applications()).apps.find((a) => a.path === path.join(dir, `${name}.app`))!.id;

describe('moving apps to the Trash (#67)', () => {
  it('reviews first, needs the typed confirmation, moves only verified apps, keeps app data', async () => {
    running = [path.join(userApps, 'Busy.app', 'Contents', 'MacOS', 'Busy')];
    const inv = await app.applications();
    expect(inv.apps.find((a) => a.name === 'Busy')!.eligibility).toBe('review');
    const ids = [
      await idOf('Once'),
      await idOf('Busy'),
      await idOf('Notes'),
      await idOf('Outside', sysApps),
    ];
    const plan = await app.planAppRemoval({ appIds: ids });
    expect(plan.confirmation).toBe('move 1 app to trash');
    const verdict = Object.fromEntries(plan.items.map((i) => [i.name, i.ok]));
    expect(verdict).toEqual({ Once: true, Busy: false, Notes: false, Outside: false });
    expect(plan.items.find((i) => i.name === 'Outside')!.reason).toMatch(/isolated home/);
    // The review changed nothing.
    expect(await exists(path.join(userApps, 'Once.app'))).toBe(true);

    await expect(
      app.removeApps({ planId: plan.planId, confirmation: 'yes' }),
    ).rejects.toMatchObject({ code: 'confirmation-mismatch' });
    const report = await app.removeApps({
      planId: plan.planId,
      confirmation: 'Move 1 app to Trash',
    });
    const status = Object.fromEntries(report.results.map((r) => [r.name, r.status]));
    expect(status).toEqual({
      Once: 'moved-to-trash',
      Busy: 'skipped',
      Notes: 'skipped',
      Outside: 'skipped',
    });
    expect(await exists(path.join(userApps, 'Once.app'))).toBe(false);
    const trashed = report.results.find((r) => r.name === 'Once')!.trashedTo!;
    expect(trashed.startsWith(fx.platform.trashDir!)).toBe(true);
    expect(await exists(path.join(trashed, 'Contents', 'Info.plist'))).toBe(true);
    // Associated data and other apps are untouched.
    expect(await exists(path.join(fx.home, 'Library', 'Caches', 'com.example.once'))).toBe(true);
    for (const n of ['Busy', 'Notes'])
      expect(await exists(path.join(userApps, `${n}.app`))).toBe(true);
    expect(await exists(path.join(sysApps, 'Outside.app'))).toBe(true);
    // A plan runs once.
    await expect(
      app.removeApps({ planId: plan.planId, confirmation: 'move 1 app to trash' }),
    ).rejects.toMatchObject({ code: 'unknown-plan' });
  });

  it('re-checks right before moving: an app started after the review is skipped', async () => {
    const plan = await app.planAppRemoval({ appIds: [await idOf('Once')] });
    expect(plan.items[0]!.ok).toBe(true);
    running = [path.join(userApps, 'Once.app', 'Contents', 'MacOS', 'Once')];
    const r = await app.removeApps({ planId: plan.planId, confirmation: plan.confirmation });
    expect(r.results[0]).toMatchObject({ status: 'skipped' });
    expect(r.results[0]!.reason).toMatch(/running/i);
    expect(await exists(path.join(userApps, 'Once.app'))).toBe(true);
  });

  it('refuses a stale plan when the bundle was replaced', async () => {
    const plan = await app.planAppRemoval({ appIds: [await idOf('Once')] });
    const p = path.join(userApps, 'Once.app');
    await fs.rename(p, path.join(fx.root, 'Once-old.app'));
    await bundle(userApps, 'Once', 'com.example.once');
    const r = await app.removeApps({ planId: plan.planId, confirmation: plan.confirmation });
    expect(r.results[0]!.status).toBe('skipped');
    expect(r.results[0]!.reason).toMatch(/changed since you reviewed/);
    expect(await exists(p)).toBe(true);
  });

  it('refuses a bundle swapped for a symbolic link', async () => {
    const plan = await app.planAppRemoval({ appIds: [await idOf('Once')] });
    const p = path.join(userApps, 'Once.app');
    await fs.rename(p, path.join(fx.root, 'elsewhere.app'));
    await fs.symlink(path.join(fx.root, 'elsewhere.app'), p);
    const r = await app.removeApps({ planId: plan.planId, confirmation: plan.confirmation });
    expect(r.results[0]!.status).toBe('skipped');
    expect(await exists(path.join(fx.root, 'elsewhere.app', 'Contents'))).toBe(true);
  });

  it('expires reviews and rejects unknown apps or an empty review', async () => {
    await expect(app.planAppRemoval({ appIds: ['x'] })).rejects.toMatchObject({
      code: 'no-inventory',
    });
    await app.applications();
    await expect(app.planAppRemoval({ appIds: ['nope'] })).rejects.toMatchObject({
      code: 'unknown-app',
    });
    const plan = await app.planAppRemoval({ appIds: [await idOf('Notes')] });
    expect(plan.confirmation).toBe('move 0 apps to trash');
    await expect(
      app.removeApps({ planId: plan.planId, confirmation: plan.confirmation }),
    ).rejects.toMatchObject({ code: 'nothing-to-do' });

    let now = Date.now();
    const timed = new App({
      platform: fx.platform,
      runner: fakeRunner({ ps: () => ({ stdout: '' }) }),
      toolVersion: 'test',
      caskroomDirs: [],
      now: () => new Date(now),
    });
    const inv = await timed.applications();
    const p2 = await timed.planAppRemoval({
      appIds: [inv.apps.find((a) => a.name === 'Once')!.id],
    });
    now += 16 * 60_000;
    await expect(
      timed.removeApps({ planId: p2.planId, confirmation: p2.confirmation }),
    ).rejects.toMatchObject({ code: 'plan-expired' });
    expect(await exists(path.join(userApps, 'Once.app'))).toBe(true);
  });
});
