import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DiskUsage, Platform } from '@dsa/contracts';

export type SupportLevel = 'supported' | 'experimental' | 'unsupported';

/** Platform adapter: everything OS-specific the engine needs lives behind this interface. */
export interface PlatformAdapter {
  readonly platform: Platform;
  readonly supportLevel: SupportLevel;
  readonly homeDir: string;
  /**
   * True when `homeDir` is not the real user's home (DSA_HOME_DIR or an explicit
   * override, as in tests and fixture demos). Native tools that act on global state
   * must then be confined to `homeDir` or refused.
   */
  readonly isolatedHome: boolean;
  /** Directory for settings/history (created with 0700). */
  readonly dataDir: string;
  /**
   * False where cleanup is not available yet (Windows, stage 1 of #66): scans are
   * read-only and every candidate is report-only; the executor refuses all actions.
   */
  readonly cleanupSupported: boolean;
  /** Directory where "move to Trash" places items, or null when unsupported. */
  readonly trashDir: string | null;
  diskUsage(p: string): Promise<DiskUsage | null>;
  /** Directories that must never be cleanup targets (absolute). */
  protectedPaths(): string[];
  /** Default exclusions when scanning the home directory (privacy-sensitive / TCC-protected). */
  defaultExclusions(): string[];
  /** Conventional developer project directories to scan by default. */
  conventionalProjectRoots(): string[];
  /** Directories holding installed application bundles (macOS), read-only inventory. */
  applicationDirs(): string[];
  /** Installer receipts directory (macOS `/var/db/receipts`), listed by name only. */
  readonly receiptsDir: string | null;
}

/** Human-readable platform names for messages. */
export const PLATFORM_NAMES: Record<Platform, string> = {
  darwin: 'macOS',
  linux: 'Linux',
  win32: 'Windows',
};

export function currentPlatform(): Platform {
  const p = process.platform;
  return p === 'darwin' || p === 'linux' || p === 'win32' ? p : 'linux';
}

export interface AdapterOptions {
  platform?: Platform;
  homeDir?: string;
  dataDir?: string;
  applicationDirs?: string[];
  receiptsDir?: string | null;
}

