import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { RootCheckResult } from '@dsa/contracts';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

/** #63: custom scan roots are validated, de-duplicated and need consent when sensitive. */
let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
  await fs.mkdir(path.join(fx.projects, 'a', 'inner'), { recursive: true });
  await fs.mkdir(path.join(fx.home, 'Documents', 'work'), { recursive: true });
  await write(path.join(fx.home, 'notes.txt'), 'x');
  await fs.symlink(path.join(fx.projects, 'a'), path.join(fx.home, 'link-to-a'));
});
afterEach(async () => fx.cleanup());

const by = (c: RootCheckResult, input: string) => c.roots.find((r) => r.input === input)!;

describe('scan root checks (#63)', () => {
  it('classifies each entry without following links or reading files', async () => {
    const c = RootCheckResult.parse(
      await app.checkScanRoots([
        '~/Projects',
        '~/Projects/a',
        '~/Projects',
        '~/Gone',
        '~/notes.txt',
        '~/link-to-a',
        'relative/path',
        '/usr/lib',
        '/',
        '~',
        '~/Documents/work',
      ]),
    );
    // Home is listed too, so ~/Projects is covered by it.
    expect(by(c, '~/Projects')).toMatchObject({
      status: 'ok',
      sensitivity: 'normal',
      overlap: { kind: 'inside', other: fx.home },
    });
    expect(by(c, '~').overlap).toEqual({ kind: 'contains', other: fx.projects });
    expect(c.roots[2]!.overlap).toEqual({ kind: 'duplicate', other: fx.projects });
    expect(by(c, '~/Projects/a').overlap).toEqual({ kind: 'inside', other: fx.projects });
    expect(by(c, '~/Gone').status).toBe('missing');
    expect(by(c, '~/notes.txt').status).toBe('not-directory');
    expect(by(c, '~/link-to-a').status).toBe('symlink');
    expect(by(c, 'relative/path').status).toBe('invalid');
    expect(by(c, '/usr/lib').status).toBe('blocked');
    expect(by(c, '/').status).toBe('blocked');
    expect(by(c, '~').sensitivity).toBe('broad');
    expect(by(c, '~/Documents/work').sensitivity).toBe('personal');
    expect(c.hasErrors).toBe(true);
    expect(c.needsConfirmation).toBe(true);
    // Home covers every other usable entry.
    expect(c.effective).toEqual([fx.home]);
  });

  it('saves valid roots with overlaps collapsed, keeping missing ones', async () => {
    const s = await app.updateSettings({
      scanRoots: ['~/Projects', '~/Projects/a/inner', '~/Projects/', '~/Gone'],
    });
    expect(s.scanRoots).toEqual([fx.projects, path.join(fx.home, 'Gone')]);
  });

  it('refuses system, link and non-folder roots', async () => {
    for (const bad of ['/usr', '~/link-to-a', '~/notes.txt', '/'])
      await expect(app.updateSettings({ scanRoots: [bad] })).rejects.toMatchObject({
        code: 'invalid-path',
      });
    expect((await app.getSettings()).scanRoots).toEqual([]);
  });

  it('needs explicit confirmation for the home folder or personal folders, once', async () => {
    await expect(app.updateSettings({ scanRoots: ['~/Documents/work'] })).rejects.toMatchObject({
      code: 'confirmation-required',
      status: 409,
    });
    expect((await app.getSettings()).scanRoots).toEqual([]);
    const s = await app.updateSettings({ scanRoots: ['~/Documents/work'] }, { confirmRoots: true });
    expect(s.scanRoots).toEqual([path.join(fx.home, 'Documents', 'work')]);
    // Already approved: saving it again (with another normal root) needs no new consent.
    const s2 = await app.updateSettings({ scanRoots: ['~/Documents/work', '~/Projects'] });
    expect(s2.scanRoots).toHaveLength(2);
    // A new sensitive root does.
    await expect(app.updateSettings({ scanRoots: ['~'] })).rejects.toMatchObject({
      code: 'confirmation-required',
    });
  });

  // Root can list anything, so this runs only as a normal user (CI runners, macOS).
  it.skipIf(process.getuid?.() === 0)('reports folders the OS will not list', async () => {
    const locked = path.join(fx.home, 'locked');
    await fs.mkdir(locked, { mode: 0o000 });
    try {
      const c = await app.checkScanRoots(['~/locked']);
      expect(c.roots[0]!.status).toBe('permission-denied');
      expect(c.hasErrors).toBe(false);
    } finally {
      await fs.chmod(locked, 0o700);
    }
  });

  it('leaves settings that do not touch scan roots unaffected', async () => {
    const s = await app.updateSettings({ theme: 'dark' });
    expect(s.scanRoots).toEqual([]);
  });
});
