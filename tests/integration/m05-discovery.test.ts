import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScanResult } from '@dsa/contracts';
import { App } from '@dsa/app';
import { runScan } from '@dsa/core';
import { createPlan } from '@dsa/cleanup';
import { createSafetyPolicy } from '@dsa/safety';
import { createDefaultRegistry } from '@dsa/scanners';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

let fx: Fixture;
const h = (...s: string[]) => path.join(fx.home, ...s);
const p = (...s: string[]) => path.join(fx.projects, ...s);
const OLD = new Date(Date.now() - 400 * 86_400_000);

beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
});
afterEach(async () => fx.cleanup());

const scan = (extra: Partial<Parameters<typeof runScan>[0]> = {}) =>
  runScan({
    registry: createDefaultRegistry(),
    policy: createSafetyPolicy({ platform: fx.platform, allowedRoots: [fx.projects] }),
    platform: fx.platform,
    runner: fakeRunner({}),
    toolVersion: 'test',
    roots: [fx.projects],
    exclusions: fx.platform.defaultExclusions(),
    ...extra,
  });

async function age(target: string) {
  await fs.utimes(target, OLD, OLD);
}

describe('#28 project-generated folders', () => {
  it('never proposes source, lockfiles, env files or untracked work', async () => {
    const r = await scan();
    const paths = r.candidates.map((c) => c.path ?? '');
    for (const forbidden of [
      p('web-app', 'src'),
      p('web-app', 'pnpm-lock.yaml'),
      p('web-app', '.env'),
      p('web-app', '.git'),
      p('mono', 'packages', 'ui', 'src'),
      p('next-site', 'dist'),
      p('py-tool', 'build'),
      p('random', 'node_modules'),
    ])
      expect(paths).not.toContain(forbidden);
  });

  it('attributes artifacts to their owning project, including monorepo packages', async () => {
    const r = await scan();
    const ui = r.candidates.find((c) => c.path === p('mono', 'packages', 'ui', 'node_modules'));
    expect(ui?.project?.root).toBeTruthy();
    expect([p('mono'), p('mono', 'packages', 'ui')]).toContain(ui!.project!.root);
    const turbo = r.candidates.find((c) => c.path === p('mono', '.turbo'));
    expect(turbo?.project?.root).toBe(p('mono'));
    for (const proj of r.projects)
      for (const id of proj.candidateIds)
        expect(r.candidates.find((c) => c.id === id)?.project?.root).toBe(proj.root);
  });
});

