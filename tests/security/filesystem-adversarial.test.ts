import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Candidate, CleanupPlan, ScanResult } from '@dsa/contracts';
import { createPlan, executePlan, NATIVE_ADAPTERS, runNativeAdapter } from '@dsa/cleanup';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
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
const run = (plan: CleanupPlan, over: object = {}) =>
  executePlan(
    plan,
    {
      planId: plan.planId,
      planHash: plan.hash,
      dryRun: false,
      acknowledgeHighRisk: true,
      acknowledgePermanent: true,
      ...over,
    },
    {
      platform: fx.platform,
      runner: fakeRunner({}),
      policy: policyFor(fx),
      projectRoots: new Set(scan.projects.map((p) => p.root)),
      executedPlans: new Set(),
    },
  );

describe('symlink attacks', () => {
  it('target replaced by a symlink after approval is skipped and the link target survives', async () => {
    const victim = path.join(fx.root, 'victim');
    await write(path.join(victim, 'precious.txt'), 'keep');
    const target = path.join(fx.projects, 'rusty', 'target');
    const plan = await createPlan({
      scan,
      candidateIds: [id('rusty/target')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    await fs.rm(target, { recursive: true });
    await fs.symlink(victim, target);
    const report = await run(plan);
    expect(report.results[0]!.status).toBe('skipped');
    expect(report.results[0]!.reason).toMatch(/symbolic link/);
    expect(await fs.readFile(path.join(victim, 'precious.txt'), 'utf8')).toBe('keep');
  });

  it('parent directory replaced by a symlink is detected', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('py-tool/.venv')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const project = path.join(fx.projects, 'py-tool');
    const elsewhere = path.join(fx.root, 'elsewhere');
    await fs.rename(project, elsewhere);
    await fs.symlink(elsewhere, project);
    const report = await run(plan);
    expect(report.results[0]!.status).toBe('skipped');
    expect(await exists(path.join(elsewhere, '.venv', 'pyvenv.cfg'))).toBe(true);
  });

  it('same-name replacement directory (different inode) is not deleted', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('mono/.turbo')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const t = path.join(fx.projects, 'mono', '.turbo');
    await fs.rm(t, { recursive: true });
    await write(path.join(t, 'new-user-data'), 'important');
    const report = await run(plan);
    expect(report.results[0]!.status).toBe('skipped');
    expect(report.results[0]!.reason).toMatch(/identity changed|modified/i); // inode numbers may be reused by the filesystem
    expect(await exists(path.join(t, 'new-user-data'))).toBe(true);
  });

  it('symlinks inside a deleted tree are removed as links, not followed', async () => {
    const victim = path.join(fx.root, 'victim2');
    await write(path.join(victim, 'precious.txt'), 'keep');
    await fs.symlink(victim, path.join(fx.projects, 'rusty', 'target', 'evil-link'));
    const fresh = await scanFixture(fx);
    const c = fresh.candidates.find((x) => x.displayName === 'rusty/target')!;
    const plan = await createPlan({
      scan: fresh,
      candidateIds: [c.id],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const report = await executePlan(
      plan,
      {
        planId: plan.planId,
        planHash: plan.hash,
        dryRun: false,
        acknowledgeHighRisk: false,
        acknowledgePermanent: true,
      },
      {
        platform: fx.platform,
        runner: fakeRunner({}),
        policy: policyFor(fx),
        projectRoots: new Set(fresh.projects.map((p) => p.root)),
        executedPlans: new Set(),
      },
    );
    expect(report.results[0]!.status).toBe('succeeded');
    expect(await fs.readFile(path.join(victim, 'precious.txt'), 'utf8')).toBe('keep');
  });
});

describe('scope and tampering', () => {
  it('a tampered plan (path swapped to a protected location) is refused', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const evil = structuredClone(plan) as CleanupPlan;
    (evil.actions[0] as { path: string }).path = path.join(fx.home, '.ssh');
    await expect(run(evil)).rejects.toMatchObject({ code: 'plan-tampered' });
    expect(await exists(path.join(fx.home, '.ssh', 'id_ed25519'))).toBe(true);
  });

  it('re-hashing a tampered plan still cannot escape the policy at execution time', async () => {
    const { computePlanHash } = await import('@dsa/cleanup');
    const plan = await createPlan({
      scan,
      candidateIds: [id('npm cache')],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    for (const evilPath of [
      path.join(fx.home, '.ssh'),
      fx.home,
      path.join(fx.projects, 'web-app'),
      path.join(fx.projects, 'web-app', '.git'),
      path.join(fx.projects, 'web-app', '.env'),
      '/etc',
      path.join(fx.projects, '..', '..', 'outside'),
    ]) {
      const evil = structuredClone(plan) as CleanupPlan;
      (evil.actions[0] as { path: string }).path = evilPath;
      (evil as { hash: string }).hash = computePlanHash(evil);
      const report = await run(evil);
      expect(report.results[0]!.status, evilPath).toBe('skipped');
    }
    expect(await exists(path.join(fx.home, '.ssh', 'id_ed25519'))).toBe(true);
    expect(await exists(path.join(fx.projects, 'web-app', '.env'))).toBe(true);
  });

  it('protected candidates can never be planned', async () => {
    const plan = await createPlan({
      scan,
      candidateIds: scan.candidates.filter((c) => c.risk === 'protected').map((c) => c.id),
      mode: 'permanent',
      policy: policyFor(fx),
    });
    expect(plan.actions).toHaveLength(0);
  });
});

describe('command injection', () => {
  it('only allowlisted adapters run; parameters are validated and passed as argv', async () => {
    const runner = fakeRunner({ ollama: () => ({}), sh: () => ({}) });
    expect((await runNativeAdapter(runner, 'rm-rf', [])).ok).toBe(false);
    expect((await runNativeAdapter(runner, '__proto__', [])).ok).toBe(false);
    expect((await runNativeAdapter(runner, 'ollama-rm', ['llama; rm -rf ~'])).ok).toBe(false);
    expect((await runNativeAdapter(runner, 'ollama-rm', ['--help'])).ok).toBe(false);
    expect((await runNativeAdapter(runner, 'ollama-rm', ['$(id)'])).ok).toBe(false);
    expect((await runNativeAdapter(runner, 'npm-cache-clean', ['extra'])).ok).toBe(false);
    expect(runner.calls).toHaveLength(0);
    expect((await runNativeAdapter(runner, 'ollama-rm', ['llama3.2:latest'])).ok).toBe(true);
    expect(runner.calls).toEqual([{ file: '/fake/bin/ollama', args: ['rm', 'llama3.2:latest'] }]);
  });

  it('missing tools fail without fallback', async () => {
    const r = await runNativeAdapter(fakeRunner({}), 'docker-builder-prune', []);
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/not installed/) });
  });

  it('no adapter removes Docker volumes', () => {
    for (const a of Object.values(NATIVE_ADAPTERS))
      expect(a.args([]).join(' ')).not.toMatch(/volume|system prune|--volumes|-a\b|--all/);
  });
});

describe('beta-disabled native adapters', () => {
  it('createPlan rejects them even if a tampered scan marks them eligible', async () => {
    const native = scan.candidates.find((c) => c.eligible);
    expect(native).toBeDefined();
    const forged: Candidate = {
      ...native!,
      id: 'forged',
      eligible: true,
      cleanup: {
        ...native!.cleanup,
        method: 'native' as const,
        native: {
          adapterId: 'docker-container-prune',
          params: [],
          preview: 'docker container prune --force',
          description: 'Remove all stopped containers',
        },
      },
    };
    const plan = await createPlan({
      scan: { ...scan, candidates: [...scan.candidates, forged] },
      candidateIds: ['forged'],
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(plan.actions).toHaveLength(0);
    expect(plan.rejected[0]!.reason).toMatch(/disabled in this version/);
  });
});
