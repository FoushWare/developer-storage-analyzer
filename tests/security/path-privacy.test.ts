import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { redactPath, Settings } from '@dsa/contracts';
import { runCli } from '@dsa/cli';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * Finding F4: paths shown, exported or recorded must be able to hide the user name.
 * redactPath is shared by the CLI (--redact), the server (redacted export) and the
 * dashboard (privacy / presentation mode).
 */

describe('redactPath', () => {
  const home = '/Users/jane.doe';
  it.each([
    ['/Users/jane.doe', '~'],
    ['/Users/jane.doe/Projects/app/node_modules', '~/Projects/app/node_modules'],
    ['/Users/other/Library/Caches', '/Users/<user>/Library/Caches'],
    ['/home/alice/.cache/pip', '/home/<user>/.cache/pip'],
    ['/private/tmp/jane.doe@example.com/x', '/private/tmp/<email>/x'],
    ['Moved /Users/jane.doe/x to Trash', 'Moved ~/x to Trash'],
    ['/Users/jane.doe2/x', '/Users/<user>/x'],
    ['/opt/homebrew/Cellar', '/opt/homebrew/Cellar'],
  ])('%s → %s', (input, expected) => {
    expect(redactPath(input, home)).toBe(expected);
  });

  it('never leaves the user name in any masked form', () => {
    const samples = [
      '/Users/jane.doe/Library/Application Support/Code',
      '/Users/jane.doe/.npm/_cacache',
      'error at /Users/jane.doe/Projects/a: EACCES',
    ];
    for (const s of samples) expect(redactPath(s, home)).not.toContain('jane');
  });

  it('privacy mode is a setting that defaults to off', () => {
    expect(Settings.parse({}).privacyMode).toBe(false);
    expect(Settings.parse({ privacyMode: true }).privacyMode).toBe(true);
  });
});

describe('redacted CLI output', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await createFixture();
    await populateStandardFixture(fx);
  });
  afterAll(async () => fx.cleanup());

  async function cli(args: string[]): Promise<string> {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdin = new PassThrough();
    let out = '';
    stdout.on('data', (d) => (out += d));
    stderr.resume();
    stdin.end();
    await runCli(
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
    return out;
  }

  it('scan --json --redact and report --redact never print the home path', async () => {
    const scan = await cli(['scan', '--json', '--redact', '--path', fx.projects]);
    expect(scan.length).toBeGreaterThan(100);
    expect(scan).not.toContain(fx.home);
    expect(scan).toContain('~/Projects');
    const report = await cli(['report', '--json', '--redact']);
    expect(report).not.toContain(fx.home);
    const text = await cli(['report', '--redact']);
    expect(text).not.toContain(fx.home);
  });

  it('without --redact, full local paths are kept for local inspection', async () => {
    const scan = await cli(['scan', '--json', '--path', fx.projects]);
    expect(scan).toContain(fx.home);
  });
});
