import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { request } from '@playwright/test';
import { createFixture, populateStandardFixture, type Fixture } from '../helpers/fixtures.ts';

export interface Dashboard {
  fx: Fixture;
  base: string;
  /** Cookie state for a signed-in browser context. */
  storageState: Awaited<ReturnType<Awaited<ReturnType<typeof request.newContext>>['storageState']>>;
  close(): Promise<void>;
}

/** A separate fixture dashboard with default settings (scan on launch on). */
export async function startDashboard(
  args: string[] = [],
  prepare?: (fx: Fixture) => Promise<void>,
): Promise<Dashboard> {
  const fx = await createFixture();
  await populateStandardFixture(fx);
  await prepare?.(fx);
  const cli = path.resolve('dist/package/dist/cli.js');
  const child: ChildProcess = spawn(
    process.execPath,
    [cli, 'dashboard', '--no-open', '--port', '0', ...args],
    {
      env: {
        ...process.env,
        DSA_HOME_DIR: fx.home,
        DSA_DATA_DIR: fx.data,
        DSA_PLATFORM_OVERRIDE: 'darwin',
        DSA_APPLICATIONS_DIRS: path.join(fx.root, 'Applications'),
        NO_COLOR: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const launch = await new Promise<string>((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error(`dashboard did not start: ${buf}`)), 20_000);
    const on = (d: Buffer) => {
      buf += d.toString();
      const m = /(http:\/\/127\.0\.0\.1:\d+\/auth\/[A-Za-z0-9_-]+)/.exec(buf);
      if (m) {
        clearTimeout(t);
        resolve(m[1]!);
      }
    };
    child.stdout!.on('data', on);
    child.stderr!.on('data', on);
  });
  const base = new URL(launch).origin;
  const ctx = await request.newContext({ baseURL: base });
  const res = await ctx.get(new URL(launch).pathname, { maxRedirects: 0 });
  if (res.status() !== 302) throw new Error(`auth failed: ${res.status()}`);
  const storageState = await ctx.storageState();
  await ctx.dispose();
  return {
    fx,
    base,
    storageState,
    async close() {
      child.kill('SIGINT');
      await new Promise((r) => setTimeout(r, 300));
      await fx.cleanup();
    },
  };
}