describe('#29 runtime inventory', () => {
  beforeEach(async () => {
    for (const v of ['v18.19.0', 'v18.20.4', 'v20.11.1', 'v22.12.0'])
      await write(h('.nvm', 'versions', 'node', v, 'bin', 'node'), 1000);
    await write(h('.nvm', 'alias', 'default'), '22\n');
    await age(h('.nvm', 'versions', 'node', 'v18.19.0'));
    await write(p('web-app', '.nvmrc'), 'v20\n');
    await write(h('.pyenv', 'versions', '3.11.9', 'bin', 'python'), 1000);
    await write(h('.pyenv', 'versions', '3.12.4', 'bin', 'python'), 1000);
    await write(h('.pyenv', 'version'), '3.12.4\n');
    await write(p('py-tool', '.tool-versions'), 'python 3.11.9\nnodejs lts\n');
    await write(h('.rustup', 'toolchains', 'stable-aarch64-apple-darwin', 'bin', 'rustc'), 100);
    await write(h('.rustup', 'toolchains', '1.70.0-aarch64-apple-darwin', 'bin', 'rustc'), 100);
    await write(
      h('.rustup', 'settings.toml'),
      'default_toolchain = "stable-aarch64-apple-darwin"\n',
    );
  });

  const rt = (r: ScanResult, name: string) => r.candidates.find((c) => c.displayName === name);

  it('protects default and project-pinned versions with evidence', async () => {
    const r = await scan();
    const def = rt(r, 'Node.js v22.12.0 (nvm)')!;
    expect(def.risk).toBe('protected');
    expect(def.eligible).toBe(false);
    expect(def.evidence.join('\n')).toContain('nvm default alias "22"');
    const pinned = rt(r, 'Node.js v20.11.1 (nvm)')!;
    expect(pinned.risk).toBe('protected');
    expect(pinned.evidence.join('\n')).toContain('Pinned by web-app (.nvmrc: 20)');
    expect(rt(r, 'Python 3.11.9 (pyenv)')!.risk).toBe('protected'); // via .tool-versions
    expect(rt(r, 'Python 3.12.4 (pyenv)')!.risk).toBe('protected'); // global
    expect(rt(r, 'Rust toolchain stable-aarch64-apple-darwin (rustup)')!.risk).toBe('protected');
  });

  it('keeps uncertain versions review-only and never preselects anything', async () => {
    const r = await scan();
    const runtimes = r.candidates.filter((c) => c.category === 'runtimes');
    expect(runtimes.length).toBeGreaterThanOrEqual(8);
    expect(runtimes.every((c) => !c.selectedByDefault)).toBe(true);
    // An unresolved `lts` pin lowers confidence for every node version.
    for (const v of ['v18.19.0', 'v18.20.4']) {
      const c = rt(r, `Node.js ${v} (nvm)`)!;
      expect(c.eligible).toBe(false);
      expect(c.cleanup.method).toBe('none');
      expect(c.confidence?.label).not.toBe('high');
    }
  });

  it('allows trash only with high-confidence unused evidence', async () => {
    await fs.rm(p('py-tool', '.tool-versions'));
    await age(h('.nvm', 'versions', 'node', 'v18.19.0'));
    const r = await scan();
    const old = rt(r, 'Node.js v18.19.0 (nvm)')!;
    expect(old.confidence?.label).toBe('high');
    expect(old.risk).toBe('high');
    expect(old.eligible).toBe(true);
    expect(old.cleanup.method).toBe('trash');
    expect(old.selectedByDefault).toBe(false);
    // newest of its major, recently modified: not high confidence
    expect(rt(r, 'Node.js v18.20.4 (nvm)')!.eligible).toBe(false);
  });

  it('does not follow a symlinked pin file', async () => {
    await fs.rm(p('web-app', '.nvmrc'));
    await write(path.join(fx.root, 'outside-pin'), '20');
    await fs.symlink(path.join(fx.root, 'outside-pin'), p('web-app', '.nvmrc'));
    const r = await scan();
    expect(rt(r, 'Node.js v20.11.1 (nvm)')!.evidence.join('\n')).not.toContain('Pinned by');
  });
});

