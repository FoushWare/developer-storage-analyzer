import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CleanupPlan, ScanResult } from '@dsa/contracts';
import { createPlan, executePlan } from '@dsa/cleanup';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';
import { policyFor, scanFixture } from '../helpers/scan.ts';

/**
 * M06 (#33) filesystem regression suite: odd names, hard links, races, permission
 * failures, loops and collisions. Every test runs in a temp fixture.
 */

let fx: Fixture;
beforeEach(async () => {
  fx = await createFixture();
});
afterEach(async () => {
  // restore permissions so cleanup can remove everything
  await fs.chmod(path.join(fx.projects), 0o755).catch(() => undefined);
  await fx.cleanup();
});

const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

async function nodeProject(dir: string, depBytes = 20_000) {
  await write(path.join(dir, 'package.json'), '{}');
  await write(path.join(dir, 'package-lock.json'), '{}');
  await write(path.join(dir, 'src', 'index.js'), 'source');
  await write(path.join(dir, 'node_modules', 'dep', 'index.js'), depBytes);
}

function execute(scan: ScanResult, plan: CleanupPlan, over: object = {}) {
  return executePlan(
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
}

const nm = (scan: ScanResult, project: string) =>
  scan.candidates.find((c) => c.path === path.join(fx.projects, project, 'node_modules'));

describe('unusual names', () => {
  const names = [
    'café-nfc'.normalize('NFC'),
    'café-nfd'.normalize('NFD'),
    'emoji-📦-app',
    'line\nbreak',
    'tab\tand space',
    'quote\'"$(touch pwned)',
    '-dash-start',
  ];

  it('scans and trashes node_modules in projects with Unicode, newlines and shell metacharacters', async () => {
    for (const n of names) await nodeProject(path.join(fx.projects, n));
    const scan = await scanFixture(fx);
    for (const n of names) expect(nm(scan, n), n).toBeDefined();
    const plan = await createPlan({
      scan,
      candidateIds: names.map((n) => nm(scan, n)!.id),
      mode: 'trash',
      policy: policyFor(fx),
    });
    expect(plan.actions).toHaveLength(names.length);
    const report = await execute(scan, plan);
    expect(report.results.every((r) => r.status === 'succeeded')).toBe(true);
    for (const n of names) {
      expect(await exists(path.join(fx.projects, n, 'node_modules'))).toBe(false);
      expect(await exists(path.join(fx.projects, n, 'src', 'index.js'))).toBe(true);
      expect(await exists(path.join(fx.projects, n, 'package-lock.json'))).toBe(true);
    }
    expect(await exists(path.join(process.cwd(), 'pwned'))).toBe(false);
    expect(await exists(path.join(fx.projects, 'pwned'))).toBe(false);
  });

  it('trash name collisions never overwrite earlier trashed items', async () => {
    await nodeProject(path.join(fx.projects, 'a'));
    await nodeProject(path.join(fx.projects, 'b'));
    await write(path.join(fx.home, '.Trash', 'node_modules', 'keep.txt'), 'already in trash');
    const scan = await scanFixture(fx);
    const plan = await createPlan({
      scan,
      candidateIds: [nm(scan, 'a')!.id, nm(scan, 'b')!.id],
      mode: 'trash',
      policy: policyFor(fx),
    });
    const report = await execute(scan, plan);
    const dests = report.results.map((r) => r.trashedTo);
    expect(new Set(dests).size).toBe(2);
    expect(dests).not.toContain(path.join(fx.home, '.Trash', 'node_modules'));
    expect(
      await fs.readFile(path.join(fx.home, '.Trash', 'node_modules', 'keep.txt'), 'utf8'),
    ).toBe('already in trash');
  });
});

describe('hard links and double counting', () => {
  it('a file hard-linked into two candidates is counted once and never as reclaimable', async () => {
    await nodeProject(path.join(fx.projects, 'one'), 1000);
    await nodeProject(path.join(fx.projects, 'two'), 1000);
    const shared = path.join(fx.projects, 'one', 'node_modules', 'big.bin');
    await write(shared, 400_000);
    await fs.link(shared, path.join(fx.projects, 'two', 'node_modules', 'big.bin'));
    const scan = await scanFixture(fx);
    const one = nm(scan, 'one')!;
    const two = nm(scan, 'two')!;
    const st = await fs.stat(shared);
    const sharedAlloc = st.blocks * 512;
    // allocated bytes of the shared inode appear in at most one candidate
    const totalAlloc = (one.sizes.allocatedBytes ?? 0) + (two.sizes.allocatedBytes ?? 0);
    expect(totalAlloc).toBeLessThan(2 * sharedAlloc);
    // and are never claimed as reclaimable (deleting one link frees nothing)
    expect((one.sizes.reclaimableBytes ?? 0) + (two.sizes.reclaimableBytes ?? 0)).toBeLessThan(
      sharedAlloc,
    );
    expect(scan.totals.reclaimableBytes).toBeLessThan(sharedAlloc);
  });
});

describe('races between plan and execution', () => {
  it('a target deleted before execution is reported as not succeeded (no false success)', async () => {
    await nodeProject(path.join(fx.projects, 'gone'));
    const scan = await scanFixture(fx);
    const plan = await createPlan({
      scan,
      candidateIds: [nm(scan, 'gone')!.id],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    await fs.rm(path.join(fx.projects, 'gone', 'node_modules'), { recursive: true });
    const report = await execute(scan, plan);
    expect(report.results[0]!.status).not.toBe('succeeded');
    expect(report.estimatedSucceededBytes).toBe(0);
    expect(report.status).not.toBe('completed');
  });

  it('a directory replaced by a file of the same name is not deleted', async () => {
    await nodeProject(path.join(fx.projects, 'swap'));
    const scan = await scanFixture(fx);
    const plan = await createPlan({
      scan,
      candidateIds: [nm(scan, 'swap')!.id],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    const target = path.join(fx.projects, 'swap', 'node_modules');
    await fs.rm(target, { recursive: true });
    await fs.writeFile(target, 'user file now');
    const report = await execute(scan, plan);
    expect(report.results[0]!.status).toBe('skipped');
    expect(await fs.readFile(target, 'utf8')).toBe('user file now');
  });

  it('content added inside a target after approval causes a skip', async () => {
    await nodeProject(path.join(fx.projects, 'grow'));
    const scan = await scanFixture(fx);
    const plan = await createPlan({
      scan,
      candidateIds: [nm(scan, 'grow')!.id],
      mode: 'permanent',
      policy: policyFor(fx),
    });
    await new Promise((r) => setTimeout(r, 20));
    await write(path.join(fx.projects, 'grow', 'node_modules', 'new-work.txt'), 'new');
    const report = await execute(scan, plan);
    expect(report.results[0]!.status).toBe('skipped');
    expect(await exists(path.join(fx.projects, 'grow', 'node_modules', 'new-work.txt'))).toBe(true);
  });
});

describe('traversal robustness', () => {
  it('symlink loops and links out of the root are not followed', async () => {
    await nodeProject(path.join(fx.projects, 'loopy'));
    await fs.symlink(fx.projects, path.join(fx.projects, 'loopy', 'back'));
    await fs.symlink(os.tmpdir(), path.join(fx.projects, 'tmp-link'));
    const scan = await scanFixture(fx);
    expect(scan.status).toBe('completed');
    expect(scan.candidates.every((c) => !c.path || c.path.startsWith(fx.root))).toBe(true);
    expect(scan.candidates.filter((c) => c.path?.endsWith('node_modules'))).toHaveLength(1);
  });

  it('deep nesting beyond the depth limit completes without error', async () => {
    let dir = fx.projects;
    for (let i = 0; i < 40; i++) dir = path.join(dir, `d${i}`);
    await nodeProject(dir);
    const scan = await scanFixture(fx);
    expect(scan.status).toBe('completed');
    expect(nm(scan, path.relative(fx.projects, dir))).toBeUndefined();
  });

  it.skipIf(isRoot)('unreadable folders produce permission warnings, not failures', async () => {
    await nodeProject(path.join(fx.projects, 'ok'));
    await nodeProject(path.join(fx.projects, 'locked'));
    const locked = path.join(fx.projects, 'locked', 'node_modules', 'dep');
    await fs.chmod(locked, 0o000);
    try {
      const scan = await scanFixture(fx);
      expect(scan.status).toBe('completed');
      expect(nm(scan, 'ok')).toBeDefined();
      const c = nm(scan, 'locked');
      expect(c?.sizes.unreadableEntries).toBeGreaterThan(0);
      expect(scan.warnings.some((w) => w.code === 'permission-denied')).toBe(true);
    } finally {
      await fs.chmod(locked, 0o755);
    }
  });

  it('a project root that is itself a symlink is not scanned through', async () => {
    const real = path.join(fx.root, 'outside-project');
    await nodeProject(real);
    await fs.symlink(real, path.join(fx.projects, 'linked-project'));
    const scan = await scanFixture(fx);
    expect(scan.candidates.some((c) => c.path?.includes('outside-project'))).toBe(false);
    expect(nm(scan, 'linked-project')).toBeUndefined();
  });
});
