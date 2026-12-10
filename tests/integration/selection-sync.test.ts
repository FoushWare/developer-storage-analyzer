import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { reconcileScanAfterCleanup } from '@dsa/core';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * Finding F3: after a cleanup, the cleaned items must leave the scan (and so the
 * selection, totals, project summaries and badges), while failed, skipped and
 * cancelled items stay. Dry runs change nothing.
 */

let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
});
afterEach(async () => fx.cleanup());

async function scanNow() {
  const { done } = await app.startScan({ roots: [fx.projects] });
  return done;
}

const approve = (plan: { planId: string; hash: string }, over: object = {}) => ({
  planId: plan.planId,
  planHash: plan.hash,
  dryRun: false,
  acknowledgeHighRisk: true,
  acknowledgePermanent: false,
  ...over,
});

describe('scan state after cleanup (F3)', () => {
  it('removes succeeded items, keeps skipped ones, and recomputes totals and projects', async () => {
    const scan = await scanNow();
    const nm = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!;
    const other = scan.candidates.find(
      (c) => c.eligible && c.path && c.id !== nm.id && c.project && c.risk === 'low',
    )!;
    expect(other).toBeDefined();
    const plan = await app.createPlan({
      scanId: scan.scanId,
      candidateIds: [nm.id, other.id],
      mode: 'permanent',
    });
    // Change the second target after planning so revalidation skips it.
    await fs.writeFile(path.join(other.path!, 'touched-after-plan'), 'x');
    const report = await app.executePlan(approve(plan, { acknowledgePermanent: true }));
    const status = Object.fromEntries(report.results.map((r) => [r.candidateId, r.status]));
    expect(status[nm.id]).toBe('succeeded');
    expect(status[other.id]).toBe('skipped');
    expect(report.status).toBe('partial');

    const after = (await app.getLastScan())!;
    expect(after.scanId).toBe(scan.scanId);
    expect(after.candidates.some((c) => c.id === nm.id)).toBe(false);
    expect(after.candidates.some((c) => c.id === other.id)).toBe(true);
    expect(after.totals.candidateCount).toBe(scan.totals.candidateCount - 1);
    expect(after.totals.reclaimableBytes).toBe(
      scan.totals.reclaimableBytes - (nm.sizes.reclaimableBytes ?? 0),
    );
    const projBefore = scan.projects.find((p) => p.root === nm.project!.root)!;
    const projAfter = after.projects.find((p) => p.root === nm.project!.root)!;
    expect(projAfter.candidateIds).not.toContain(nm.id);
    expect(projAfter.dependencyBytes).toBe(
      projBefore.dependencyBytes - (nm.sizes.allocatedBytes ?? 0),
    );
    // History records the per-status counts.
    const h = await app.getHistory();
    const entry = h.cleanups.at(-1)!;
    expect(entry).toMatchObject({ succeeded: 1, skipped: 1, failed: 0, status: 'partial' });
    // The executed plan cannot run again.
    await expect(app.executePlan(approve(plan, { acknowledgePermanent: true }))).rejects.toThrow();
  });

  it('dry runs leave the scan untouched', async () => {
    const scan = await scanNow();
    const nm = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!;
    const plan = await app.createPlan({
      scanId: scan.scanId,
      candidateIds: [nm.id],
      mode: 'trash',
    });
    await app.executePlan(approve(plan, { dryRun: true }));
    const after = (await app.getLastScan())!;
    expect(after.candidates).toHaveLength(scan.candidates.length);
    expect(after.totals).toEqual(scan.totals);
  });

  it('failed native actions stay in the scan', async () => {
    const failing = new App({
      platform: fx.platform,
      runner: fakeRunner({
        npm: (a) =>
          a[0] === 'config'
            ? { stdout: path.join(fx.home, '.npm') }
            : { exitCode: 1, stderr: 'boom' },
      }),
      toolVersion: 'test',
    });
    const scan = await (await failing.startScan({ roots: [fx.projects] })).done;
    const npm = scan.candidates.find((c) => c.cleanup.method === 'native')!;
    const plan = await failing.createPlan({
      scanId: scan.scanId,
      candidateIds: [npm.id],
      mode: 'trash',
    });
    const r = await failing.executePlan(approve(plan));
    expect(r.results[0]!.status).toBe('failed');
    expect((await failing.getLastScan())!.candidates.some((c) => c.id === npm.id)).toBe(true);
  });

  it('reconcile is a no-op when nothing succeeded', async () => {
    const scan = await scanNow();
    expect(reconcileScanAfterCleanup(scan, new Set(['0000000000000000']))).toBe(scan);
  });

  it('cleaned state survives a restart (persisted scan)', async () => {
    const scan = await scanNow();
    const nm = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!;
    const plan = await app.createPlan({
      scanId: scan.scanId,
      candidateIds: [nm.id],
      mode: 'trash',
    });
    await app.executePlan(approve(plan));
    const fresh = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
    const persisted = (await fresh.getLastScan())!;
    expect(persisted.candidates.some((c) => c.id === nm.id)).toBe(false);
  });
});
