import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CleanupPlan, ExecutionReport, type ScanResult } from '@dsa/contracts';
import { ApprovalError, createPlan, executePlan } from '@dsa/cleanup';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';
import { policyFor, scanFixture } from '../helpers/scan.ts';

let fx: Fixture;
let scan: ScanResult;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  scan = await scanFixture(fx);
});
afterEach(async () => fx.cleanup());

const id = (name: string) => scan.candidates.find((c) => c.displayName === name)!.id;
const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );
const deps = (extra: Partial<Parameters<typeof executePlan>[2]> = {}) => ({
  platform: fx.platform,
  runner: fakeRunner({}),
  policy: policyFor(fx),
  projectRoots: new Set(scan.projects.map((p) => p.root)),
  executedPlans: new Set<string>(),
  ...extra,
});
const approve = (plan: CleanupPlan, over: object = {}) => ({
  planId: plan.planId,
  planHash: plan.hash,
  dryRun: false,
  acknowledgeHighRisk: false,
  acknowledgePermanent: false,
  ...over,
});

describe('cleanup plans', () => {
  it('creates an immutable, hashed plan only from explicit selections', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('web-app/node_modules')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(() => CleanupPlan.parse(plan)).not.toThrow();
    expect(plan.actions).toHaveLength(1);
    expect(plan.actions[0]!.method).toBe('trash');
    expect(plan.actions[0]!.fingerprint).not.toBeNull();
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.actions[0])).toBe(true);
    expect(() => {
      (plan.actions as unknown as unknown[]).push({});
    }).toThrow();
  });

  it('refuses a generic target containing an inventory-only project', async () => {
    const root = path.join(fx.projects, 'web-app', 'node_modules', 'nested');
    scan.inventory = { checkouts: [{ root }] } as unknown as NonNullable<ScanResult['inventory']>;
    const plan = await createPlan({
      scan,
      candidateIds: [id('web-app/node_modules')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(plan.actions).toHaveLength(0);
    expect(plan.rejected).toHaveLength(1);
  });
  it('rejects protected, unknown, duplicate and nested selections with reasons', async () => {
    const claude = id('Claude Code data');
    const plan = await createPlan({
      scan,
      candidateIds: [claude, 'ffffffffffffffff', id('npm cache'), id('npm cache')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(plan.actions.map((a) => a.displayName)).toEqual(['npm cache']);
    const reasons = Object.fromEntries(plan.rejected.map((r) => [r.candidateId, r.reason]));
    expect(reasons[claude]).toMatch(/Not eligible/);
    expect(reasons['ffffffffffffffff']).toMatch(/Not part/);
    expect(plan.rejected.some((r) => r.reason === 'Duplicate selection')).toBe(true);
  });

  it('flags high-risk and permanent plans as needing acknowledgement', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('Xcode Archives')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    expect(plan.requiresHighRiskAcknowledgement).toBe(true);
    expect(plan.requiresPermanentAcknowledgement).toBe(true);
    await expect(executePlan(plan, approve(plan), deps())).rejects.toMatchObject({
      code: 'high-risk-ack-required',
    });
    await expect(
      executePlan(plan, approve(plan, { acknowledgeHighRisk: true }), deps()),
    ).rejects.toMatchObject({ code: 'permanent-ack-required' });
  });
});

describe('plan execution', () => {
  it('dry-run validates but changes nothing', async () => {
    const target = path.join(fx.projects, 'web-app', 'node_modules');
    const plan = await createPlan({
      scan,
      candidateIds: [id('web-app/node_modules'), id('Xcode Archives')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const report = await executePlan(plan, approve(plan, { dryRun: true }), deps());
    expect(() => ExecutionReport.parse(report)).not.toThrow();
    expect(report.status).toBe('dry-run');
    expect(report.results.every((r) => r.status === 'dry-run')).toBe(true);
    expect(await exists(target)).toBe(true);
    expect(report.disk).toBeNull();
  });

  it('moves approved items to the Trash and reports measured disk change separately', async () => {
    const target = path.join(fx.projects, 'web-app', 'node_modules');
    const plan = await createPlan({
      scan,
      candidateIds: [id('web-app/node_modules')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const report = await executePlan(plan, approve(plan), deps());
    expect(report.status).toBe('completed');
    expect(await exists(target)).toBe(false);
    const trashed = report.results[0]!.trashedTo!;
    expect(trashed.startsWith(fx.platform.trashDir!)).toBe(true);
    expect(await exists(path.join(trashed, 'react', 'index.js'))).toBe(true);
    expect(await exists(path.join(fx.projects, 'web-app', 'src', 'main.ts'))).toBe(true);
    expect(report.caveats[0]).toMatch(/Trash/);
    expect(report.disk).not.toBeNull();
    expect(report.disk!.measuredRecoveredBytes).toBe(
      report.disk!.freeAfterBytes - report.disk!.freeBeforeBytes,
    );
  });

  it('permanently deletes only with acknowledgement and leaves siblings intact', async () => {
    const target = path.join(fx.projects, 'rusty', 'target');
    const plan = await createPlan({
      scan,
      candidateIds: [id('rusty/target')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const report = await executePlan(plan, approve(plan, { acknowledgePermanent: true }), deps());
    expect(report.results[0]!.status).toBe('succeeded');
    expect(await exists(target)).toBe(false);
    expect(await exists(path.join(fx.projects, 'rusty', 'Cargo.toml'))).toBe(true);
    expect(
      (await fs.readdir(path.join(fx.projects, 'rusty'))).some((n) =>
        n.startsWith('.dsa-deleting'),
      ),
    ).toBe(false);
  });

  it('refuses to execute the same plan twice', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const d = deps();
    await executePlan(plan, approve(plan), d);
    await expect(executePlan(plan, approve(plan), d)).rejects.toMatchObject({
      code: 'plan-already-executed',
    });
  });

  it('rejects expired plans and wrong hashes', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'trash',
      policy: policyFor(fx),
      now: new Date(Date.now() - 60 * 60 * 1000),
    });
    await expect(executePlan(plan, approve(plan), deps())).rejects.toMatchObject({
      code: 'plan-expired',
    });
    const fresh = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    await expect(
      executePlan(fresh, approve(fresh, { planHash: 'x' }), deps()),
    ).rejects.toBeInstanceOf(ApprovalError);
  });

  it('skips targets modified after approval', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const target = path.join(fx.home, '.npm', '_cacache');
    const future = new Date(Date.now() + 5000);
    await fs.utimes(target, future, future);
    const report = await executePlan(plan, approve(plan), deps());
    expect(report.results[0]!.status).toBe('skipped');
    expect(report.results[0]!.reason).toMatch(/modified/);
    expect(report.status).toBe('failed');
    expect(await exists(target)).toBe(true);
  });

  it('runs native adapters through the allowlist without a shell', async () => {
    const npmScan = await scanFixture(fx, fakeRunner({ npm: () => ({}) }));
    const c = npmScan.candidates.find((x) => x.displayName === 'npm cache')!;
    expect(c.cleanup.method).toBe('native');
    const plan = await createPlan({
      scan: npmScan,
      candidateIds: [c.id],
      mode: 'trash',
      policy: policyFor(fx),
    });
    // The fixture home is isolated, so npm is first asked where its cache is.
    const runner = fakeRunner({
      npm: (a) => (a[0] === 'config' ? { stdout: path.join(fx.home, '.npm') } : {}),
    });
    const report = await executePlan(plan, approve(plan), deps({ runner }));
    expect(report.results[0]!.status).toBe('succeeded');
    expect(runner.calls).toEqual([
      { file: '/fake/bin/npm', args: ['config', 'get', 'cache'] },
      { file: '/fake/bin/npm', args: ['cache', 'clean', '--force'] },
    ]);
    expect(runner.envs[1]).toMatchObject({
      HOME: fx.home,
      npm_config_cache: path.join(fx.home, '.npm'),
    });
  });

  it('reports native failures per action without retrying', async () => {
    const npmScan = await scanFixture(fx, fakeRunner({ npm: () => ({}) }));
    const c = npmScan.candidates.find((x) => x.displayName === 'npm cache')!;
    const plan = await createPlan({
      scan: npmScan,
      candidateIds: [c.id],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const runner = fakeRunner({
      npm: (a) =>
        a[0] === 'config'
          ? { stdout: path.join(fx.home, '.npm') }
          : { exitCode: 1, stderr: 'EACCES' },
    });
    const report = await executePlan(plan, approve(plan), deps({ runner }));
    expect(report.results[0]!.status).toBe('failed');
    expect(runner.calls.filter((c) => c.args[0] === 'cache')).toHaveLength(1);
  });

  it('marks remaining actions cancelled when aborted', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache'), id('Yarn cache')],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const ac = new AbortController();
    const report = await executePlan(
      plan,
      approve(plan),
      deps({ signal: ac.signal, onEvent: (e) => e.type === 'action-finished' && ac.abort() }),
    );
    expect(report.status).toBe('cancelled');
    expect(report.results.map((r) => r.status)).toEqual(['succeeded', 'cancelled']);
  });
});
