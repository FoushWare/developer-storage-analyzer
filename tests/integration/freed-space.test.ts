import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { measurePath, InodeLedger, Limiter } from '@dsa/core';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * M06 (#36): cleanup validation on disposable fixtures. Verifies that only approved
 * items change, that estimated bytes reconcile with what was actually removed, and that
 * disk metrics are labelled as estimates or measurements.
 */

let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
  await app.updateSettings({ scanRoots: [fx.projects] });
});
afterEach(async () => fx.cleanup());

/** Content hash of every regular file under `root`, keyed by relative path (links recorded, not followed). */
async function snapshot(root: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const walk = async (dir: string) => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) out.set(path.relative(root, p), `link:${await fs.readlink(p)}`);
      else if (e.isDirectory()) await walk(p);
      else if (e.isFile())
        out.set(
          path.relative(root, p),
          crypto
            .createHash('sha256')
            .update(await fs.readFile(p))
            .digest('hex'),
        );
    }
  };
  await walk(root);
  return out;
}

async function scanAndPlan(names: string[], mode: 'trash' | 'permanent') {
  const { done } = await app.startScan({ roots: [fx.projects] });
  const scan = await done;
  const ids = names.map((n) => {
    const c = scan.candidates.find((x) => x.displayName === n);
    if (!c) throw new Error(`missing ${n}`);
    return c.id;
  });
  const plan = await app.createPlan({ scanId: scan.scanId, candidateIds: ids, mode });
  return { scan, plan };
}

describe('cleanup validation on fixtures', () => {
  it('dry run changes nothing anywhere in the fixture', async () => {
    const before = await snapshot(fx.root);
    const { plan } = await scanAndPlan(['web-app/node_modules', 'rusty/target'], 'permanent');
    const report = await app.executePlan({
      planId: plan.planId,
      planHash: plan.hash,
      dryRun: true,
      acknowledgeHighRisk: true,
      acknowledgePermanent: true,
    });
    expect(report.status).toBe('dry-run');
    expect(report.disk).toBeNull();
    const after = await snapshot(fx.root);
    // only the app's own data dir may change (settings/history)
    const strip = (m: Map<string, string>) =>
      [...m].filter(([k]) => !k.startsWith('data' + path.sep));
    expect(strip(after)).toEqual(strip(before));
  });

  it('permanent deletion changes only approved paths and reconciles estimated bytes', async () => {
    const targets = ['rusty/target', 'next-site/.next'];
    const { scan, plan } = await scanAndPlan(targets, 'permanent');
    const paths = targets.map((t) => scan.candidates.find((c) => c.displayName === t)!.path!);
    // independent measurement of what should be freed
    const ledger = new InodeLedger();
    let independent = 0;
    for (const p of paths)
      independent +=
        (
          await measurePath(p, {
            limiter: new Limiter(4),
            ledger,
            signal: new AbortController().signal,
          })
        ).reclaimableBytes ?? 0;
    const before = await snapshot(fx.root);
    const report = await app.executePlan({
      planId: plan.planId,
      planHash: plan.hash,
      dryRun: false,
      acknowledgeHighRisk: true,
      acknowledgePermanent: true,
    });
    expect(report.status).toBe('completed');
    expect(report.estimatedSucceededBytes).toBe(independent);
    expect(report.breakdown).toEqual({
      movedToTrashBytes: 0,
      deletedBytes: independent,
      toolCleanedBytes: 0,
    });
    expect(report.disk).not.toBeNull();
    expect(report.caveats.join(' ')).toMatch(/measured recovery is the change in free disk space/i);
    const after = await snapshot(fx.root);
    for (const [k, v] of before) {
      const removed = paths.some((p) => path.join(fx.root, k).startsWith(p + path.sep));
      if (removed) expect(after.has(k), k).toBe(false);
      else if (!k.startsWith('data' + path.sep)) expect(after.get(k), k).toBe(v);
    }
  });

  it('Trash mode keeps every file (moved, byte-identical) and says space is not yet freed', async () => {
    const { scan, plan } = await scanAndPlan(['web-app/node_modules'], 'trash');
    const src = scan.candidates.find((c) => c.displayName === 'web-app/node_modules')!.path!;
    const before = await snapshot(src);
    const report = await app.executePlan({
      planId: plan.planId,
      planHash: plan.hash,
      dryRun: false,
      acknowledgeHighRisk: false,
      acknowledgePermanent: false,
    });
    expect(report.results[0]!.status).toBe('succeeded');
    const moved = await snapshot(report.results[0]!.trashedTo!);
    expect(moved).toEqual(before);
    expect(report.caveats[0]).toMatch(/Trash: space is released only after you empty the Trash/);
    // Trash moves are never reported as freed space
    expect(report.breakdown.movedToTrashBytes).toBe(report.estimatedSucceededBytes);
    expect(report.breakdown.deletedBytes + report.breakdown.toolCleanedBytes).toBe(0);
    const history = await app.getHistory();
    expect(history.cleanups.at(-1)!.breakdown.movedToTrashBytes).toBe(
      report.breakdown.movedToTrashBytes,
    );
  });

  it('failed native commands are never counted as freed', async () => {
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
    const { done } = await failing.startScan({ roots: [fx.projects] });
    const scan = await done;
    const npm = scan.candidates.find(
      (c) => c.cleanup.method === 'native' && c.scannerId === 'node-caches',
    );
    expect(npm).toBeDefined();
    const plan = await failing.createPlan({
      scanId: scan.scanId,
      candidateIds: [npm!.id],
      mode: 'trash',
    });
    const report = await failing.executePlan({
      planId: plan.planId,
      planHash: plan.hash,
      dryRun: false,
      acknowledgeHighRisk: true,
      acknowledgePermanent: false,
    });
    expect(report.results[0]!.status).toBe('failed');
    expect(report.estimatedSucceededBytes).toBe(0);
    expect(report.status).toBe('failed');
  });
});