describe('#31 app leftovers', () => {
  const plist = (id: string) =>
    `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`;

  beforeEach(async () => {
    await write(
      path.join(fx.root, 'Applications', 'Tower.app', 'Contents', 'Info.plist'),
      plist('com.fournova.Tower3'),
    );
    await write(
      path.join(fx.root, 'Applications', 'Utilities', 'Thing.app', 'Contents', 'Info.plist'),
      plist('com.example.thing'),
    );
    // installed: must not be reported
    await write(h('Library', 'Application Support', 'com.fournova.Tower3', 'db'), 1000);
    await write(h('Library', 'Caches', 'com.example.thing', 'c'), 1000);
    // uninstalled with strong evidence: two locations, old
    await write(h('Library', 'Application Support', 'com.gone.OldApp', 'data'), 5000);
    await write(h('Library', 'Caches', 'com.gone.OldApp', 'cache'), 5000);
    for (const d of ['Application Support', 'Caches']) {
      await age(h('Library', d, 'com.gone.OldApp', d === 'Caches' ? 'cache' : 'data'));
      await age(h('Library', d, 'com.gone.OldApp'));
    }
    // name mismatch only (plain name, recent)
    await write(h('Library', 'Application Support', 'SomeTool', 'x'), 100);
    // Apple and shared vendor folders: never reported
    await write(h('Library', 'Caches', 'com.apple.Safari', 'x'), 100);
    await write(h('Library', 'Application Support', 'Google', 'x'), 100);
    // receipt for a pkg-installed tool
    await write(h('Library', 'Application Support', 'com.vendor.daemon', 'x'), 100);
    await age(h('Library', 'Application Support', 'com.vendor.daemon', 'x'));
    await age(h('Library', 'Application Support', 'com.vendor.daemon'));
    await write(path.join(fx.root, 'receipts', 'com.vendor.daemon.bom'), 'x');
  });

  const lo = (r: ScanResult) => r.candidates.filter((c) => c.category === 'app-leftovers');

  it('reports only items not owned by installed apps, excluding shared folders', async () => {
    const names = lo(await scan()).map((c) => c.displayName);
    expect(names).toContain('com.gone.OldApp (Application Support)');
    expect(names).toContain('com.gone.OldApp (Caches)');
    expect(names.some((n) => n.includes('Tower3') || n.includes('com.example.thing'))).toBe(false);
    expect(names.some((n) => n.includes('com.apple') || n.startsWith('Google'))).toBe(false);
  });

  it('scores evidence and requires more than a name mismatch', async () => {
    const r = await scan();
    const gone = lo(r).find((c) => c.displayName === 'com.gone.OldApp (Caches)')!;
    expect(gone.confidence?.label).toBe('high');
    expect(gone.eligible).toBe(true);
    expect(gone.risk).toBe('high');
    expect(gone.selectedByDefault).toBe(false);
    expect(gone.cleanup.method).toBe('trash');
    const plain = lo(r).find((c) => c.displayName.startsWith('SomeTool'))!;
    expect(plain.eligible).toBe(false);
    expect(plain.cleanup.method).toBe('none');
    const receipt = lo(r).find((c) => c.displayName.startsWith('com.vendor.daemon'))!;
    expect(receipt.eligible).toBe(false);
    expect(receipt.evidence.join('\n')).toContain('installer receipt');
  });

  it('lowers confidence when a command-line tool with that name exists', async () => {
    const r = await scan({ runner: fakeRunner({ oldapp: () => ({}) }) });
    const gone = lo(r).find((c) => c.displayName === 'com.gone.OldApp (Caches)')!;
    expect(gone.eligible).toBe(false);
  });

  it('is skipped on Linux', async () => {
    const linux = await createFixture({ platform: 'linux' });
    try {
      await write(path.join(linux.home, 'Library', 'Caches', 'com.gone.OldApp', 'x'), 10);
      const r = await runScan({
        registry: createDefaultRegistry(),
        policy: createSafetyPolicy({ platform: linux.platform, allowedRoots: [] }),
        platform: linux.platform,
        runner: fakeRunner({}),
        toolVersion: 'test',
        roots: [],
      });
      expect(r.scanners.find((s) => s.id === 'app-leftovers')?.status).toBe('unsupported');
    } finally {
      await linux.cleanup();
    }
  });
});

