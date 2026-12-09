import fs from 'node:fs/promises';
import path from 'node:path';
import { isWithin, type CommandRunner } from '@dsa/core';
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
  /**
   * How to confine the tool to an isolated home (tests, fixture demos). Adapters
   * without this, or whose effective location cannot be proven to lie inside the
   * isolated home, are refused when the home is isolated (fail closed).
   */
  isolation?: NativeIsolation;
}

export interface NativeIsolation {
  /** Environment variables that redirect the tool's state into `home`. */
  env: (home: string) => Record<string, string>;
  /** Commands that print the effective paths the tool will act on (one per probe). */
  probes: ReadonlyArray<readonly string[]>;
}

const npmIsolation: NativeIsolation = {
  env: (home) => ({
    npm_config_cache: path.join(home, '.npm'),
    npm_config_userconfig: path.join(home, '.npmrc'),
    npm_config_update_notifier: 'false',
  }),
  probes: [['config', 'get', 'cache']],
};
const goIsolation: NativeIsolation = {
  env: (home) => ({
    GOPATH: path.join(home, 'go'),
    GOMODCACHE: path.join(home, 'go', 'pkg', 'mod'),
    GOCACHE: path.join(home, 'Library', 'Caches', 'go-build'),
    GOENV: path.join(home, '.config', 'go', 'env'),
  }),
  probes: [
    ['env', 'GOCACHE'],
    ['env', 'GOMODCACHE'],
  ],
};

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
    isolation: npmIsolation,
  },
  'pnpm-store-prune': {
    id: 'pnpm-store-prune',
    tool: 'pnpm',
    args: () => ['store', 'prune'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'pnpm store prune',
    isolation: {
      env: (home) => ({
        npm_config_store_dir: path.join(home, 'Library', 'pnpm', 'store'),
        pnpm_config_store_dir: path.join(home, 'Library', 'pnpm', 'store'),
      }),
      probes: [['store', 'path']],
    },
  },
  'yarn-cache-clean': {
    id: 'yarn-cache-clean',
    tool: 'yarn',
    args: () => ['cache', 'clean'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'yarn cache clean',
    isolation: {
      env: (home) => ({ YARN_CACHE_FOLDER: path.join(home, 'Library', 'Caches', 'Yarn') }),
      probes: [['cache', 'dir']],
    },
  },
  'brew-cleanup': {
    id: 'brew-cleanup',
    tool: 'brew',
    args: () => ['cleanup', '-s'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'brew cleanup -s',
    // No isolation: brew cleanup also removes old kegs from the shared Cellar, which no
    // environment variable can redirect. It is refused whenever the home is isolated.
  },
  'go-clean-cache': {
    id: 'go-clean-cache',
    tool: 'go',
    args: () => ['clean', '-cache'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'go clean -cache',
    isolation: goIsolation,
  },
  'go-clean-modcache': {
    id: 'go-clean-modcache',
    tool: 'go',
    args: () => ['clean', '-modcache'],
    validateParams: noParams,
    timeoutMs: 600_000,
    irreversible: true,
    description: 'go clean -modcache',
    isolation: goIsolation,
  },
  'uv-cache-clean': {
    id: 'uv-cache-clean',
    tool: 'uv',
    args: () => ['cache', 'clean'],
    validateParams: noParams,
    timeoutMs: 300_000,
    irreversible: true,
    description: 'uv cache clean',
    isolation: {
      env: (home) => ({ UV_CACHE_DIR: path.join(home, '.cache', 'uv') }),
      probes: [['cache', 'dir']],
    },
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
  /** True when the action was refused before the tool ran (nothing was changed). */
  refused?: boolean;
}

export interface NativeRunOptions {
  signal?: AbortSignal;
  /** Set when the platform home is isolated; the tool must be confined to it. */
  isolatedHome?: string | null;
}

async function realOrResolved(p: string): Promise<string> {
  try {
    return await fs.realpath(p);
  } catch {
    // Resolve the nearest existing ancestor so /tmp -> /private/tmp style links compare equal.
    const parent = path.dirname(p);
    if (parent === p) return p;
    return path.join(await realOrResolved(parent), path.basename(p));
  }
}

/**
 * Build the confined environment for an isolated home and prove, by asking the tool
 * itself, that every location it will act on lies inside that home. Fails closed.
 */
async function confine(
  runner: CommandRunner,
  bin: string,
  adapter: NativeAdapter,
  home: string,
  signal?: AbortSignal,
): Promise<{ env: Record<string, string> } | { refused: string }> {
  const iso = adapter.isolation;
  if (!iso)
    return {
      refused: `Refused: ${adapter.description} acts on shared system state and cannot be confined to the isolated home`,
    };
  const env = {
    HOME: home,
    USERPROFILE: home,
    XDG_CACHE_HOME: path.join(home, '.cache'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
    ...iso.env(home),
  };
  const realHome = await realOrResolved(home);
  for (const probe of iso.probes) {
    const res = await runner.run(bin, probe, { timeoutMs: 30_000, signal, env });
    const out = res.exitCode === 0 ? (res.stdout.trim().split('\n').pop() ?? '').trim() : '';
    if (!out || !path.isAbsolute(out))
      return {
        refused: `Refused: could not verify that ${adapter.description} stays inside the isolated home`,
      };
    const real = await realOrResolved(out);
    if (!isWithin(real, realHome) && !isWithin(path.resolve(out), home))
      return {
        refused: `Refused: ${adapter.description} would act outside the isolated home`,
      };
  }
  return { env };
}

export async function runNativeAdapter(
  runner: CommandRunner,
  adapterId: string,
  params: readonly string[],
  opts: NativeRunOptions = {},
): Promise<NativeRunResult> {
  const { signal, isolatedHome } = opts;
  const adapter = Object.hasOwn(NATIVE_ADAPTERS, adapterId)
    ? NATIVE_ADAPTERS[adapterId]
    : undefined;
  if (!adapter) return { ok: false, reason: `Adapter "${adapterId}" is not allowlisted` };
  if (!adapter.validateParams(params))
    return { ok: false, reason: 'Adapter parameters failed validation' };
  const bin = await runner.which(adapter.tool);
  if (!bin)
    return { ok: false, reason: `${adapter.tool} is not installed (no fallback is attempted)` };
  let env: Record<string, string> | undefined;
  if (isolatedHome) {
    const c = await confine(runner, bin, adapter, isolatedHome, signal);
    if ('refused' in c) return { ok: false, reason: c.refused, refused: true };
    env = c.env;
  }
  const res = await runner.run(bin, adapter.args(params), {
    timeoutMs: adapter.timeoutMs,
    signal,
    env,
  });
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
