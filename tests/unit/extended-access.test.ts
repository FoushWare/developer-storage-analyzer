import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import type { StorageAccessStatus } from '@dsa/contracts';
import { createFixture, fakeRunner, type Fixture } from '../helpers/fixtures.ts';
import { extendedAccessState } from '../../apps/dashboard/src/extendedAccess.ts';

/** Extended Storage Access: read-only access check and switch states (synthetic home). */
let fx: Fixture;
beforeEach(async () => {
  fx = await createFixture();
});
afterEach(async () => {
  await fs.chmod(path.join(fx.home, 'Library/Mail'), 0o755).catch(() => undefined);
  await fx.cleanup();
});
const isRoot = process.getuid?.() === 0;

const status = (access: StorageAccessStatus['access'], supported = true): StorageAccessStatus => ({
  supported,
  access,
  probes: [],
  enabled: false,
  host: { name: 'Terminal', confidence: 'likely', alternatives: [] },
  checkedAt: '2026-12-15T00:00:00.000Z',
});

describe('Extended Storage Access check', () => {
  it('opens protected folders without listing or changing them', async () => {
    await fs.mkdir(path.join(fx.home, '.Trash'), { recursive: true });
    await fs.writeFile(path.join(fx.home, '.Trash/old.mov'), 'x');
    const before = await fs.readdir(path.join(fx.home, '.Trash'));
    const app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
    const r = await app.checkStorageAccess();
    expect(r.supported).toBe(true);
    expect(r.probes.find((p) => p.id === 'trash')?.status).toBe('accessible');
    expect(r.probes.find((p) => p.id === 'mail')?.status).toBe('missing');
    expect(r.access).toBe('granted');
    expect(r.enabled).toBe(false);
    // Probe results carry ids only: no paths or file names.
    expect(JSON.stringify(r.probes)).not.toContain(fx.home);
    expect(await fs.readdir(path.join(fx.home, '.Trash'))).toEqual(before);
  });

  it.skipIf(isRoot)('reports a folder macOS (here: permissions) blocks as denied', async () => {
    await fs.mkdir(path.join(fx.home, '.Trash'), { recursive: true });
    await fs.mkdir(path.join(fx.home, 'Library/Mail'), { recursive: true });
    await fs.chmod(path.join(fx.home, 'Library/Mail'), 0o000);
    const app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
    const r = await app.checkStorageAccess();
    expect(r.probes.find((p) => p.id === 'mail')?.status).toBe('denied');
    expect(r.access).toBe('partial');
  });

  it('is unsupported off macOS', async () => {
    const lin = await createFixture({ platform: 'linux' });
    try {
      const app = new App({ platform: lin.platform, runner: fakeRunner({}), toolVersion: 'test' });
      const r = await app.checkStorageAccess();
      expect(r).toMatchObject({ supported: false, access: 'unsupported', probes: [] });
    } finally {
      await lin.cleanup();
    }
  });
});

describe('Extended Storage Access switch', () => {
  it('shows "on" only when the setting is on and access is confirmed', () => {
    expect(extendedAccessState(null, false, false)).toBe('unavailable');
    expect(extendedAccessState(status('unsupported', false), true, false)).toBe('unavailable');
    expect(extendedAccessState(status('denied'), false, false)).toBe('off');
    // System Settings opened from the dialog, not confirmed yet.
    expect(extendedAccessState(status('denied'), false, true)).toBe('pending');
    // Already allowed by macOS but not turned on here: still off (the user decides).
    expect(extendedAccessState(status('granted'), false, false)).toBe('off');
    expect(extendedAccessState(status('granted'), true, false)).toBe('on');
    expect(extendedAccessState(status('partial'), true, false)).toBe('partial');
    // Turned on, but macOS does not allow it (yet, or it was revoked): pending, never "on".
    expect(extendedAccessState(status('denied'), true, false)).toBe('pending');
  });
});
