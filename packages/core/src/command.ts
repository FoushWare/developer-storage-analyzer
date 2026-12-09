import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface CommandRunner {
  /** Locate an executable on PATH without invoking a shell. */
  which(tool: string): Promise<string | null>;
  /** Run a program with an argument vector. Never uses a shell. */
  run(
    file: string,
    args: readonly string[],
    opts?: {
      timeoutMs?: number;
      signal?: AbortSignal;
      maxBuffer?: number;
      /** Extra environment variables layered over the runner's base environment. */
      env?: Readonly<Record<string, string>>;
    },
  ): Promise<CommandResult>;
}

const TOOL_NAME = /^[A-Za-z0-9._-]+$/;

export function createCommandRunner(env: NodeJS.ProcessEnv = process.env): CommandRunner {
  const searchPath = [
    ...(env.PATH ?? '').split(path.delimiter),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].filter(Boolean);
  const cache = new Map<string, string | null>();
  return {
    async which(tool) {
      if (!TOOL_NAME.test(tool)) throw new Error(`Invalid tool name: ${tool}`);
      if (cache.has(tool)) return cache.get(tool)!;
      for (const dir of searchPath) {
        if (!path.isAbsolute(dir)) continue;
        const candidate = path.join(dir, tool);
        try {
          await fs.access(candidate, fs.constants.X_OK);
          const st = await fs.stat(candidate);
          if (st.isFile()) {
            cache.set(tool, candidate);
            return candidate;
          }
        } catch {
          /* keep looking */
        }
      }
      cache.set(tool, null);
      return null;
    },
    run(file, args, opts = {}) {
      for (const a of args) {
        if (typeof a !== 'string' || a.includes('\0'))
          return Promise.reject(new Error('Invalid command argument'));
      }
      return new Promise((resolve) => {
        execFile(
          file,
          [...args],
          {
            shell: false,
            timeout: opts.timeoutMs ?? 60_000,
            signal: opts.signal,
            maxBuffer: opts.maxBuffer ?? 16 * 1024 * 1024,
            env: { ...env, ...opts.env, NO_COLOR: '1', CLICOLOR: '0' },
            windowsHide: true,
          },
          (error, stdout, stderr) => {
            const e = error as
              (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
            resolve({
              exitCode: e ? (typeof e.code === 'number' ? e.code : null) : 0,
              stdout: String(stdout),
              stderr: String(stderr || (e && typeof e.code === 'string' ? e.message : '')),
              timedOut: Boolean(e?.killed),
            });
          },
        );
      });
    },
  };
}

/**
 * Wrap a runner so every subprocess sees `home` as its home directory. Used when the
 * platform runs against an isolated (test or fixture) home, so tools that resolve
 * paths from HOME never fall back to the real user's directories.
 */
export function withIsolatedHome(runner: CommandRunner, home: string): CommandRunner {
  const homeEnv = { HOME: home, USERPROFILE: home };
  return {
    which: (tool) => runner.which(tool),
    run: (file, args, opts = {}) =>
      runner.run(file, args, { ...opts, env: { ...opts.env, ...homeEnv } }),
  };
}
