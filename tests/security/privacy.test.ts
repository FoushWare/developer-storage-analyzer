import net from 'node:net';
import dgram from 'node:dgram';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCli } from '@dsa/cli';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * M06 (#35) privacy: the CLI makes no network connections (no telemetry, update checks
 * or remote lookups). Every outbound TCP/UDP attempt and fetch() is intercepted and recorded.
 */

const attempts: string[] = [];
const originalConnect = net.Socket.prototype.connect;
const originalSend = dgram.Socket.prototype.send;
const originalFetch = globalThis.fetch;
let fx: Fixture;

beforeAll(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    attempts.push(`tcp ${JSON.stringify(args[0])}`);
    throw new Error('network disabled in privacy test');
  } as typeof net.Socket.prototype.connect;
  dgram.Socket.prototype.send = function () {
    attempts.push('udp');
    throw new Error('network disabled in privacy test');
  } as typeof dgram.Socket.prototype.send;
  globalThis.fetch = (async (input: unknown) => {
    attempts.push(`fetch ${String(input)}`);
    throw new Error('network disabled in privacy test');
  }) as typeof fetch;
});

afterAll(async () => {
  net.Socket.prototype.connect = originalConnect;
  dgram.Socket.prototype.send = originalSend;
  globalThis.fetch = originalFetch;
  await fx.cleanup();
});

async function cli(args: string[]) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  stdout.resume();
  stderr.resume();
  stdin.end();
  return runCli(
    ['node', 'dsa', ...args],
    { stdout, stderr, stdin, env: { NO_COLOR: '1' } },
    {
      version: '0.0.0',
      platform: fx.platform,
      runner: fakeRunner({}),
      hostPlatform: 'darwin',
      isRoot: false,
    },
  );
}

describe('no network access', () => {
  it.each([
    [['scan', '--json', '--path', '__PROJECTS__']],
    [['scan', '--verbose', '--path', '__PROJECTS__', '--scanner', 'large-files']],
    [['report', '--json']],
    [['doctor']],
    [['clean', '--dry-run', '--yes', '--path', '__PROJECTS__']],
    [['--version']],
  ])('%j makes no network connections', async (args) => {
    const code = await cli(args.map((a) => (a === '__PROJECTS__' ? fx.projects : a)));
    expect([0, 4]).toContain(code);
    expect(attempts).toEqual([]);
  });

  it('control: the interception actually catches connection attempts', async () => {
    await expect(fetch('http://example.invalid/')).rejects.toThrow(/network disabled/);
    expect(() => net.connect(80, 'example.invalid')).toThrow(/network disabled/);
    expect(attempts.length).toBe(2);
    attempts.length = 0;
  });
});
