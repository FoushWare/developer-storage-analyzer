import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { icns, tinyPng } from './icns.ts';
import {
  createPlatformAdapter,
  type CommandRunner,
  type CommandResult,
  type PlatformAdapter,
} from '@dsa/core';

export interface Fixture {
  root: string;
  home: string;
  projects: string;
  data: string;
  platform: PlatformAdapter;
  cleanup(): Promise<void>;
}

export async function write(p: string, content: string | number | Buffer = 'x'): Promise<void> {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, typeof content === 'number' ? Buffer.alloc(content, 1) : content);
}

/**
 * Builds a disposable fake home directory with representative developer storage.
 * Everything lives under os.tmpdir(); nothing outside the fixture is touched.
 */
export async function createFixture(
  opts: { platform?: 'darwin' | 'linux' | 'win32' } = {},
): Promise<Fixture> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-fixture-')));
  const home = path.join(root, 'home');
  const projects = path.join(home, 'Projects');
  const data = path.join(root, 'data');
  await fs.mkdir(projects, { recursive: true });
  const platform = createPlatformAdapter({
    platform: opts.platform ?? 'darwin',
    homeDir: home,
    dataDir: data,
    applicationDirs: [path.join(root, 'Applications'), path.join(home, 'Applications')],
    receiptsDir: path.join(root, 'receipts'),
  });
  return {
    root,
    home,
    projects,
    data,
    platform,
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
  };
}

/** Standard developer layout used by integration and E2E tests. */
export async function populateStandardFixture(fx: Fixture): Promise<void> {
  const p = (...s: string[]) => path.join(fx.projects, ...s);
  // A pnpm/Vite web app
  await write(p('web-app', 'package.json'), '{"name":"web-app"}');
  await write(p('web-app', 'pnpm-lock.yaml'), 'lockfileVersion: 9');
  await write(p('web-app', 'vite.config.ts'), 'export default {}');
  await write(p('web-app', 'tsconfig.json'), '{}');
  await write(p('web-app', '.gitignore'), 'node_modules\ndist\n.env\n');
  await write(p('web-app', '.env'), 'SECRET=do-not-read');
  await write(p('web-app', 'src', 'main.ts'), 'console.log(1)');
  await write(p('web-app', 'node_modules', 'react', 'index.js'), 200_000);
  await write(p('web-app', 'node_modules', 'react', 'package.json'), '{}');
  await write(p('web-app', 'node_modules', '.vite', 'deps', 'chunk.js'), 50_000);
  await write(p('web-app', 'dist', 'index.html'), 10_000);
  await fs.mkdir(p('web-app', '.git'), { recursive: true });
  await write(p('web-app', '.git', 'HEAD'), 'ref: refs/heads/main');

  // A Next.js app without lockfile
  await write(p('next-site', 'package.json'), '{}');
  await write(p('next-site', 'next.config.js'), 'module.exports={}');
  await write(p('next-site', '.next', 'cache', 'webpack.pack'), 300_000);
  await write(p('next-site', 'node_modules', 'next', 'index.js'), 100_000);
  // dist that is NOT git-ignored -> must not be a candidate
  await write(p('next-site', 'dist', 'keep.txt'), 1000);

  // Monorepo with nested packages
  await write(p('mono', 'package.json'), '{}');
  await write(p('mono', 'pnpm-workspace.yaml'), 'packages: ["packages/*"]');
  await write(p('mono', 'pnpm-lock.yaml'), '');
  await write(p('mono', 'turbo.json'), '{}');
  await write(p('mono', '.turbo', 'cache', 'a'), 20_000);
  await write(p('mono', 'packages', 'ui', 'package.json'), '{}');
  await write(p('mono', 'packages', 'ui', 'node_modules', 'x', 'i.js'), 30_000);
  await write(p('mono', 'packages', 'ui', 'src', 'index.ts'), 'export {}');

  // Rust project
  await write(p('rusty', 'Cargo.toml'), '[package]');
  await write(p('rusty', 'target', 'CACHEDIR.TAG'), 'Signature: 8a477f597d28d172789f06886806bc55');
  await write(p('rusty', 'target', 'debug', 'rusty'), 400_000);
  await write(p('rusty', 'src', 'main.rs'), 'fn main(){}');

  // Python project
  await write(p('py-tool', 'pyproject.toml'), '[project]');
  await write(p('py-tool', 'uv.lock'), '');
  await write(p('py-tool', '.venv', 'pyvenv.cfg'), 'home = /usr/bin');
  await write(p('py-tool', '.venv', 'lib', 'site.py'), 80_000);
  await write(p('py-tool', 'pkg', '__pycache__', 'm.pyc'), 5_000);
  // a folder named build in a python project without evidence -> not a candidate
  await write(p('py-tool', 'build', 'notes.txt'), 100);

  // Plain folder named node_modules outside any project -> not a candidate
  await write(p('random', 'node_modules', 'file.txt'), 1000);

  // Known global caches
  const h = (...s: string[]) => path.join(fx.home, ...s);
  await write(h('.npm', '_cacache', 'content-v2', 'blob'), 150_000);
  await write(h('Library', 'Caches', 'Yarn', 'v6', 'pkg'), 60_000);
  await write(h('Library', 'Developer', 'Xcode', 'DerivedData', 'App-abc', 'Build', 'o'), 250_000);
  await write(h('Library', 'Developer', 'Xcode', 'Archives', '2024', 'App.xcarchive', 'x'), 90_000);
  await write(h('Library', 'Caches', 'Homebrew', 'downloads', 'bottle.tar.gz'), 120_000);
  await write(h('Library', 'Caches', 'pip', 'http', 'x'), 40_000);
  await write(h('.cargo', 'registry', 'cache', 'crate'), 70_000);
  await write(h('.cache', 'huggingface', 'hub', 'models--org--tiny-model', 'blobs', 'w'), 500_000);
  await write(h('.claude', 'projects', 'conversation.jsonl'), 3_000);
  await write(
    h('Library', 'Application Support', 'Code', 'User', 'workspaceStorage', 'abc', 'state.vscdb'),
    20_000,
  );
  await write(h('Library', 'Application Support', 'Code', 'CachedData', 'x'), 33_000);

  // Hard link shared between the pnpm store and a project (pnpm style)
  await write(h('Library', 'pnpm', 'store', 'v10', 'files', '00', 'shared'), 64_000);
  await fs.mkdir(p('web-app', 'node_modules', '.pnpm'), { recursive: true });
  await fs.link(
    h('Library', 'pnpm', 'store', 'v10', 'files', '00', 'shared'),
    p('web-app', 'node_modules', '.pnpm', 'shared'),
  );

  // Personal files that must never appear
  await write(h('Documents', 'taxes.pdf'), 10_000);
  await write(h('.ssh', 'id_ed25519'), 'PRIVATE');
}

