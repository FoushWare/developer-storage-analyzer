import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScanResult } from '@dsa/contracts';
import { createPlan, executePlan, NATIVE_ADAPTERS, runNativeAdapter } from '@dsa/cleanup';
import { App } from '@dsa/app';
import { createCommandRunner, createPlatformAdapter } from '@dsa/core';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';
import { policyFor, scanFixture } from '../helpers/scan.ts';

/**
 * Release blocker F1: native cleanup adapters (npm, brew, …) used to run with the
 * real HOME even when the platform home was an isolated fixture. These tests run
 * real subprocesses (fake `npm` and `brew` shell scripts that really delete what
 * they would delete) with HOME pointing at a sentinel "real" home, and prove the
 * sentinel caches survive every cleanup against the isolated fixture home.
 */

const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );

let fx: Fixture;
let realHome: string;
let bin: string;
let realNpm: string;
let realBrew: string;
let realCellar: string;

beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  realHome = path.join(fx.root, 'real-user-home');
  bin = path.join(fx.root, 'bin');
  realNpm = path.join(realHome, '.npm', '_cacache', 'SENTINEL');
  realBrew = path.join(realHome, 'Library', 'Caches', 'Homebrew', 'SENTINEL');
  realCellar = path.join(fx.root, 'Cellar', 'node', '20.0.0', 'SENTINEL');
  await write(realNpm, 'real npm cache');
  await write(realBrew, 'real brew cache');
  await write(realCellar, 'old keg');
  // Fake tools that behave like the real ones: they resolve their location from
  // their own config/env and genuinely delete it.
  await write(
    path.join(bin, 'npm'),
    [
      '#!/bin/sh',
      'cache="${npm_config_cache:-$HOME/.npm}"',
      'if [ "$1" = "config" ] && [ "$2" = "get" ] && [ "$3" = "cache" ]; then echo "$cache"; exit 0; fi',
      'if [ "$1" = "cache" ] && [ "$2" = "clean" ]; then rm -rf "$cache"/*; exit 0; fi',
      'exit 2',
    ].join('\n'),
  );
  await write(
    path.join(bin, 'brew'),
    [
      '#!/bin/sh',
      'if [ "$1" = "cleanup" ]; then rm -rf "$HOME/Library/Caches/Homebrew"/* "$DSA_TEST_CELLAR"/*; exit 0; fi',
      'exit 2',
    ].join('\n'),
  );
  await fs.chmod(path.join(bin, 'npm'), 0o755);
  await fs.chmod(path.join(bin, 'brew'), 0o755);
});
afterEach(async () => fx.cleanup());

/** A runner whose base environment is the "real" user: real HOME, tools on PATH. */
function realUserRunner() {
  return createCommandRunner({
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: realHome,
    DSA_TEST_CELLAR: path.dirname(path.dirname(realCellar)),
  });
}

async function nativePlan(scan: ScanResult, names: string[]) {
  const ids = names.map((n) => {
    const c = scan.candidates.find((x) => x.displayName === n);
    if (!c) throw new Error(`no candidate ${n}`);
    expect(c.cleanup.method).toBe('native');
    return c.id;
  });
  return createPlan({ scan, candidateIds: ids, mode: 'trash', policy: policyFor(fx) });
}

