import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPlan, executePlan } from '@dsa/cleanup';
import { createPlatformAdapter } from '@dsa/core';
import { verifyTarget, fingerprint } from '@dsa/safety';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';
import { policyFor, scanFixture } from '../helpers/scan.ts';

// #66 stage 1: Windows is experimental and read-only. Scans and reports work; every
// candidate is report-only, and the guard and the executor refuse every action.
// (Runs on Linux and macOS with the win32 adapter; the Windows CI job runs it natively.)

let fx: Fixture;
afterEach(async () => fx?.cleanup());

describe('Windows support, stage 1 (#66)', () => {
  it('describes Windows as experimental with cleanup off and no Trash', () => {
    const p = createPlatformAdapter({ platform: 'win32', homeDir: path.resolve('/tmp/win-home') });
    expect(p).toMatchObject({
      supportLevel: 'experimental',
      cleanupSupported: false,
      trashDir: null,
    });
    const prot = p.protectedPaths();
    expect(prot).toContain(p.homeDir);
    expect(prot).toContain(path.join(p.homeDir, 'AppData', 'Local'));
    expect(prot).toContain(path.join(p.homeDir, 'OneDrive'));
    expect(p.defaultExclusions()).toContain(path.join(p.homeDir, 'AppData'));
    for (const other of ['darwin', 'linux'] as const)
      expect(createPlatformAdapter({ platform: other }).cleanupSupported).toBe(true);
  });

  it('scans projects, package caches and opted-in browser caches, all report-only', async () => {
    fx = await createFixture({ platform: 'win32' });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    await write(path.join(fx.projects, 'web', 'package.json'), '{}');
    await write(path.join(fx.projects, 'web', 'package-lock.json'), '{}');
    await write(path.join(fx.projects, 'web', 'node_modules', 'x', 'index.js'), 4096);
    await write(h('AppData', 'Local', 'npm-cache', '_cacache', 'index-v5', 'x'), 4096);
    await write(
      h('AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Cache', 'Cache_Data', 'f'),
      4096,
    );
    await write(h('AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Cookies'), 10);

    const { runScan } = await import('@dsa/core');
    const { createSafetyPolicy } = await import('@dsa/safety');
    const { createDefaultRegistry } = await import('@dsa/scanners');
    const r = await runScan({
      registry: createDefaultRegistry(),
      policy: createSafetyPolicy(policyFor(fx)),
      platform: fx.platform,
      runner: fakeRunner({}),
      toolVersion: 'test',
      roots: [fx.projects],
      exclusions: fx.platform.defaultExclusions(),
      enabledScanners: ['browser-caches'],
    });
    const rel = r.candidates.map((c) => path.relative(fx.home, c.path ?? '')).sort();
    expect(rel).toEqual(
      [
        path.join('AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Cache'),
        path.join('AppData', 'Local', 'npm-cache', '_cacache'),
        path.join('Projects', 'web', 'node_modules'),
      ].sort(),
    );
    for (const c of r.candidates) {
      expect(c.eligible).toBe(false);
      expect(c.selectedByDefault).toBe(false);
      expect(c.recommendation.recommended).toBe(false);
      expect(c.safetyNotes.join(' ')).toMatch(/Report only: cleanup is not available on Windows/);
    }
    // macOS-only scanners say so instead of failing.
    expect(r.scanners.find((s) => s.id === 'xcode')?.status).toBe('unsupported');
  });

  it('refuses every action in the guard and the executor, even a plan made elsewhere', async () => {
    fx = await createFixture({ platform: 'darwin' });
    await populateStandardFixture(fx);
    const scan = await scanFixture(fx);
    const target = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!;
    const npm = scan.candidates.find((c) => c.displayName === 'npm cache')!;
    const plan = await createPlan({
      scan,
      candidateIds: [target.id, npm.id],
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(plan.actions).toHaveLength(2);

    const win = { ...fx.platform, platform: 'win32' as const, cleanupSupported: false };
    const verdict = await verifyTarget(target.path!, await fingerprint(target.path!), {
      ...policyFor(fx),
      platform: win,
    });
    expect(verdict).toMatchObject({ ok: false, reason: expect.stringMatching(/not available/) });

    const runner = fakeRunner({ npm: () => ({ stdout: '' }) });
    const report = await executePlan(
      plan,
      {
        planId: plan.planId,
        planHash: plan.hash,
        dryRun: false,
        acknowledgeHighRisk: false,
        acknowledgePermanent: false,
      },
      {
        platform: win,
        runner,
        policy: { ...policyFor(fx), platform: win },
        projectRoots: new Set(scan.projects.map((p) => p.root)),
        executedPlans: new Set<string>(),
      },
    );
    expect(report.results.map((x) => x.status)).toEqual(['skipped', 'skipped']);
    expect(runner.calls.filter((c) => !c.file.endsWith('/ps'))).toEqual([]);
    expect(await fs.readdir(target.path!)).not.toHaveLength(0);
  });
});
