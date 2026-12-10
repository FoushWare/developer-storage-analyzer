import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { BrowseResult } from '@dsa/contracts';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * Storage Explorer file browser: read-only listing of regular and hidden entries
 * inside approved roots, with sizes, types, dates, candidate links and restricted
 * states. Browsing never changes the scan or cleanup eligibility.
 */

let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  await write(path.join(fx.projects, 'web-app', '.env'), 'SECRET=1');
  await write(path.join(fx.projects, 'web-app', 'src', 'index.ts'), 'export {}');
  await write(path.join(fx.home, 'Documents', 'private.txt'), 'personal');
  await write(path.join(fx.home, '.ssh', 'config'), 'Host x');
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
  await (
    await app.startScan({ roots: [fx.projects] })
  ).done;
});
afterEach(async () => fx.cleanup());

const names = (r: BrowseResult) => r.entries.map((e) => e.name).sort();

describe('file explorer', () => {
  it('starts in the first scan root and lists folders with breadcrumbs', async () => {
    const r = await app.browse(undefined, false);
    expect(() => BrowseResult.parse(r)).not.toThrow();
    expect(r.path).toBe(fx.projects);
    expect(r.error).toBeNull();
    expect(names(r)).toContain('web-app');
    expect(r.breadcrumbs.at(-1)!.path).toBe(fx.projects);
    expect(r.roots).toContain(fx.home);
  });

  it('hides dotfiles unless asked, and reports how many are hidden', async () => {
    const dir = path.join(fx.projects, 'web-app');
    const hidden = await app.browse(dir, false);
    expect(names(hidden)).not.toContain('.env');
    expect(hidden.hiddenCount).toBeGreaterThan(0);
    const shown = await app.browse(dir, true);
    const env = shown.entries.find((e) => e.name === '.env')!;
    expect(env).toMatchObject({ hidden: true, kind: 'file', type: 'Dotfile', candidate: null });
    expect(env.sizeBytes).toBeGreaterThan(0);
  });

  it('gives sizes, types, dates and links to verified candidates', async () => {
    const r = await app.browse(path.join(fx.projects, 'web-app'), true);
    const nm = r.entries.find((e) => e.name === 'node_modules')!;
    expect(nm.kind).toBe('directory');
    expect(nm.candidate).toMatchObject({ eligible: true, risk: 'low' });
    expect(nm.sizeSource).toBe('scan');
    expect(nm.sizeBytes).toBeGreaterThan(0);
    const pkg = r.entries.find((e) => e.name === 'package.json')!;
    expect(pkg).toMatchObject({ type: 'JSON', sizeSource: 'stat', candidate: null });
    expect(pkg.modifiedAt).not.toBeNull();
    const src = r.entries.find((e) => e.name === 'src')!;
    expect(src).toMatchObject({ browsable: true, candidate: null, sizeBytes: null });
    const parent = await app.browse(fx.projects, false);
    expect(parent.entries.find((e) => e.name === 'web-app')!.candidatesInside).toBeGreaterThan(0);
  });

  it('navigates to the parent only while inside an allowed root', async () => {
    const r = await app.browse(path.join(fx.projects, 'web-app'), false);
    expect(r.parent).toBe(fx.projects);
    const top = await app.browse(fx.home, false);
    expect(top.parent).toBeNull();
    expect(top.breadcrumbs).toHaveLength(1);
  });

  it('refuses paths outside the approved roots and traversal tricks', async () => {
    await expect(app.browse('/etc', false)).rejects.toMatchObject({ code: 'outside-roots' });
    await expect(app.browse(os.tmpdir(), false)).rejects.toMatchObject({ code: 'outside-roots' });
    await expect(app.browse(`${fx.projects}/../../..`, false)).rejects.toMatchObject({
      code: 'invalid-path',
    });
    await expect(app.browse('relative/path', false)).rejects.toMatchObject({
      code: 'invalid-path',
    });
  });

  it('never opens credential stores or privacy-protected folders, but lists them', async () => {
    const home = await app.browse(fx.home, true);
    const docs = home.entries.find((e) => e.name === 'Documents')!;
    expect(docs).toMatchObject({ browsable: false, restriction: 'privacy-excluded' });
    const ssh = home.entries.find((e) => e.name === '.ssh')!;
    expect(ssh).toMatchObject({ browsable: false, restriction: 'protected' });
    await expect(app.browse(path.join(fx.home, 'Documents'), true)).rejects.toMatchObject({
      code: 'restricted',
    });
    await expect(app.browse(path.join(fx.home, '.ssh'), true)).rejects.toMatchObject({
      code: 'restricted',
    });
  });

  it('shows symbolic links without following them', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-outside-'));
    await write(path.join(outside, 'secret.txt'), 'x');
    const link = path.join(fx.projects, 'escape');
    await fs.symlink(outside, link);
    try {
      const r = await app.browse(fx.projects, false);
      const e = r.entries.find((x) => x.name === 'escape')!;
      expect(e).toMatchObject({ kind: 'symlink', browsable: false, restriction: 'symlink' });
      expect(e.linkTarget).toBe(outside);
      await expect(app.browse(link, false)).rejects.toMatchObject({ code: 'restricted' });
      await expect(app.browse(path.join(link, 'deeper'), false)).rejects.toMatchObject({
        code: 'restricted',
      });
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it.skipIf(process.getuid?.() === 0)('reports permission-denied folders', async () => {
    const locked = path.join(fx.projects, 'locked');
    await write(path.join(locked, 'a.txt'), 'x');
    await fs.chmod(locked, 0o000);
    try {
      const r = await app.browse(fx.projects, false);
      expect(r.entries.find((e) => e.name === 'locked')).toMatchObject({
        browsable: false,
        restriction: 'permission-denied',
      });
      const inside = await app.browse(locked, false);
      expect(inside.error).toBe('permission-denied');
      expect(inside.entries).toEqual([]);
    } finally {
      await fs.chmod(locked, 0o755);
    }
  });

  it('measures a folder on demand without following links', async () => {
    const m = await app.measure(path.join(fx.projects, 'web-app'));
    expect(m.allocatedBytes).toBeGreaterThan(0);
    expect(m.fileCount).toBeGreaterThan(0);
    await expect(app.measure('/etc')).rejects.toMatchObject({ code: 'outside-roots' });
  });

  it('browsing never changes the scan or eligibility', async () => {
    const before = JSON.stringify(await app.getLastScan());
    await app.browse(fx.projects, true);
    await app.browse(path.join(fx.projects, 'web-app'), true);
    await app.measure(path.join(fx.projects, 'web-app'));
    expect(JSON.stringify(await app.getLastScan())).toBe(before);
    // A visible regular file is never a cleanup candidate.
    const scan = (await app.getLastScan())!;
    expect(scan.candidates.some((c) => c.path?.endsWith(path.join('src', 'index.ts')))).toBe(false);
  });

  it('allows Reveal only for paths the explorer may open', async () => {
    expect(await app.isRevealablePath(path.join(fx.projects, 'web-app', 'package.json'))).toBe(
      true,
    );
    expect(await app.isRevealablePath('/etc/passwd')).toBe(false);
    expect(await app.isRevealablePath(path.join(fx.home, '.ssh', 'config'))).toBe(false);
    expect(await app.isRevealablePath(path.join(fx.home, 'Documents', 'private.txt'))).toBe(false);
  });
});