export function createPlatformAdapter(opts: AdapterOptions = {}): PlatformAdapter {
  // DSA_PLATFORM_OVERRIDE is a test-only hook (fixture-based E2E on Linux CI); it never grants support claims.
  const override = process.env.DSA_PLATFORM_OVERRIDE;
  const platform =
    opts.platform ?? (override === 'darwin' || override === 'linux' ? override : currentPlatform());
  const homeDir = path.resolve(opts.homeDir ?? process.env.DSA_HOME_DIR ?? os.homedir());
  const isolatedHome = !samePath(homeDir, os.homedir());
  const dataDir =
    opts.dataDir ??
    process.env.DSA_DATA_DIR ??
    (platform === 'darwin'
      ? path.join(homeDir, 'Library', 'Application Support', 'developer-storage-analyzer')
      : platform === 'win32'
        ? path.join(
            process.env.APPDATA ?? path.join(homeDir, 'AppData', 'Roaming'),
            'developer-storage-analyzer',
          )
        : path.join(
            process.env.XDG_DATA_HOME ?? path.join(homeDir, '.local', 'share'),
            'developer-storage-analyzer',
          ));

  const h = (...s: string[]) => path.join(homeDir, ...s);
  // Windows is experimental and read-only (scan and report; no cleanup) until the Recycle
  // Bin path and native semantics are verified on a real Windows machine (#66).
  const supportLevel: SupportLevel = platform === 'darwin' ? 'supported' : 'experimental';
  const cleanupSupported = platform !== 'win32';

  // DSA_APPLICATIONS_DIRS is a test-only hook (fixture apps for E2E); path-delimited.
  const appDirsEnv = process.env.DSA_APPLICATIONS_DIRS;
  const applicationDirs =
    opts.applicationDirs ??
    (appDirsEnv
      ? appDirsEnv.split(path.delimiter).filter(Boolean)
      : platform === 'darwin'
        ? ['/Applications', h('Applications')]
        : []);
  const receiptsDir =
    opts.receiptsDir !== undefined
      ? opts.receiptsDir
      : appDirsEnv
        ? null
        : platform === 'darwin'
          ? '/var/db/receipts'
          : null;

  return {
    platform,
    supportLevel,
    cleanupSupported,
    homeDir,
    isolatedHome,
    dataDir,
    receiptsDir,
    applicationDirs() {
      return [...applicationDirs];
    },
    trashDir:
      platform === 'darwin'
        ? h('.Trash')
        : platform === 'linux'
          ? h('.local', 'share', 'Trash', 'files')
          : null,
    async diskUsage(p: string) {
      // Demo/test-only hook for screenshots: honoured only with an isolated (fake) home,
      // so a real run always reports the real volume.
      const demo = isolatedHome ? process.env.DSA_DEMO_DISK : undefined;
      if (demo) {
        const [total, free] = demo.split(',').map(Number);
        if (Number.isFinite(total) && Number.isFinite(free) && total! >= free! && free! >= 0)
          return { totalBytes: total!, freeBytes: free!, usedBytes: total! - free!, mount: p };
      }
      try {
        const s = await fs.statfs(p);
        const total = s.blocks * s.bsize;
        const free = s.bavail * s.bsize;
        return {
          totalBytes: total,
          freeBytes: free,
          usedBytes: Math.max(0, total - s.bfree * s.bsize),
          mount: p,
        };
      } catch {
        return null;
      }
    },
    protectedPaths() {
      if (platform === 'win32') return windowsProtectedPaths(homeDir);
      const system =
        platform === 'darwin'
          ? [
              '/',
              '/System',
              '/Library',
              '/Applications',
              '/Users',
              '/usr',
              '/bin',
              '/sbin',
              '/etc',
              '/var',
              '/private',
              '/opt',
              '/Volumes',
              '/cores',
            ]
          : [
              '/',
              '/bin',
              '/boot',
              '/dev',
              '/etc',
              '/home',
              '/lib',
              '/lib64',
              '/opt',
              '/proc',
              '/root',
              '/sbin',
              '/srv',
              '/sys',
              '/usr',
              '/var',
              '/mnt',
              '/media',
              '/tmp',
            ];
      const personal = [
        homeDir,
        h('Desktop'),
        h('Documents'),
        h('Downloads'),
        h('Pictures'),
        h('Movies'),
        h('Music'),
        h('Public'),
        h('Applications'),
        h('Library'),
        h('Library', 'Application Support'),
        h('Library', 'Caches'),
        h('Library', 'Developer'),
        h('Library', 'Keychains'),
        h('Library', 'Mail'),
        h('Library', 'Messages'),
        h('Library', 'Mobile Documents'),
        h('Library', 'Photos'),
        h('Library', 'Preferences'),
        h('Library', 'Containers'),
        h('Library', 'Group Containers'),
        h('.ssh'),
        h('.gnupg'),
        h('.aws'),
        h('.azure'),
        h('.kube'),
        h('.docker'),
        h('.config'),
        h('.cache'),
        h('.local'),
        h('.Trash'),
        h('.npm'),
        h('.cargo'),
        h('.rustup'),
        h('.gradle'),
        h('.m2'),
        h('go'),
        h('.nvm'),
        h('.ollama'),
        h('.claude'),
        h('.codex'),
      ];
      return [...system, ...personal];
    },
    defaultExclusions() {
      if (platform === 'win32')
        return [
          'AppData',
          'Desktop',
          'Documents',
          'Downloads',
          'Pictures',
          'Videos',
          'Music',
          'OneDrive',
          'Favorites',
          'Saved Games',
          'Contacts',
          'Links',
          'Searches',
        ].map((d) => h(d));
      return [
        h('Library'),
        h('Desktop'),
        h('Documents'),
        h('Downloads'),
        h('Pictures'),
        h('Movies'),
        h('Music'),
        h('Public'),
        h('Applications'),
        h('.Trash'),
        h('iCloud Drive (Archive)'),
      ];
    },
    conventionalProjectRoots() {
      return [
        'Projects',
        'projects',
        'Developer',
        'dev',
        'Dev',
        'code',
        'Code',
        'src',
        'repos',
        'git',
        'GitHub',
        'workspace',
        'Workspace',
        'work',
        'Sites',
      ].map((d) => h(d));
    },
  };
}

/**
 * Windows protected locations (#66, stage 1). Cleanup is off on Windows, so these only
 * make every candidate fail closed twice; they mirror the macOS/Linux lists.
 */
function windowsProtectedPaths(homeDir: string): string[] {
  const h = (...s: string[]) => path.join(homeDir, ...s);
  const drive = path.parse(homeDir).root || 'C:\\';
  const env = (k: string) => process.env[k];
  const system = [
    drive,
    env('SystemRoot') ?? path.join(drive, 'Windows'),
    env('ProgramFiles') ?? path.join(drive, 'Program Files'),
    env('ProgramFiles(x86)') ?? path.join(drive, 'Program Files (x86)'),
    env('ProgramData') ?? path.join(drive, 'ProgramData'),
    path.join(drive, 'Users'),
    path.join(drive, '$Recycle.Bin'),
    path.join(drive, 'System Volume Information'),
  ];
  const personal = [
    homeDir,
    h('AppData'),
    h('AppData', 'Local'),
    h('AppData', 'LocalLow'),
    h('AppData', 'Roaming'),
    h('AppData', 'Local', 'Temp'),
    h('AppData', 'Local', 'Microsoft'),
    h('AppData', 'Roaming', 'Microsoft'),
    h('AppData', 'Local', 'Packages'),
    h('Desktop'),
    h('Documents'),
    h('Downloads'),
    h('Pictures'),
    h('Videos'),
    h('Music'),
    h('OneDrive'),
    h('.ssh'),
    h('.gnupg'),
    h('.aws'),
    h('.azure'),
    h('.kube'),
    h('.docker'),
    h('.config'),
    h('.cache'),
    h('.npm'),
    h('.cargo'),
    h('.rustup'),
    h('.gradle'),
    h('.m2'),
    h('go'),
    h('.ollama'),
    h('.claude'),
    h('.codex'),
  ];
  return [...system.map((p) => path.normalize(p)), ...personal];
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    let r = path.resolve(p);
    try {
      r = realpathSync(r);
    } catch {
      /* keep the resolved path */
    }
    return process.platform === 'darwin' || process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}