describe('native cleanup isolation (F1)', () => {
  it('the fixture platform is marked isolated; the real home is not', () => {
    expect(fx.platform.isolatedHome).toBe(true);
    expect(createPlatformAdapter({ homeDir: os.homedir() }).isolatedHome).toBe(false);
  });

  it('npm and brew cleanup never touch the real user caches', async () => {
    const runner = realUserRunner();
    const scan = await scanFixture(fx, runner);
    const plan = await nativePlan(scan, ['npm cache', 'Homebrew download cache']);
    const fixtureNpm = path.join(fx.home, '.npm', '_cacache');
    expect(await exists(fixtureNpm)).toBe(true);

    const report = await executePlan(
      plan,
      {
        planId: plan.planId,
        planHash: plan.hash,
        dryRun: false,
        acknowledgeHighRisk: true,
        acknowledgePermanent: false,
      },
      {
        platform: fx.platform,
        runner,
        policy: policyFor(fx),
        projectRoots: new Set(scan.projects.map((p) => p.root)),
        executedPlans: new Set(),
      },
    );
    const byName = Object.fromEntries(report.results.map((r) => [r.displayName, r]));
    // npm ran, confined to the fixture home: its fixture cache is gone.
    expect(byName['npm cache']!.status).toBe('succeeded');
    expect(await exists(fixtureNpm)).toBe(false);
    // brew cannot be confined (it also prunes the shared Cellar): refused, not run.
    expect(byName['Homebrew download cache']!.status).toBe('skipped');
    expect(byName['Homebrew download cache']!.reason).toMatch(/Refused/);
    expect(await exists(path.join(fx.home, 'Library', 'Caches', 'Homebrew'))).toBe(true);
    // The real caches are untouched.
    expect(await fs.readFile(realNpm, 'utf8')).toBe('real npm cache');
    expect(await fs.readFile(realBrew, 'utf8')).toBe('real brew cache');
    expect(await fs.readFile(realCellar, 'utf8')).toBe('old keg');
  });

  it('fails closed when the tool reports a location outside the isolated home', async () => {
    const runner = fakeRunner({
      npm: (a) => (a[0] === 'config' ? { stdout: path.join(realHome, '.npm') } : {}),
    });
    const r = await runNativeAdapter(runner, 'npm-cache-clean', [], { isolatedHome: fx.home });
    expect(r).toMatchObject({ ok: false, refused: true });
    expect(r.reason).toMatch(/outside the isolated home/);
    expect(runner.calls.map((c) => c.args[0])).toEqual(['config']);
  });

  it('fails closed when the location cannot be verified', async () => {
    const runner = fakeRunner({ npm: () => ({ exitCode: 1, stdout: '' }) });
    const r = await runNativeAdapter(runner, 'npm-cache-clean', [], { isolatedHome: fx.home });
    expect(r).toMatchObject({ ok: false, refused: true });
    expect(runner.calls.some((c) => c.args[0] === 'cache')).toBe(false);
  });

  it('every adapter without an isolation strategy is refused in an isolated home', async () => {
    const tools = Object.fromEntries(
      Object.values(NATIVE_ADAPTERS).map((a) => [a.tool, () => ({})]),
    );
    for (const a of Object.values(NATIVE_ADAPTERS)) {
      if (a.isolation) continue;
      const runner = fakeRunner(tools);
      const params = a.id === 'ollama-rm' ? ['llama3.2:latest'] : [];
      const r = await runNativeAdapter(runner, a.id, params, { isolatedHome: fx.home });
      expect(r.refused, a.id).toBe(true);
      expect(runner.calls, a.id).toHaveLength(0);
    }
  });

  it('the app gives every subprocess the isolated HOME', async () => {
    const runner = fakeRunner({ ollama: () => ({ stdout: '' }) });
    const app = new App({ platform: fx.platform, runner, toolVersion: 'test' });
    await app.runner.run('/fake/bin/ollama', ['list']);
    expect(runner.envs[0]).toMatchObject({ HOME: fx.home });
  });

  it('dry runs never invoke native tools', async () => {
    const runner = realUserRunner();
    const scan = await scanFixture(fx, runner);
    const plan = await nativePlan(scan, ['npm cache']);
    const report = await executePlan(
      plan,
      {
        planId: plan.planId,
        planHash: plan.hash,
        dryRun: true,
        acknowledgeHighRisk: false,
        acknowledgePermanent: false,
      },
      {
        platform: fx.platform,
        runner,
        policy: policyFor(fx),
        projectRoots: new Set(),
        executedPlans: new Set(),
      },
    );
    expect(report.results[0]!.status).toBe('dry-run');
    expect(await exists(path.join(fx.home, '.npm', '_cacache'))).toBe(true);
    expect(await exists(realNpm)).toBe(true);
  });
});