describe('#32 large files and backups', () => {
  async function sparse(file: string, bytes: number) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const fh = await fs.open(file, 'w');
    await fh.truncate(bytes);
    await fh.close();
  }

  beforeEach(async () => {
    await sparse(h('Downloads', 'Installer.dmg'), 150 * 1024 * 1024);
    await sparse(h('Downloads', 'small.zip'), 10 * 1024 * 1024);
    await sparse(h('Movies', 'raw', 'clip.mov'), 600 * 1024 * 1024);
    await sparse(h('Documents', 'notes-big.txt'), 200 * 1024 * 1024); // not archive, < 500 MB
    await sparse(h('Downloads', '.hidden', 'x.iso'), 300 * 1024 * 1024);
    await write(
      h(
        'Library',
        'Application Support',
        'MobileSync',
        'Backup',
        '00008030-001A2B3C4D5E',
        'Manifest.db',
      ),
      1000,
    );
    await write(h('Library', 'iTunes', 'iPhone Software Updates', 'iPhone_17.ipsw'), 2000);
  });

  it('large-file scanner is opt-in', async () => {
    const r = await scan();
    expect(r.candidates.some((c) => c.category === 'large-files')).toBe(false);
    expect(r.scanners.find((s) => s.id === 'large-files')?.status).toBe('disabled');
  });

  it('finds installers, archives and very large files as personal data', async () => {
    const r = await scan({ enabledScanners: ['large-files'] });
    const files = r.candidates.filter((c) => c.category === 'large-files');
    expect(files.map((c) => c.displayName).sort()).toEqual(['Installer.dmg', 'clip.mov']);
    for (const c of files) {
      expect(c.personalData).toBe(true);
      expect(c.risk).toBe('high');
      expect(c.selectedByDefault).toBe(false);
    }
    expect(files.find((c) => c.displayName === 'Installer.dmg')!.reason).toMatch(/Installer image/);
  });

  it('device backups are opt-in too', async () => {
    const r = await scan();
    expect(r.candidates.some((c) => c.category === 'backups')).toBe(false);
    expect(r.scanners.find((s) => s.id === 'device-backups')?.status).toBe('disabled');
  });

  it('reports device backups as protected and never reads their contents', async () => {
    const r = await scan({ enabledScanners: ['device-backups'] });
    const backup = r.candidates.find((c) => c.category === 'backups' && c.kind === 'directory')!;
    expect(backup.risk).toBe('protected');
    expect(backup.eligible).toBe(false);
    expect(backup.displayName).toBe('Device backup …3C4D5E');
    const fw = r.candidates.find((c) => c.displayName === 'iPhone_17.ipsw')!;
    expect(fw.personalData).toBe(true);
    expect(fw.selectedByDefault).toBe(false);
  });

  it('refuses permanent deletion of personal files and backups', async () => {
    const r = await scan({ enabledScanners: ['large-files', 'device-backups'] });
    const dmg = r.candidates.find((c) => c.displayName === 'Installer.dmg')!;
    const backup = r.candidates.find((c) => c.category === 'backups' && c.kind === 'directory')!;
    const policy = { platform: fx.platform, allowedRoots: [fx.projects] };
    const perm = await createPlan({
      scan: r,
      candidateIds: [dmg.id, backup.id],
      mode: 'permanent',
      policy,
    });
    expect(perm.actions).toHaveLength(0);
    expect(perm.rejected.map((x) => x.reason).join('\n')).toMatch(/only be moved to the Trash/);
    expect(perm.rejected.map((x) => x.reason).join('\n')).toMatch(/Not eligible/);
    const trash = await createPlan({ scan: r, candidateIds: [dmg.id], mode: 'trash', policy });
    expect(trash.actions).toHaveLength(1);
    expect(trash.actions[0]!.method).toBe('trash');
  });

  it('app settings: opt-in scanners are off by default and can be enabled', async () => {
    const app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
    const settings = await app.getSettings();
    expect(app.listScanners(settings).find((s) => s.id === 'large-files')).toMatchObject({
      optIn: true,
      enabled: false,
    });
    const next = await app.updateSettings({ enabledScanners: ['large-files'] });
    expect(app.listScanners(next).find((s) => s.id === 'large-files')?.enabled).toBe(true);
  });
});

describe('never auto-selected, whatever the preference', () => {
  it('personal files, backups, app data, AI models and runtimes are never preselected', async () => {
    const policy = createSafetyPolicy({
      platform: fx.platform,
      allowedRoots: [fx.projects],
      riskPreference: 'balanced',
    });
    await write(h('Library', 'iTunes', 'iPhone Software Updates', 'fw.ipsw'), 2000); // medium + personal
    const r = await scan({ policy, enabledScanners: ['large-files', 'device-backups'] });
    const never = r.candidates.filter((c) =>
      ['large-files', 'backups', 'app-leftovers', 'ai', 'runtimes'].includes(c.category),
    );
    expect(never.length).toBeGreaterThan(0);
    for (const c of never) expect(c.selectedByDefault, c.displayName).toBe(false);
    expect(r.candidates.filter((c) => c.personalData).every((c) => !c.selectedByDefault)).toBe(
      true,
    );
    // credentials never even appear as eligible
    expect(r.candidates.some((c) => c.path?.includes('.ssh') && c.eligible)).toBe(false);
    // balanced still preselects ordinary medium developer storage
    expect(r.candidates.some((c) => c.risk === 'medium' && c.selectedByDefault)).toBe(true);
  });

  it('personal files are kept out of developer totals', async () => {
    await fs.mkdir(h('Downloads'), { recursive: true });
    const fh = await fs.open(h('Downloads', 'Big.dmg'), 'w');
    await fh.truncate(200 * 1024 * 1024);
    await fh.close();
    const r = await scan({ enabledScanners: ['large-files', 'device-backups'] });
    const personal = r.candidates.filter((c) => c.personalData);
    expect(personal.length).toBeGreaterThan(0);
    expect(r.totals.personal.count).toBe(personal.length);
    expect(r.totals.candidateCount).toBe(r.candidates.length - personal.length);
    expect(r.totals.byCategory['large-files']).toBeUndefined();
    expect(r.totals.byCategory['backups']).toBeUndefined();
  });
});
