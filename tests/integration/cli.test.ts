import fs from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScanResult } from '@dsa/contracts';
import { runCli } from '@dsa/cli';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

let fx: Fixture;
beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
});
afterEach(async () => fx.cleanup());

async function cli(
  args: string[],
  opts: { tty?: boolean; input?: string; hostPlatform?: NodeJS.Platform; isRoot?: boolean } = {},
) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  let o = '';
  let e = '';
  stdout.on('data', (d) => (o += d));
  stderr.on('data', (d) => (e += d));
  Object.assign(stdout, { isTTY: opts.tty ?? false });
  Object.assign(stderr, { isTTY: opts.tty ?? false });
  Object.assign(stdin, { isTTY: opts.tty ?? false });
  if (opts.input !== undefined) stdin.end(opts.input);
  const code = await runCli(
    ['node', 'dsa', ...args],
    { stdout, stderr, stdin, env: { NO_COLOR: '1' } },
    {
      version: '9.9.9',
      platform: fx.platform,
      runner: fakeRunner({}),
      hostPlatform: opts.hostPlatform ?? 'darwin',
      isRoot: opts.isRoot ?? false,
    },
  );
  return { code, stdout: o, stderr: e };
}

const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );

describe('CLI', () => {
  it('prints help and version, exit 0, and never deletes when run without arguments', async () => {
    const before = await fs.readdir(path.join(fx.projects, 'web-app'));
    const r = await cli([]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/Usage: developer-storage-analyzer/);
    expect(await fs.readdir(path.join(fx.projects, 'web-app'))).toEqual(before);
    expect((await cli(['--version'])).stdout.trim()).toBe('9.9.9');
  });

  it('rejects unknown commands and bad options with exit code 2', async () => {
    expect((await cli(['frobnicate'])).code).toBe(2);
    expect((await cli(['scan', '--category', 'nope'])).code).toBe(2);
  });

  it('refuses unsupported platforms with exit code 3', async () => {
    const r = await cli(['scan'], { hostPlatform: 'freebsd' });
    expect(r.code).toBe(3);
    expect(r.stderr).toMatch(/freebsd is not supported/);
  });

  it('scan --json writes only valid JSON to stdout', async () => {
    const r = await cli(['scan', '--json', '--path', fx.projects]);
    expect([0, 4]).toContain(r.code);
    const parsed = ScanResult.parse(JSON.parse(r.stdout));
    expect(parsed.candidates.length).toBeGreaterThan(5);
  });

  it('scan --json --redact replaces the home directory', async () => {
    const r = await cli(['scan', '--json', '--redact', '--path', fx.projects]);
    expect(r.stdout).not.toContain(fx.home);
    expect(r.stdout).toContain('~/Projects');
  });

  it('scan --category limits results; human output explains estimates', async () => {
    const r = await cli(['scan', '--category', 'node', '--path', fx.projects]);
    expect(r.stdout).toMatch(/web-app\/node_modules/);
    expect(r.stdout).not.toMatch(/Xcode DerivedData/);
    expect(r.stdout).toMatch(/Nothing has been deleted/);
  });

  it('scan --verbose lists paths and regeneration instructions', async () => {
    const r = await cli(['scan', '--verbose', '--path', fx.projects, '--category', 'rust']);
    expect(r.stdout).toMatch(/Regenerate: cargo build/);
  });

  it('unknown scanners are usage errors; missing roots are warnings', async () => {
    expect((await cli(['scan', '--scanner', 'nope'])).code).toBe(2);
    const r = await cli(['scan', '--json', '--path', path.join(fx.home, 'missing')]);
    expect(JSON.parse(r.stdout).warnings[0].code).toBe('not-found');
  });

  it('clean in a non-interactive session refuses without --yes and changes nothing', async () => {
    const r = await cli(['clean', '--path', fx.projects]);
    expect(r.code).toBe(5);
    expect(await exists(path.join(fx.projects, 'web-app', 'node_modules'))).toBe(true);
  });

  it('clean --dry-run previews without changes', async () => {
    const r = await cli(['clean', '--dry-run', '--path', fx.projects]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/Dry run — nothing was changed/);
    expect(await exists(path.join(fx.projects, 'web-app', 'node_modules'))).toBe(true);
  });

  it('clean --yes moves only preselected low-risk items to the Trash', async () => {
    const r = await cli(['clean', '--yes', '--path', fx.projects]);
    expect(r.code).toBe(0);
    expect(await exists(path.join(fx.projects, 'web-app', 'node_modules'))).toBe(false);
    expect(await exists(path.join(fx.projects, 'next-site', 'node_modules'))).toBe(true); // medium: not preselected
    expect(await exists(path.join(fx.home, 'Library', 'Developer', 'Xcode', 'Archives'))).toBe(
      true,
    ); // high
    expect(await exists(path.join(fx.projects, 'web-app', 'src', 'main.ts'))).toBe(true);
    expect((await fs.readdir(fx.platform.trashDir!)).length).toBeGreaterThan(0);
    expect(r.stdout).toMatch(/Moved to Trash: .*not freed yet/);
    expect(r.stdout).toMatch(/Estimated space freed now: 0 B/);
    const report = await cli(['report', '--json']);
    expect(JSON.parse(report.stdout).history.cleanups).toHaveLength(1);
    const redacted = await cli(['report', '--json', '--redact']);
    expect(redacted.stdout).not.toContain(fx.home);
    expect(redacted.stdout).toContain('~/');
  });

  it('personal files are listed separately and only cleaned with --include-personal and --select', async () => {
    await fs.mkdir(path.join(fx.home, 'Downloads'), { recursive: true });
    const dmg = path.join(fx.home, 'Downloads', 'Old.dmg');
    const fh = await fs.open(dmg, 'w');
    await fh.truncate(150 * 1024 * 1024);
    await fh.close();
    const text = await cli([
      'scan',
      '--path',
      fx.projects,
      '--scanner',
      'large-files',
      '--scanner',
      'node-projects',
    ]);
    expect(text.stdout).toMatch(/Personal files \(opt-in, reviewed separately\)/);
    const scan = ScanResult.parse(
      JSON.parse(
        (
          await cli([
            'scan',
            '--json',
            '--path',
            fx.projects,
            '--scanner',
            'large-files',
            '--scanner',
            'node-projects',
          ])
        ).stdout,
      ),
    );
    const item = scan.candidates.find((c) => c.displayName === 'Old.dmg')!;
    expect(item.personalData).toBe(true);
    const common = [
      '--path',
      fx.projects,
      '--scanner',
      'large-files',
      '--scanner',
      'node-projects',
    ];
    // not offered without --include-personal, even with --select
    const r1 = await cli([
      'clean',
      '--yes',
      '--acknowledge-high-risk',
      '--select',
      item.id,
      ...common,
    ]);
    expect(r1.stderr).toMatch(/not eligible/);
    expect(await exists(dmg)).toBe(true);
    // default selection never includes it, even with --include-personal and --include-medium
    await cli(['clean', '--yes', '--include-personal', '--include-medium', ...common]);
    expect(await exists(dmg)).toBe(true);
    // permanent mode is refused for it
    await cli([
      'clean',
      '--yes',
      '--include-personal',
      '--permanent',
      '--acknowledge-permanent',
      '--acknowledge-high-risk',
      '--select',
      item.id,
      ...common,
    ]);
    expect(await exists(dmg)).toBe(true);
    // explicit, individual, Trash only
    const r2 = await cli([
      'clean',
      '--yes',
      '--include-personal',
      '--acknowledge-high-risk',
      '--select',
      item.id,
      ...common,
    ]);
    expect(r2.code).toBe(0);
    expect(await exists(dmg)).toBe(false);
    expect((await fs.readdir(fx.platform.trashDir!)).some((n) => n.startsWith('Old'))).toBe(true);
  });

  it('high-risk and permanent require their own acknowledgement flags', async () => {
    const scan = ScanResult.parse(
      JSON.parse((await cli(['scan', '--json', '--path', fx.projects])).stdout),
    );
    const archives = scan.candidates.find((c) => c.displayName === 'Xcode Archives')!;
    const r1 = await cli(['clean', '--yes', '--select', archives.id, '--path', fx.projects]);
    expect(r1.code).toBe(5);
    expect(r1.stderr).toMatch(/acknowledge-high-risk/);
    const target = scan.candidates.find((c) => c.displayName === 'rusty/target')!;
    const r2 = await cli([
      'clean',
      '--yes',
      '--permanent',
      '--select',
      target.id,
      '--path',
      fx.projects,
    ]);
    expect(r2.code).toBe(5);
    expect(await exists(path.join(fx.projects, 'rusty', 'target'))).toBe(true);
    const r3 = await cli([
      'clean',
      '--yes',
      '--permanent',
      '--acknowledge-permanent',
      '--select',
      target.id,
      '--path',
      fx.projects,
    ]);
    expect(r3.code).toBe(0);
    expect(await exists(path.join(fx.projects, 'rusty', 'target'))).toBe(false);
  });

  it('interactive selection and typed confirmation', async () => {
    // Enter accepts the default selection, then "no" declines the plan.
    const r = await cli(['clean', '--path', fx.projects, '--category', 'rust'], {
      tty: true,
      input: '\nno\n',
    });
    expect(r.code).toBe(130);
    expect(r.stderr).toMatch(/Select items to clean/);
    expect(await exists(path.join(fx.projects, 'rusty', 'target'))).toBe(true);
  });

  it('interactive selection never picks personal files through ranges or "a"', async () => {
    await fs.mkdir(path.join(fx.home, 'Downloads'), { recursive: true });
    for (const n of ['A.dmg', 'B.zip']) {
      const fh = await fs.open(path.join(fx.home, 'Downloads', n), 'w');
      await fh.truncate(150 * 1024 * 1024);
      await fh.close();
    }
    const args = ['clean', '--path', fx.projects, '--scanner', 'large-files', '--include-personal'];
    const bulk = await cli(args, { tty: true, input: 'a\n1-2\n\n' });
    expect(bulk.stderr).toMatch(/Personal files are selected one at a time; skipped 1, 2/);
    expect(bulk.stderr).toMatch(/No items selected/);
    const one = await cli(args, { tty: true, input: '1\n\nno\n' });
    expect(one.stderr).toMatch(/Selected 1 item/);
    expect(one.stderr).toMatch(/HIGH-risk/); // declining the acknowledgement changes nothing
    expect(one.code).toBe(5);
    expect(await exists(path.join(fx.home, 'Downloads', 'A.dmg'))).toBe(true);
    expect(await exists(path.join(fx.home, 'Downloads', 'B.zip'))).toBe(true);
  });

  it('refuses to clean as root', async () => {
    const r = await cli(['clean', '--yes', '--path', fx.projects], { isRoot: true });
    expect(r.code).toBe(5);
    expect(r.stderr).toMatch(/root/);
  });

  it('report without history explains what to do; doctor reports checks', async () => {
    expect((await cli(['report'])).stdout).toMatch(/No scan recorded/);
    const d = await cli(['doctor', '--json']);
    const doc = JSON.parse(d.stdout);
    expect(doc.checks.map((c: { name: string }) => c.name)).toEqual(
      expect.arrayContaining(['Node.js', 'Platform', 'Data folder', 'Dashboard port']),
    );
  });

  it('recovers from a corrupted settings file', async () => {
    await fs.mkdir(fx.data, { recursive: true });
    await fs.writeFile(path.join(fx.data, 'settings.json'), '{not json');
    const d = await cli(['doctor', '--json']);
    expect(d.stdout).toMatch(/corrupted and has been reset/);
    expect((await fs.readdir(fx.data)).some((f) => f.startsWith('settings.json.corrupt-'))).toBe(
      true,
    );
  });
});
