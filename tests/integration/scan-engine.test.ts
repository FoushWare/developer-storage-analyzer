import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Candidate, ScanResult, type ScanEvent } from '@dsa/contracts';
import { runScan } from '@dsa/core';
import { createSafetyPolicy } from '@dsa/safety';
import { createDefaultRegistry } from '@dsa/scanners';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

let fx: Fixture;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
});
afterEach(async () => fx.cleanup());

const scan = (extra: Partial<Parameters<typeof runScan>[0]> = {}) =>
  runScan({
    registry: createDefaultRegistry(),
    policy: createSafetyPolicy({ platform: fx.platform, allowedRoots: [fx.projects] }),
    platform: fx.platform,
    runner: fakeRunner({}),
    toolVersion: 'test',
    roots: [fx.projects],
    exclusions: fx.platform.defaultExclusions(),
    ...extra,
  });

const byName = (r: ScanResult, name: string) => r.candidates.find((c) => c.displayName === name);

describe('scan engine on a representative fixture', () => {
  it('produces a schema-valid result with real sizes', async () => {
    const r = await scan();
    expect(() => ScanResult.parse(r)).not.toThrow();
    for (const c of r.candidates) expect(() => Candidate.parse(c)).not.toThrow();
    expect(r.status).toBe('completed');
    const nm = byName(r, 'web-app/node_modules')!;
    expect(nm).toBeDefined();
    expect(nm.risk).toBe('low');
    expect(nm.sizes.logicalBytes).toBeGreaterThanOrEqual(250_000);
    expect(nm.sizes.accuracy).toBe('exact');
    expect(nm.selectedByDefault).toBe(true);
  });

  it('detects projects with technologies and package managers without reading sources', async () => {
    const r = await scan();
    const names = r.projects.map((p) => p.name).sort();
    expect(names).toEqual(
      expect.arrayContaining(['web-app', 'next-site', 'mono', 'ui', 'rusty', 'py-tool']),
    );
    const web = r.projects.find((p) => p.name === 'web-app')!;
    expect(web.packageManager).toBe('pnpm');
    expect(web.technologies).toEqual(expect.arrayContaining(['javascript', 'vite', 'typescript']));
    expect(web.hasGit).toBe(true);
    expect(web.dependencyBytes).toBeGreaterThan(0);
  });

  it('applies contextual evidence: lockfile-less node_modules is medium, non-ignored dist is skipped', async () => {
    const r = await scan();
    expect(byName(r, 'next-site/node_modules')!.risk).toBe('medium');
    expect(byName(r, 'next-site/.next')!.risk).toBe('low');
    expect(byName(r, 'next-site/dist')).toBeUndefined();
    expect(byName(r, 'web-app/dist')!.risk).toBe('medium');
    expect(byName(r, 'py-tool/build')).toBeUndefined();
    expect(r.candidates.some((c) => c.path?.includes(`${path.sep}random${path.sep}`))).toBe(false);
  });

  it('never reports source, secrets, git metadata or personal files', async () => {
    const r = await scan();
    for (const c of r.candidates) {
      expect(c.path).not.toMatch(/\.env$|\.git$|\/src$|Documents|\.ssh/);
    }
  });

  it('finds known global caches and classifies risky ones conservatively', async () => {
    const r = await scan();
    expect(byName(r, 'npm cache')!.risk).toBe('low');
    expect(byName(r, 'Xcode DerivedData')!.risk).toBe('low');
    const archives = byName(r, 'Xcode Archives')!;
    expect(archives.risk).toBe('high');
    expect(archives.selectedByDefault).toBe(false);
    expect(byName(r, 'Code workspaceStorage')!.risk).toBe('high');
    const claude = byName(r, 'Claude Code data')!;
    expect(claude.risk).toBe('protected');
    expect(claude.eligible).toBe(false);
    const hf = r.candidates.find((c) => c.displayName.startsWith('Hugging Face model'))!;
    expect(hf.risk).toBe('high');
    expect(hf.selectedByDefault).toBe(false);
  });

  it('handles nested monorepo packages and attributes artifacts to the nearest project', async () => {
    const r = await scan();
    const ui = byName(r, 'ui/node_modules')!;
    expect(ui.project?.name).toBe('ui');
    expect(ui.risk).toBe('low'); // lockfile lives in the workspace root
    expect(ui.regeneration).toContain('workspace root');
    expect(byName(r, 'mono/.turbo')!.project?.name).toBe('mono');
  });

  it('counts hard-linked blocks once and excludes shared blocks from reclaimable', async () => {
    const r = await scan();
    const nm = byName(r, 'web-app/node_modules')!;
    expect(nm.sizes.sharedBytes).toBeGreaterThanOrEqual(64_000);
    expect(nm.sizes.reclaimableBytes!).toBeLessThan(nm.sizes.allocatedBytes! + 1);
    const pnpmStore = byName(r, 'pnpm store');
    // store measured first; node_modules must not count the same inode's blocks again
    const totalAlloc = r.candidates.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
    expect(totalAlloc).toBe(r.totals.allocatedBytes);
    expect(pnpmStore?.risk === 'medium' || pnpmStore === undefined).toBe(true);
  });

  it('does not follow symbolic links', async () => {
    const outside = path.join(fx.root, 'outside');
    await write(path.join(outside, 'package.json'), '{}');
    await write(path.join(outside, 'node_modules', 'big'), 100_000);
    await fs.symlink(outside, path.join(fx.projects, 'linked-project'));
    await fs.symlink(
      path.join(outside, 'node_modules'),
      path.join(fx.projects, 'web-app', 'node_modules', 'escape'),
    );
    const r = await scan();
    expect(r.candidates.some((c) => c.path?.startsWith(outside))).toBe(false);
    expect(r.candidates.some((c) => c.path?.includes('linked-project'))).toBe(false);
  });

  it('streams typed events including candidates and progress', async () => {
    const events: ScanEvent[] = [];
    await scan({ onEvent: (e) => events.push(e) });
    const types = new Set(events.map((e) => e.type));
    for (const t of [
      'scan-started',
      'phase',
      'scanner-started',
      'scanner-finished',
      'progress',
      'candidate',
      'scan-finished',
    ])
      expect(types).toContain(t);
  });

  it('supports cancellation and returns partial results', async () => {
    const ac = new AbortController();
    let seen = 0;
    const r = await scan({
      signal: ac.signal,
      onEvent: (e) => {
        if (e.type === 'candidate' && ++seen === 2) ac.abort();
      },
    });
    expect(r.status).toBe('cancelled');
    expect(r.partial).toBe(true);
    expect(r.candidates.length).toBeGreaterThanOrEqual(2);
  });

  it('reports missing scan roots as warnings rather than failing', async () => {
    const r = await scan({ roots: [path.join(fx.home, 'does-not-exist')] });
    expect(r.status).toBe('completed');
    expect(r.warnings.some((w) => w.code === 'not-found')).toBe(true);
  });

  it('filters by category and marks platform-unsupported scanners', async () => {
    const r = await scan({ categories: ['node'] });
    expect(r.candidates.every((c) => c.category === 'node')).toBe(true);
    const linux = await runScan({
      registry: createDefaultRegistry(),
      policy: createSafetyPolicy({ platform: fx.platform }),
      platform: { ...fx.platform, platform: 'linux' },
      runner: fakeRunner({}),
      toolVersion: 't',
      roots: [],
    });
    expect(linux.scanners.find((s) => s.id === 'xcode')!.status).toBe('unsupported');
  });

  it('reports permission-denied directories as partial (non-root only)', async () => {
    if (process.getuid?.() === 0) return; // root bypasses permissions; exercised by the non-root CI job
    const locked = path.join(fx.projects, 'locked');
    await write(path.join(locked, 'inner', 'f'), 10);
    await fs.chmod(locked, 0o000);
    try {
      const r = await scan();
      expect(r.warnings.some((w) => w.code === 'permission-denied' && w.path === locked)).toBe(
        true,
      );
      expect(r.partial).toBe(true);
    } finally {
      await fs.chmod(locked, 0o755);
    }
  });
});
