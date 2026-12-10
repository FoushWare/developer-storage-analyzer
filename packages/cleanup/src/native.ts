import type { CommandRunner } from '@dsa/core';
import { OLLAMA_NAME_PATTERN } from '@dsa/contracts';

/**
 * Allowlisted native cleanup adapters. Each maps an adapter id to a fixed program
 * and argument vector. Parameters are only accepted where an adapter declares a
 * validator, and are passed as a single argv element (never through a shell).
 */
export interface NativeAdapter {
  id: string;
  tool: string;
  args: (params: readonly string[]) => string[];
  validateParams: (params: readonly string[]) => boolean;
  timeoutMs: number;
  /** Shown before execution. */
  irreversible: true;
  description: string;
}

const noParams = (p: readonly string[]) => p.length === 0;

export const NATIVE_ADAPTERS: Readonly<Record<string, NativeAdapter>> = Object.freeze({
  'npm-cache-clean': {
    id: 'npm-cache-clean',
    tool: 'npm',
    args: () => ['cache', 'clean', '--force'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'npm cache clean --force',
  },
  'pnpm-store-prune': {
    id: 'pnpm-store-prune',
    tool: 'pnpm',
    args: () => ['store', 'prune'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'pnpm store prune',
  },
  'yarn-cache-clean': {
    id: 'yarn-cache-clean',
    tool: 'yarn',
    args: () => ['cache', 'clean'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'yarn cache clean',
  },
  'brew-cleanup': {
    id: 'brew-cleanup',
    tool: 'brew',
    args: () => ['cleanup', '-s'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'brew cleanup -s',
  },
  'go-clean-cache': {
    id: 'go-clean-cache',
    tool: 'go',
    args: () => ['clean', '-cache'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'go clean -cache',
  },
  'go-clean-modcache': {
    id: 'go-clean-modcache',
    tool: 'go',
    args: () => ['clean', '-modcache'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'go clean -modcache',
  },
  'uv-cache-clean': {
    id: 'uv-cache-clean',
    tool: 'uv',
    args: () => ['cache', 'clean'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'uv cache clean',
  },
  'simctl-delete-unavailable': {
    id: 'simctl-delete-unavailable',
    tool: 'xcrun',
    args: () => ['simctl', 'delete', 'unavailable'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'xcrun simctl delete unavailable',
  },
  'docker-builder-prune': {
    id: 'docker-builder-prune',
    tool: 'docker',
    args: () => ['builder', 'prune', '--force'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'docker builder prune --force',
  },
  'docker-image-prune': {
    id: 'docker-image-prune',
    tool: 'docker',
    args: () => ['image', 'prune', '--force'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'docker image prune --force (dangling only)',
  },
  'docker-container-prune': {
    id: 'docker-container-prune',
    tool: 'docker',
    args: () => ['container', 'prune', '--force'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'docker container prune --force',
  },
  'ollama-rm': {
    id: 'ollama-rm',
    tool: 'ollama',
    args: (p) => ['rm', p[0]!],
    validateParams: (p) =>
      p.length === 1 && OLLAMA_NAME_PATTERN.test(p[0]!) && !p[0]!.startsWith('-'),
    timeoutMs: 120_000,
    irreversible: true,
    description: 'ollama rm <model>',
  },
});

export interface NativeRunResult {
  ok: boolean;
  reason: string | null;
}

export async function runNativeAdapter(
  runner: CommandRunner,
  adapterId: string,
  params: readonly string[],
  signal?: AbortSignal,
): Promise<NativeRunResult> {
  const adapter = Object.hasOwn(NATIVE_ADAPTERS, adapterId)
    ? NATIVE_ADAPTERS[adapterId]
    : undefined;
  if (!adapter) return { ok: false, reason: `Adapter "${adapterId}" is not allowlisted` };
  if (!adapter.validateParams(params))
    return { ok: false, reason: 'Adapter parameters failed validation' };
  const bin = await runner.which(adapter.tool);
  if (!bin)
    return { ok: false, reason: `${adapter.tool} is not installed (no fallback is attempted)` };
  const res = await runner.run(bin, adapter.args(params), { timeoutMs: adapter.timeoutMs, signal });
  if (res.timedOut) return { ok: false, reason: `${adapter.description} timed out` };
  if (res.exitCode !== 0) {
    const first = (res.stderr || res.stdout).trim().split('\n')[0] ?? '';
    return {
      ok: false,
      reason: `${adapter.description} exited with ${res.exitCode ?? 'error'}${first ? `: ${first.slice(0, 200)}` : ''}`,
    };
  }
  return { ok: true, reason: null };
}
