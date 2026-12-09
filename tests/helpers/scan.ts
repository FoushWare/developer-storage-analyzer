import { runScan, type CommandRunner } from '@dsa/core';
import { createSafetyPolicy, type PolicyOptions } from '@dsa/safety';
import { createDefaultRegistry } from '@dsa/scanners';
import { fakeRunner, type Fixture } from './fixtures.ts';

export function policyFor(fx: Fixture): PolicyOptions {
  return { platform: fx.platform, allowedRoots: [fx.projects] };
}

export function scanFixture(fx: Fixture, runner: CommandRunner = fakeRunner({})) {
  return runScan({
    registry: createDefaultRegistry(),
    policy: createSafetyPolicy(policyFor(fx)),
    platform: fx.platform,
    runner,
    toolVersion: 'test',
    roots: [fx.projects],
    exclusions: fx.platform.defaultExclusions(),
  });
}