/** Scripted command runner: no real processes are executed in tests. */
export function fakeRunner(
  tools: Record<string, (args: readonly string[]) => Partial<CommandResult>>,
): CommandRunner & {
  calls: Array<{ file: string; args: string[] }>;
  envs: Array<Readonly<Record<string, string>> | undefined>;
} {
  const calls: Array<{ file: string; args: string[] }> = [];
  const envs: Array<Readonly<Record<string, string>> | undefined> = [];
  return {
    calls,
    envs,
    async which(tool) {
      return tools[tool] ? `/fake/bin/${tool}` : null;
    },
    async run(file, args, opts) {
      calls.push({ file, args: [...args] });
      envs.push(opts?.env);
      const tool = path.basename(file);
      const impl = tools[tool];
      if (!impl) return { exitCode: 127, stdout: '', stderr: 'not found', timedOut: false };
      return { exitCode: 0, stdout: '', stderr: '', timedOut: false, ...impl(args) };
    },
  };
}

/** Extra data for advanced discovery (runtimes, app leftovers, backups). */
export async function populateDiscoveryFixture(fx: Fixture): Promise<void> {
  const h = (...s: string[]) => path.join(fx.home, ...s);
  const old = new Date(Date.now() - 400 * 86_400_000);
  for (const v of ['v18.19.0', 'v18.20.4', 'v22.12.0'])
    await write(h('.nvm', 'versions', 'node', v, 'bin', 'node'), 1000);
  await write(h('.nvm', 'alias', 'default'), '22\n');
  await fs.utimes(h('.nvm', 'versions', 'node', 'v18.19.0'), old, old);
  await write(
    path.join(fx.root, 'Applications', 'Tower.app', 'Contents', 'Info.plist'),
    '<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>com.fournova.Tower3</string><key>CFBundleIconFile</key><string>AppIcon</string></dict></plist>',
  );
  // A real-format icon (icns with a PNG entry) so the Applications page shows it.
  await write(
    path.join(fx.root, 'Applications', 'Tower.app', 'Contents', 'Resources', 'AppIcon.icns'),
    icns([['ic07', tinyPng()]]),
  );
  for (const d of ['Application Support', 'Caches']) {
    await write(h('Library', d, 'com.gone.OldApp', 'data'), 5000);
    await fs.utimes(h('Library', d, 'com.gone.OldApp', 'data'), old, old);
    await fs.utimes(h('Library', d, 'com.gone.OldApp'), old, old);
  }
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
  // A sparse 150 MB installer image: found only by the opt-in large-files scanner.
  await write(h('Downloads', 'Installer.dmg'), '');
  await fs.truncate(h('Downloads', 'Installer.dmg'), 150 * 1024 * 1024);
}
