import path from 'node:path';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import {
  Approval,
  type AutoScanStatus,
  type BrowseResult,
  type MeasureResult,
  type CleanupEvent,
  type CleanupHistoryEntry,
  type CleanupPlan,
  type ExecutionReport,
  History,
  type PlanRequest,
  type ScanEvent,
  type ScanComparison,
  type RootCheck,
  type RootCheckResult,
  type ApplicationInventory,
  type AppRemovalApproval,
  type AppRemovalPlan,
  type AppRemovalReport,
  type AppRemovalRequest,
  type FileFingerprint,
  type InstalledApplication,
  type DuplicateReport,
  type DuplicateRequest,
  type ScanHistoryEntry,
  type ScannerInfo,
  type ScanRequest,
  ScanResult,
  Settings,
  type StorageAccessStatus,
  type SettingsPatch,
} from '@dsa/contracts';
import { openAftercare, createPlan, executePlan, moveToTrash, PLAN_TTL_MS } from '@dsa/cleanup';
import {
  BrowseError,
  browseDirectory,
  isBrowsablePath,
  measureDirectory,
  type BrowseDeps,
} from './browse.ts';
import {
  buildSnapshot,
  coverageSummary,
  compareScans,
  createCommandRunner,
  createPlatformAdapter,
  ensurePrivateDir,
  expandHome,
  findDuplicates,
  isWithin,
  JsonStore,
  normalizeAbsolute,
  randomId,
  reconcileScanAfterCleanup,
  runScan,
  withIsolatedHome,
  type CommandRunner,
  type PlatformAdapter,
  type ScannerRegistry,
} from '@dsa/core';
import {
  inspectCheckout,
  verifyTarget,
  createSafetyPolicy,
  fingerprint,
  verifyAppRemoval,
  type PolicyOptions,
} from '@dsa/safety';
import {
  appIconPng,
  createDefaultRegistry,
  DEFAULT_CASKROOMS,
  inventoryApplications,
  LARGE_FILE_FOLDERS,
  MEDIA_FOLDER_SUGGESTIONS,
} from '@dsa/scanners';

export interface AppOptions {
  platform?: PlatformAdapter;
  runner?: CommandRunner;
  registry?: ScannerRegistry;
  toolVersion: string;
  now?: () => Date;
  /** Homebrew Caskroom folders for the Applications inventory (tests use fixtures). */
  caskroomDirs?: readonly string[];
}

/** Opt-in scanners that list personal files: only Media & Personal or Full scans run them. */
export const PERSONAL_SCANNERS: readonly string[] = ['large-files', 'device-backups'];

/** Media files the dashboard may preview or open: always one file of the latest scan. */
export interface MediaTarget {
  path: string;
  size: number;
  extension: string;
  kind: string;
}

/** Warning added when Cancel reaches a scan that had already finished. */
export const LATE_CANCEL_MESSAGE =
  'Cancel arrived after the scan had finished, so it was not applied. These results are complete.';

export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

interface ActiveScan {
  scanId: string;
  controller: AbortController;
  startedAt: string;
  events: ScanEvent[];
  done: Promise<ScanResult>;
  /** Set once every scanner has finished and the result is being saved. */
  finishing?: boolean;
}

/**
 * Application service: the single composition root shared by the CLI and the
 * dashboard server. All business logic lives below this layer.
 */
export class App {
  readonly platform: PlatformAdapter;
  readonly runner: CommandRunner;
  readonly registry: ScannerRegistry;
  readonly toolVersion: string;
  readonly events = new EventEmitter();
  private readonly settingsStore: JsonStore<typeof Settings>;
  private readonly historyStore: JsonStore<typeof History>;
  private readonly lastScanStore: JsonStore<typeof ScanResult>;
  private readonly plans = new Map<string, CleanupPlan>();
  private readonly executedPlans = new Set<string>();
  private active: ActiveScan | null = null;
  /** Set while startScan is between its checks and registering the scan (no duplicates). */
  private starting = false;
  /** The launch scan of this dashboard process, claimed once (refreshes and tabs join it). */
  private launchScan: Promise<AutoScanStatus> | null = null;
  private launchScanId: string | null = null;
  private lastScan: ScanResult | null = null;
  private executing = false;
  async afterCleanup(action: 'trash' | 'restart') {
    if (
      this.platform.platform !== 'darwin' ||
      process.platform !== 'darwin' ||
      this.platform.isolatedHome ||
      this.active ||
      this.executing
    )
      throw new AppError('unavailable', 'System action unavailable', 409);
    return openAftercare(action, this.runner);
  }
  private readonly now: () => Date;
  private readonly caskroomDirs: readonly string[];
  private inventory: ApplicationInventory | null = null;
  private inventoryRun: Promise<ApplicationInventory> | null = null;
  /** App icons cut from their bundles' icns files (null = none); small, memory only. */
  private icons = new Map<string, Buffer | null>();
  private readonly appPlans = new Map<
    string,
    { plan: AppRemovalPlan; prints: Map<string, FileFingerprint | null> }
  >();
  private duplicates: DuplicateReport | null = null;
  private duplicateRun: AbortController | null = null;
  /** Recovery notices (e.g. corrupted settings moved aside). */
  readonly notices: string[] = [];

  constructor(opts: AppOptions) {
    this.platform = opts.platform ?? createPlatformAdapter();
    const runner = opts.runner ?? createCommandRunner();
    // In an isolated home every subprocess sees that home, never the real user's.
    this.runner = this.platform.isolatedHome
      ? withIsolatedHome(runner, this.platform.homeDir)
      : runner;
    this.registry = opts.registry ?? createDefaultRegistry();
    this.toolVersion = opts.toolVersion;
    this.now = opts.now ?? (() => new Date());
    this.caskroomDirs = opts.caskroomDirs ?? DEFAULT_CASKROOMS;
    this.events.setMaxListeners(50);
    const d = this.platform.dataDir;
    this.settingsStore = new JsonStore(path.join(d, 'settings.json'), Settings, () =>
      Settings.parse({}),
    );
    this.historyStore = new JsonStore(path.join(d, 'history.json'), History, () =>
      History.parse({}),
    );
    this.lastScanStore = new JsonStore(
      path.join(d, 'last-scan.json'),
      ScanResult,
      () => null as unknown as ScanResult,
    );
  }

  // ------------------------------------------------------------ settings

  async getSettings(): Promise<Settings> {
    const { value, recoveredFrom } = await this.settingsStore.load();
    if (recoveredFrom)
      this.notices.push(
        `Settings file was corrupted and has been reset (backup: ${recoveredFrom})`,
      );
    return value;
  }

  /**
   * Save settings. New scan roots are checked first (#63): invalid, system and non-folder
   * entries are refused; duplicates and roots inside another root are dropped; a new root
   * that is the home folder (or above it) or inside a personal folder needs
   * `confirmRoots`. Roots never widen what cleanup may touch beyond the safety policy.
   */
  async updateSettings(
    patch: SettingsPatch,
    opts: { confirmRoots?: boolean } = {},
  ): Promise<Settings> {
    const current = await this.getSettings();
    const next = Settings.parse({ ...current, ...patch });
    if (patch.scanRoots) {
      const check = await this.checkScanRoots(patch.scanRoots, current.scanRoots);
      const bad = check.roots.find((r) =>
        ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status),
      );
      if (bad) throw new AppError('invalid-path', `"${bad.input}": ${bad.message}`);
      if (check.needsConfirmation && !opts.confirmRoots)
        throw new AppError(
          'confirmation-required',
          'Some scan roots include your home folder or personal folders. Confirm them to save.',
          409,
        );
      next.scanRoots = check.effective;
    } else {
      next.scanRoots = next.scanRoots.map((r) => this.resolveSettingsPath(r));
    }
    if (patch.mediaRoots) {
      const check = await this.checkMediaRoots(patch.mediaRoots);
      const bad = check.roots.find((r) =>
        ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status),
      );
      if (bad) throw new AppError('invalid-path', `"${bad.input}": ${bad.message}`);
      next.mediaRoots = check.effective;
    }
    next.exclusions = next.exclusions.map((r) => this.resolveSettingsPath(r));
    await this.settingsStore.save(next);
    return next;
  }

  /**
   * Read-only check of scan-root entries (lstat and opening the folder; nothing is
   * read or followed). `saved` are roots already approved, which need no new consent.
   */
  async checkScanRoots(
    inputs: readonly string[],
    saved?: readonly string[],
  ): Promise<RootCheckResult> {
    const approved = new Set(saved ?? (await this.getSettings()).scanRoots);
    const home = this.platform.homeDir;
    const fold = (p: string) => (this.platform.platform === 'linux' ? p : p.toLowerCase());
    const blocked = [
      '/System',
      '/usr',
      '/bin',
      '/sbin',
      '/etc',
      '/dev',
      '/proc',
      '/sys',
      '/boot',
      '/cores',
    ];
    const broadExact = [
      '/Users',
      '/home',
      '/Volumes',
      '/Library',
      '/Applications',
      '/opt',
      '/var',
      '/private',
      '/mnt',
      '/media',
    ];
    const personal = this.platform.defaultExclusions();
    const roots: RootCheck[] = [];
    for (const raw of inputs) {
      const input = raw.trim();
      const base: RootCheck = {
        input,
        path: null,
        status: 'ok',
        sensitivity: 'normal',
        overlap: null,
        message: null,
      };
      let p: string;
      try {
        p = this.resolveSettingsPath(input);
      } catch (err) {
        roots.push({ ...base, status: 'invalid', message: (err as Error).message });
        continue;
      }
      const r: RootCheck = { ...base, path: p };
      roots.push(r);
      const inHome = isWithin(p, home);
      if (p === path.parse(p).root || (!inHome && blocked.some((b) => isWithin(p, b)))) {
        r.status = 'blocked';
        r.message = 'System location: not scanned.';
        continue;
      }
      if (isWithin(home, p) || broadExact.includes(p)) {
        r.sensitivity = 'broad';
        r.message = 'Covers your whole home folder or more: slow, and includes personal files.';
      } else if (personal.some((x) => isWithin(p, x))) {
        r.sensitivity = 'personal';
        r.message = 'Inside a personal folder that is normally excluded.';
      }
      try {
        const st = await fs.lstat(p);
        if (st.isSymbolicLink()) {
          r.status = 'symlink';
          r.message = 'Is a symbolic link; links are not followed. Add the real folder instead.';
        } else if (!st.isDirectory()) {
          r.status = 'not-directory';
          r.message = 'Not a folder.';
        } else {
          const dir = await fs.opendir(p);
          await dir.close();
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          r.status = 'missing';
          r.message =
            'Not found right now (for example an unplugged drive). It is kept and skipped when absent.';
        } else if (code === 'EACCES' || code === 'EPERM') {
          r.status = 'permission-denied';
          r.message =
            this.platform.platform === 'darwin'
              ? 'macOS blocked access. Allow your terminal app in System Settings › Privacy & Security › Files and Folders (or Full Disk Access), or remove this root.'
              : 'Permission denied: this folder cannot be listed.';
        } else {
          r.status = 'invalid';
          r.message = (err as Error).message;
        }
      }
    }
    // Overlaps, among entries that can be saved.
    const usable = roots.filter(
      (r) => r.path && ['ok', 'missing', 'permission-denied'].includes(r.status),
    );
    for (const r of usable) {
      const dup = usable.find((o) => o !== r && fold(o.path!) === fold(r.path!));
      if (dup && usable.indexOf(dup) < usable.indexOf(r)) {
        r.overlap = { kind: 'duplicate', other: dup.path! };
        continue;
      }
      const parent = usable.find(
        (o) => o !== r && fold(o.path!) !== fold(r.path!) && isWithin(fold(r.path!), fold(o.path!)),
      );
      if (parent) {
        r.overlap = { kind: 'inside', other: parent.path! };
        continue;
      }
      const child = usable.find(
        (o) => o !== r && fold(o.path!) !== fold(r.path!) && isWithin(fold(o.path!), fold(r.path!)),
      );
      if (child) r.overlap = { kind: 'contains', other: child.path! };
    }
    const effective = usable
      .filter((r) => !r.overlap || r.overlap.kind === 'contains')
      .map((r) => r.path!);
    return {
      roots,
      effective,
      needsConfirmation: usable.some(
        (r) => r.sensitivity !== 'normal' && !approved.has(r.path!) && effective.includes(r.path!),
      ),
      hasErrors: roots.some((r) =>
        ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status),
      ),
    };
  }

  /**
   * Media locations (#104): checked like scan roots, but stricter. A media location must
   * be a specific folder: never the home folder or anything above it, never Library, the
   * Trash, a hidden folder or a system location. External drives (/Volumes/…) are fine.
   * Overlapping entries collapse to the outer folder so no file is counted twice.
   */
  async checkMediaRoots(inputs: readonly string[]): Promise<RootCheckResult> {
    const base = await this.checkScanRoots(inputs, inputs);
    const home = this.platform.homeDir;
    const protectedInHome = [path.join(home, 'Library'), path.join(home, '.Trash')];
    for (const r of base.roots) {
      if (!r.path || r.status === 'blocked' || r.status === 'invalid') continue;
      const rel = path.relative(home, r.path);
      const hidden =
        isWithin(r.path, home) && rel.split(path.sep).some((seg) => seg.startsWith('.'));
      if (r.sensitivity === 'broad') {
        r.status = 'blocked';
        r.message = 'Too broad for a media location: choose specific folders such as Movies.';
      } else if (hidden || protectedInHome.some((x) => isWithin(r.path!, x))) {
        r.status = 'blocked';
        r.message = 'Library, the Trash and hidden folders are never scanned for media.';
      }
    }
    const effective = base.effective.filter((p) =>
      base.roots.some((r) => r.path === p && !['blocked', 'invalid'].includes(r.status)),
    );
    return {
      ...base,
      effective,
      needsConfirmation: false,
      hasErrors: base.roots.some((r) =>
        ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status),
      ),
    };
  }

  /** The media locations a media scan lists: chosen ones, else the standard user folders. */
  async mediaRoots(settings?: Settings, requested?: readonly string[]): Promise<string[]> {
    const s = settings ?? (await this.getSettings());
    const inputs = requested?.length
      ? requested
      : s.mediaRoots.length
        ? s.mediaRoots
        : LARGE_FILE_FOLDERS.map((f) => path.join(this.platform.homeDir, f));
    const check = await this.checkMediaRoots(inputs);
    if (requested?.length) {
      const bad = check.roots.find((r) =>
        ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status),
      );
      if (bad) throw new AppError('invalid-path', `"${bad.input}": ${bad.message}`);
    }
    // Present folders only: a missing one (unplugged drive) is skipped for this scan.
    return check.effective.filter((p) =>
      check.roots.some((r) => r.path === p && r.status === 'ok'),
    );
  }

  /**
   * What the storage inventory walks. Deep scan: the home folder plus extra inventory
   * roots. Full disk analysis: the startup data volume (on macOS /System/Volumes/Data,
   * shown with its usual paths such as /Users and /Applications), plus extra roots.
   * Other apps' data containers are skipped unless the user opted in.
   */
  async inventoryScope(
    settings: Settings,
    mode: 'full' | 'disk',
  ): Promise<NonNullable<Parameters<typeof runScan>[0]['inventory']>> {
    const home = this.platform.homeDir;
    const extra: string[] = [];
    for (const r of settings.inventoryRoots) {
      try {
        extra.push(this.resolveSettingsPath(r));
      } catch {
        /* invalid saved entry: ignored, Settings reports it */
      }
    }
    const isolated = this.platform.isolatedHome;
    let roots: string[];
    let displayPath: ((p: string) => string) | undefined;
    if (mode === 'disk' && !isolated) {
      if (this.platform.platform === 'darwin') {
        const data = '/System/Volumes/Data';
        roots = [data];
        displayPath = (p) =>
          p === data ? '/' : p.startsWith(data + '/') ? p.slice(data.length) : p;
      } else roots = ['/'];
    } else roots = [home];
    const protectedFolders = settings.inventoryIncludeAppContainers
      ? []
      : ['Library/Containers', 'Library/Group Containers'].map((f) =>
          roots[0] === '/System/Volumes/Data'
            ? path.join('/System/Volumes/Data', home, f)
            : path.join(home, f),
        );
    // Extended Storage Access off (default): locations macOS protects with Full Disk
    // Access are not tried and are reported as needing extended access.
    const onData = roots[0] === '/System/Volumes/Data';
    const extendedAccessFolders =
      this.platform.platform === 'darwin' && !settings.extendedStorageAccess
        ? [
            ...FULL_DISK_ACCESS_HOME.map((f) =>
              onData ? path.join('/System/Volumes/Data', home, f) : path.join(home, f),
            ),
            ...(onData
              ? FULL_DISK_ACCESS_SYSTEM.map((f) => path.join('/System/Volumes/Data', f))
              : []),
          ]
        : [];
    const exclusions = settings.exclusions.flatMap((e) => {
      try {
        const abs = this.resolveSettingsPath(e);
        return roots[0] === '/System/Volumes/Data' ? [abs, path.join(roots[0], abs)] : [abs];
      } catch {
        return [];
      }
    });
    const mapped =
      roots[0] === '/System/Volumes/Data'
        ? extra.map((r) => (r.startsWith('/Volumes/') ? r : path.join(roots[0]!, r)))
        : extra;
    return {
      roots: [...roots, ...mapped],
      exclusions,
      protectedFolders,
      extendedAccessFolders,
      displayPath,
      permissionHost: permissionHost(process.env),
      // Performance diagnostics: DSA_INVENTORY_PROFILE=<file> writes call timings there
      // after the scan (local only).
      profile: process.env.DSA_INVENTORY_PROFILE ? { areaDepth: 3 } : undefined,
    };
  }

  /**
   * Extended Storage Access check (read-only): opens a few folders macOS protects with Full
   * Disk Access, closes them again without listing them, and reports what is readable.
   * Nothing is requested from macOS and nothing is changed.
   */
  async checkStorageAccess(): Promise<StorageAccessStatus> {
    const settings = await this.getSettings();
    const host = permissionHostInfo(process.env);
    const checkedAt = this.now().toISOString();
    if (this.platform.platform !== 'darwin')
      return {
        supported: false,
        access: 'unsupported',
        probes: [],
        enabled: settings.extendedStorageAccess,
        host,
        checkedAt,
      };
    const probes: StorageAccessStatus['probes'] = [];
    for (const [id, rel] of ACCESS_PROBES) {
      const p = path.join(this.platform.homeDir, rel);
      let status: 'accessible' | 'denied' | 'missing';
      try {
        const dir = await fs.opendir(p);
        await dir.close();
        status = 'accessible';
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        status = code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'denied';
      }
      probes.push({ id, status });
    }
    return {
      supported: true,
      access: accessFromProbes(probes),
      probes,
      enabled: settings.extendedStorageAccess,
      host,
      checkedAt,
    };
  }

  /** Standard media folders that exist, for the scan-mode picker. */
  async mediaFolderSuggestions(): Promise<string[]> {
    const out: string[] = [];
    for (const f of MEDIA_FOLDER_SUGGESTIONS) {
      const p = path.join(this.platform.homeDir, f);
      try {
        const st = await fs.lstat(p);
        if (st.isDirectory() && !st.isSymbolicLink()) out.push(p);
      } catch {
        /* absent */
      }
    }
    return out;
  }

  /**
   * Saved scan roots and exclusions are folders, not patterns. They must be absolute or
   * start with `~`: a relative entry (such as `node_modules` or a glob) would otherwise be
   * resolved against whatever folder the server happened to start in.
   */
  private resolveSettingsPath(p: string): string {
    const t = p.trim();
    if (!(t === '~' || t.startsWith('~/') || path.isAbsolute(t)))
      throw new AppError(
        'invalid-path',
        `"${t}" is not a folder path. Use an absolute path or one starting with ~/ (patterns are not supported).`,
      );
    return this.resolveUserPath(t);
  }

  /** Expand `~` and validate an absolute path supplied by the user. */
  resolveUserPath(p: string): string {
    try {
      return normalizeAbsolute(path.resolve(expandHome(p.trim(), this.platform.homeDir)));
    } catch (err) {
      throw new AppError('invalid-path', (err as Error).message);
    }
  }

  /** Scan roots: explicit > settings > conventional project folders that exist > home. */
  async defaultRoots(settings?: Settings): Promise<string[]> {
    const s = settings ?? (await this.getSettings());
    if (s.scanRoots.length) return s.scanRoots;
    const found: string[] = [];
    for (const r of this.platform.conventionalProjectRoots()) {
      try {
        const st = await fs.lstat(r);
        if (
          st.isDirectory() &&
          !st.isSymbolicLink() &&
          !found.some((f) => f.toLowerCase() === r.toLowerCase())
        )
          found.push(r);
      } catch {
        /* not present */
      }
    }
    return found.length ? found : [this.platform.homeDir];
  }

  policyOptions(settings: Settings, roots: string[]): PolicyOptions {
    return {
      platform: this.platform,
      allowedRoots: roots,
      riskPreference: settings.riskPreference,
    };
  }

  listScanners(settings: Settings): ScannerInfo[] {
    return this.registry.list().map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      description: s.description,
      platforms: [...s.platforms],
      supported: s.platforms.includes(this.platform.platform),
      enabled: s.optIn
        ? settings.enabledScanners.includes(s.id)
        : !settings.disabledScanners.includes(s.id),
      optIn: Boolean(s.optIn),
      detection: s.detection,
      permissions: s.permissions,
      riskPolicy: s.riskPolicy,
      cleanupStrategy: s.cleanupStrategy,
      regeneration: s.regeneration,
    }));
  }

  // ------------------------------------------------------------ scanning

  /**
   * The scan this process is busy with, including the short window after scanning
   * while its result is being saved (`finishing`). Use `liveScan` for what a newly
   * connected page should show as in progress.
   */
  get activeScan(): {
    scanId: string;
    startedAt: string;
    events: readonly ScanEvent[];
    finishing: boolean;
  } | null {
    return this.active
      ? {
          scanId: this.active.scanId,
          startedAt: this.active.startedAt,
          events: this.active.events,
          finishing: Boolean(this.active.finishing),
        }
      : null;
  }

  /**
   * The scan a page should show live progress for: null once scanning has ended, even
   * while the result is still being saved. Its "finished" event has already been sent,
   * so a page that connects now would otherwise wait for it forever (#52). The result
   * is already the latest scan at that point.
   */
  get liveScan(): { scanId: string; startedAt: string; events: readonly ScanEvent[] } | null {
    const a = this.activeScan;
    return a && !a.finishing
      ? { scanId: a.scanId, startedAt: a.startedAt, events: a.events }
      : null;
  }

  async startScan(
    req: ScanRequest = {},
    opts: {
      signal?: AbortSignal;
      onEvent?: (e: ScanEvent) => void;
      /**
       * Launch scan: exactly these roots (may be empty: caches only) and no opt-in scanners,
       * except the media scanner over the saved media locations when `media` is set.
       */
      launch?: { roots: string[]; media?: boolean; disk?: boolean };
    } = {},
  ): Promise<{ scanId: string; done: Promise<ScanResult> }> {
    if (this.executing) throw new AppError('busy', 'Cleanup running', 409);
    if (this.active || this.starting)
      throw new AppError('scan-in-progress', 'A scan is already running', 409);
    this.starting = true;
    try {
      return await this.startScanUnlocked(req, opts);
    } finally {
      this.starting = false;
    }
  }

  /**
   * Folders the launch scan searches for projects: the configured scan roots, else the
   * conventional project folders that exist. Never the whole home folder: with none of
   * those present the launch scan checks only the known cache locations.
   */
  async launchRoots(settings?: Settings): Promise<string[]> {
    const s = settings ?? (await this.getSettings());
    if (s.scanRoots.length) return s.scanRoots;
    const roots = await this.defaultRoots({ ...s, scanRoots: [] });
    return roots.length === 1 && roots[0] === this.platform.homeDir ? [] : roots;
  }

  /**
   * What the launch scan will read, so it can be disclosed before it starts (the CLI prints
   * it before the browser opens): project folders, plus the media locations unless the user
   * chose a developer-only launch scan. Known cache locations are always checked.
   */
  async launchPlan(settings?: Settings): Promise<{
    enabled: boolean;
    mode: 'full' | 'developer';
    roots: string[];
    mediaRoots: string[];
  }> {
    const s = settings ?? (await this.getSettings());
    const roots = await this.launchRoots(s);
    const full = s.launchScanMode === 'full';
    const mediaRoots = full ? await this.mediaRoots(s).catch(() => []) : [];
    return { enabled: s.autoScanOnLaunch, mode: full ? 'full' : 'developer', roots, mediaRoots };
  }

  /**
   * The read-only scan the dashboard starts when it opens. Claimed once per process, so
   * a refresh, a reconnect or a second tab joins the running scan or sees its result
   * instead of starting another. Never starts cleanup; the only opt-in scanner it runs is the
   * media scanner (full launch scan, the default), which never selects anything.
   */
  autoScan(): Promise<AutoScanStatus> {
    if (this.launchScan) {
      return this.launchScan.then(async (first) => {
        if (first.state === 'disabled') return first;
        const { roots, mediaRoots, personalScannersIncluded } = first;
        // A scan that is only saving its result has finished: report it as already run.
        const a = this.liveScan;
        return a
          ? { state: 'running', scanId: a.scanId, roots, mediaRoots, personalScannersIncluded }
          : {
              state: 'already-ran',
              scanId: this.launchScanId,
              roots,
              mediaRoots,
              personalScannersIncluded,
            };
      });
    }
    const claim = (async (): Promise<AutoScanStatus> => {
      const settings = await this.getSettings();
      const { roots, mediaRoots } = await this.launchPlan(settings);
      // A full storage scan by default (developer storage plus the media locations), or
      // developer storage only when the user chose that in Settings.
      const media = settings.launchScanMode === 'full';
      const base = { roots, mediaRoots, personalScannersIncluded: media };
      if (!settings.autoScanOnLaunch) {
        this.launchScan = null; // turning it on later in this session can still start one
        return { ...base, state: 'disabled', scanId: null };
      }
      if (this.active || this.starting) {
        this.launchScanId = this.active?.scanId ?? null;
        return { ...base, state: 'running', scanId: this.launchScanId };
      }
      const { scanId, done } = await this.startScan({}, { launch: { roots, media } });
      done.catch(() => undefined);
      this.launchScanId = scanId;
      return { ...base, state: 'started', scanId };
    })();
    this.launchScan = claim;
    claim.catch(() => {
      this.launchScan = null;
    });
    return claim;
  }

  private async startScanUnlocked(
    req: ScanRequest,
    opts: {
      signal?: AbortSignal;
      onEvent?: (e: ScanEvent) => void;
      launch?: { roots: string[]; media?: boolean; disk?: boolean };
    },
  ): Promise<{ scanId: string; done: Promise<ScanResult> }> {
    const settings = await this.getSettings();
    const mode = opts.launch
      ? opts.launch.disk
        ? 'disk'
        : opts.launch.media
          ? 'full'
          : 'developer'
      : (req.mode ?? null);
    // Media & Personal scans list only the media locations: no project discovery.
    const roots =
      mode === 'media'
        ? []
        : opts.launch
          ? opts.launch.roots
          : req.roots?.length
            ? req.roots.map((r) => this.resolveUserPath(r))
            : await this.defaultRoots(settings);
    const wantsMedia =
      mode === 'media' ||
      mode === 'full' ||
      mode === 'disk' ||
      (mode === null && settings.enabledScanners.includes('large-files')) ||
      Boolean(req.scanners?.includes('large-files'));
    const media = wantsMedia
      ? {
          roots: await this.mediaRoots(settings, req.mediaRoots),
          minBytes: settings.mediaMinBytes,
        }
      : undefined;
    const enabledScanners = opts.launch
      ? opts.launch.media || opts.launch.disk
        ? ['large-files']
        : []
      : mode === 'developer'
        ? settings.enabledScanners.filter((id) => !PERSONAL_SCANNERS.includes(id))
        : mode === 'full' || mode === 'disk'
          ? [...new Set([...settings.enabledScanners, 'large-files'])]
          : settings.enabledScanners;
    const inventory =
      mode === 'full' || mode === 'disk' ? await this.inventoryScope(settings, mode) : undefined;
    const scannerIds =
      mode === 'media' && !req.scanners?.length
        ? PERSONAL_SCANNERS.filter(
            (id) => id === 'large-files' || settings.enabledScanners.includes(id),
          )
        : req.scanners;
    for (const s of req.scanners ?? [])
      if (!this.registry.has(s)) throw new AppError('unknown-scanner', `Unknown scanner: ${s}`);
    const controller = new AbortController();
    opts.signal?.addEventListener('abort', () => controller.abort(), { once: true });
    const scanId = randomId('scan');
    const events: ScanEvent[] = [];
    const exclusions = [...this.platform.defaultExclusions(), ...settings.exclusions];
    const done = runScan({
      scanId,
      registry: this.registry,
      policy: createSafetyPolicy(this.policyOptions(settings, roots)),
      platform: this.platform,
      runner: this.runner,
      toolVersion: this.toolVersion,
      roots,
      exclusions,
      categories: mode === 'media' ? undefined : req.categories,
      scannerIds,
      disabledScanners: settings.disabledScanners,
      enabledScanners,
      modeExcluded: mode === 'developer' ? [...PERSONAL_SCANNERS] : undefined,
      media,
      mediaExclusions: settings.exclusions,
      mode,
      inventory,
      concurrency: settings.concurrency,
      signal: controller.signal,
      onEvent: (e) => {
        if (e.type !== 'candidate') events.push(e);
        if (events.length > 2000) events.splice(0, events.length - 2000);
        opts.onEvent?.(e);
        this.events.emit('scan', e);
      },
    })
      .then(async (result) => {
        // From here on a Cancel cannot change anything: cancelScan() says so.
        if (this.active?.scanId === scanId) this.active.finishing = true;
        if (controller.signal.aborted && result.status === 'completed') {
          // The cancel arrived after the last scanner finished: say so instead of
          // implying the scan stopped early. The results are complete.
          result.warnings.push({
            code: 'other',
            message: LATE_CANCEL_MESSAGE,
            path: null,
            scannerId: null,
          });
          result.warningCount = result.warnings.length;
        }
        this.lastScan = result;
        const profileFile = process.env.DSA_INVENTORY_PROFILE;
        if (profileFile && inventory?.profile)
          await fs
            .writeFile(
              profileFile,
              JSON.stringify(
                {
                  mode,
                  threadpool: process.env.UV_THREADPOOL_SIZE ?? '4',
                  durationMs: result.durationMs,
                  inventoryMs: result.inventory?.durationMs ?? null,
                  ...inventory.profile,
                },
                null,
                1,
              ),
            )
            .catch(() => undefined);
        await this.lastScanStore.save(result).catch(() => undefined);
        await this.recordScan(result, settings).catch(() => undefined);
        return result;
      })
      .finally(() => {
        this.active = null;
        // Pages that connected after the "finished" event learn here that the scan is
        // over and its result and history entry are saved.
        this.events.emit('scan-settled', { scanId });
      });
    this.active = { scanId, controller, startedAt: this.now().toISOString(), events, done };
    return { scanId, done };
  }

  /**
   * Cancel the running scan. Returns false when there is none, or when it has already
   * finished scanning and is only saving its (complete) result.
   */
  cancelScan(): boolean {
    if (!this.active || this.active.finishing) return false;
    this.active.controller.abort();
    return true;
  }

  /** Resolves once the running scan, if any, has finished and saved its result. */
  async settle(): Promise<void> {
    await this.active?.done.catch(() => undefined);
  }

  async getLastScan(): Promise<ScanResult | null> {
    if (this.lastScan) return this.lastScan;
    const { value } = await this.lastScanStore.load();
    this.lastScan = value ?? null;
    return this.lastScan;
  }

  // ------------------------------------------------------------ cleanup

  private checkoutApproval?: {
    session: string;
    key: string;
    digest: string;
    expires: number;
    root: string;
    scanId: string;
  };
  async checkout(
    session: string,
    req: { root: string; scanId: string; key?: string; confirm?: string },
  ) {
    if (this.executing || this.active || this.starting)
      throw new AppError('busy', 'Wait for scan or cleanup', 409);
    this.executing = true;
    try {
      const scan = this.lastScan;
      const c = scan?.inventory?.checkouts?.find((x) => x.root === req.root);
      const old = this.checkoutApproval;
      this.checkoutApproval = undefined;
      if (
        !scan ||
        scan.scanId !== req.scanId ||
        !c ||
        scan.inventory?.checkouts?.some((x) => x.root !== c.root && isWithin(x.root, c.root))
      )
        throw new AppError('unsafe', 'Rescan or review nested projects', 409);
      const s = await this.getSettings(),
        policy = this.policyOptions(s, scan.roots);
      const info = await inspectCheckout(c, policy, s.exclusions).catch(() => null);
      if (!info) throw new AppError('unsafe', 'Cannot verify project safely', 409);
      if (!req.key) {
        const key = randomId('checkout');
        this.checkoutApproval = {
          session,
          key,
          digest: info.digest,
          expires: Date.now() + 120000,
          root: c.root,
          scanId: req.scanId,
        };
        return {
          key,
          branches: info.branches,
          stash: info.stash,
          remote: info.remote,
          count: info.count,
          moved: false,
        };
      }
      if (
        !old ||
        old.key !== req.key ||
        old.session !== session ||
        old.root !== c.root ||
        old.scanId !== req.scanId ||
        old.expires < Date.now() ||
        old.digest !== info.digest ||
        req.confirm !== 'TRASH ' + path.basename(c.root) ||
        this.lastScan !== scan ||
        !(await verifyTarget(c.root, info.identity, policy)).ok
      )
        throw new AppError('stale', 'Run preview again', 409);
      const moved = await moveToTrash(c.root, this.platform.trashDir!, this.now());
      if (!moved.ok) throw new AppError('failed', 'Could not move checkout to Trash', 409);
      this.plans.clear();
      this.lastScan = null;
      await this.lastScanStore.delete();
      return { moved: true };
    } finally {
      this.executing = false;
    }
  }

  async createPlan(req: PlanRequest): Promise<CleanupPlan> {
    const scan = await this.getLastScan();
    if (!scan || scan.scanId !== req.scanId)
      throw new AppError(
        'stale-scan',
        'The plan must be based on the latest scan; rescan and try again',
        409,
      );
    const settings = await this.getSettings();
    const plan = await createPlan({
      scan,
      candidateIds: req.candidateIds,
      mode: req.mode,
      policy: this.policyOptions(settings, scan.roots),
      now: this.now(),
    });
    this.plans.set(plan.planId, plan);
    if (this.plans.size > 50) this.plans.delete(this.plans.keys().next().value!);
    return plan;
  }

  getPlan(planId: string): CleanupPlan | undefined {
    return this.plans.get(planId);
  }

  async executePlan(
    approvalInput: Approval,
    opts: { signal?: AbortSignal; onEvent?: (e: CleanupEvent) => void } = {},
  ): Promise<ExecutionReport> {
    const approval = Approval.parse(approvalInput);
    const plan = this.plans.get(approval.planId);
    if (!plan) throw new AppError('unknown-plan', 'Unknown or expired plan', 404);
    if (this.executing)
      throw new AppError('execution-in-progress', 'Another cleanup is running', 409);
    if (this.active)
      throw new AppError('scan-in-progress', 'Wait for the running scan to finish', 409);
    const scan = await this.getLastScan();
    const settings = await this.getSettings();
    if (this.executing || scan !== this.lastScan) throw new AppError('busy', 'Review again', 409);
    this.executing = true;
    try {
      const report = await executePlan(plan, approval, {
        platform: this.platform,
        runner: this.runner,
        policy: this.policyOptions(settings, scan?.roots ?? []),
        projectRoots: new Set(scan?.projects.map((p) => p.root) ?? []),
        executedPlans: this.executedPlans,
        signal: opts.signal,
        now: this.now,
        onEvent: (e) => {
          opts.onEvent?.(e);
          this.events.emit('cleanup', e);
        },
      });
      await this.recordCleanup(report, settings).catch(() => undefined);
      if (!report.dryRun) await this.reconcileLastScan(report).catch(() => undefined);
      return report;
    } catch (err) {
      if (err instanceof Error && err.name === 'ApprovalError')
        throw new AppError((err as Error & { code: string }).code, err.message, 409);
      throw err;
    } finally {
      this.executing = false;
    }
  }

  /**
   * Remove successfully cleaned candidates from the latest scan so selection,
   * totals, project summaries and badges never count items that are gone.
   */
  private async reconcileLastScan(report: ExecutionReport): Promise<void> {
    const scan = await this.getLastScan();
    if (!scan || scan.scanId !== report.scanId) return;
    const done = new Set(
      report.results.filter((r) => r.status === 'succeeded').map((r) => r.candidateId),
    );
    const next = reconcileScanAfterCleanup(scan, done);
    if (next === scan) return;
    this.lastScan = next;
    await this.lastScanStore.save(next);
  }

  // ------------------------------------------------------------ history

  async getHistory(): Promise<History> {
    const { value, recoveredFrom } = await this.historyStore.load();
    if (recoveredFrom)
      this.notices.push(`History file was corrupted and has been reset (backup: ${recoveredFrom})`);
    return value;
  }

  /** Compare two saved scans by id (order does not matter). Null when either is missing. */
  async compareScans(a: string, b: string): Promise<ScanComparison | null> {
    const h = await this.getHistory();
    const x = h.scans.find((s) => s.scanId === a);
    const y = h.scans.find((s) => s.scanId === b);
    return x && y ? compareScans(x, y, h.cleanups) : null;
  }

  async clearHistory(): Promise<void> {
    await this.historyStore.save(History.parse({}));
    await this.lastScanStore.delete();
    this.lastScan = null;
  }

  private prune(h: History, settings: Settings): History {
    const cutoff = this.now().getTime() - settings.historyRetentionDays * 86_400_000;
    return {
      ...h,
      scans: h.scans.filter((s) => Date.parse(s.startedAt) >= cutoff).slice(-200),
      cleanups: h.cleanups.filter((c) => Date.parse(c.startedAt) >= cutoff).slice(-200),
    };
  }

  private async recordScan(r: ScanResult, settings: Settings): Promise<void> {
    const entry: ScanHistoryEntry = {
      scanId: r.scanId,
      startedAt: r.startedAt,
      durationMs: r.durationMs,
      status: r.status,
      partial: r.partial,
      roots: r.roots,
      candidateCount: r.totals.candidateCount,
      allocatedBytes: r.totals.allocatedBytes,
      reclaimableBytes: r.totals.reclaimableBytes,
      projectCount: r.projects.length,
      warningCount: r.warningCount,
      snapshot: buildSnapshot(r),
      coverage: coverageSummary(
        r,
        this.platform.platform === 'darwin' ? settings.extendedStorageAccess : null,
      ),
    };
    const h = await this.getHistory();
    await this.historyStore.save(this.prune({ ...h, scans: [...h.scans, entry] }, settings));
  }

  private async recordCleanup(r: ExecutionReport, settings: Settings): Promise<void> {
    const count = (s: string) => r.results.filter((x) => x.status === s).length;
    const entry: CleanupHistoryEntry = {
      executionId: r.executionId,
      planId: r.planId,
      scanId: r.scanId,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      mode: r.mode,
      dryRun: r.dryRun,
      status: r.status,
      actionCount: r.results.length,
      succeeded: count('succeeded'),
      failed: count('failed'),
      skipped: count('skipped') + count('cancelled'),
      estimatedBytes: r.estimatedBytes,
      estimatedSucceededBytes: r.estimatedSucceededBytes,
      breakdown: r.breakdown,
      measuredRecoveredBytes: r.disk?.measuredRecoveredBytes ?? null,
      results: r.results,
    };
    const h = await this.getHistory();
    await this.historyStore.save(this.prune({ ...h, cleanups: [...h.cleanups, entry] }, settings));
  }

  async ensureDataDir(): Promise<void> {
    await ensurePrivateDir(this.platform.dataDir);
  }

  /** True if `p` is inside any configured root or the home directory (for reveal-in-Finder). */
  async isKnownCandidatePath(p: string): Promise<boolean> {
    const scan = await this.getLastScan();
    if (!scan) return false;
    const known =
      scan.candidates.some((c) => c.path === p) || scan.projects.some((x) => x.root === p);
    return (
      known &&
      [this.platform.homeDir, ...scan.roots, ...scan.mediaRoots].some((r) => isWithin(p, r))
    );
  }

  // ------------------------------------------------------------ media previews (#105)

  /**
   * The file behind a media preview or "Open": only a personal media file of the latest
   * scan, looked up by candidate id (never a path from the request). Re-checked now:
   * still a regular file (not a link) at a canonical path with no linked parent folder,
   * inside the home folder or an authorised media location.
   */
  async mediaTarget(candidateId: string): Promise<MediaTarget> {
    const scan = await this.getLastScan();
    const c = scan?.candidates.find((x) => x.id === candidateId);
    if (!scan || !c || !c.personalData || c.kind !== 'file' || !c.path || !c.media)
      throw new AppError('unknown-item', 'Not a media file of the latest scan', 404);
    const roots = [this.platform.homeDir, ...scan.mediaRoots];
    if (!roots.some((r) => isWithin(c.path!, r) && c.path !== r))
      throw new AppError('unknown-item', 'Not a media file of the latest scan', 404);
    let st;
    try {
      st = await fs.lstat(c.path);
    } catch {
      throw new AppError('not-found', 'This file no longer exists', 404);
    }
    if (!st.isFile()) throw new AppError('not-a-file', 'Not a regular file', 409);
    try {
      if ((await fs.realpath(c.path)) !== c.path)
        throw new AppError('invalid-path', 'The path goes through a link', 409);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('not-found', 'This file no longer exists', 404);
    }
    return { path: c.path, size: st.size, extension: c.media.extension, kind: c.media.kind };
  }

  // ------------------------------------------------------------ file explorer (read-only)

  private async browseDeps(): Promise<BrowseDeps> {
    const scan = await this.getLastScan();
    const settings = await this.getSettings();
    const roots: string[] = [];
    for (const r of [this.platform.homeDir, ...(scan?.roots ?? []), ...settings.scanRoots])
      if (!roots.includes(r)) roots.push(r);
    return { platform: this.platform, roots, candidates: scan?.candidates ?? [] };
  }

  /** List one directory. Browsing never changes cleanup eligibility. */
  async browse(p: string | undefined, showHidden: boolean): Promise<BrowseResult> {
    const deps = await this.browseDeps();
    const start = p ?? (await this.getLastScan())?.roots[0] ?? this.platform.homeDir;
    try {
      return await browseDirectory(start, showHidden, deps);
    } catch (err) {
      if (err instanceof BrowseError) throw new AppError(err.code, err.message, 403);
      throw err;
    }
  }

  async measure(p: string): Promise<MeasureResult> {
    try {
      return await measureDirectory(p, await this.browseDeps());
    } catch (err) {
      if (err instanceof BrowseError) throw new AppError(err.code, err.message, 403);
      throw err;
    }
  }

  /** Folders and files listed by the latest scan's storage inventory (read-only reveal). */
  private isStorageInventoryPath(p: string): boolean {
    const inv = this.lastScan?.inventory;
    if (!inv) return false;
    return (
      inv.directories.some((d) => d.path === p) ||
      inv.largestFiles.some((f) => f.path === p) ||
      inv.unscanned.some((u) => u.path === p) ||
      inv.trashPath === p
    );
  }

  /** Reveal in Finder is allowed for scan results, inventoried apps, duplicate results and anything the explorer may list. */
  async isRevealablePath(p: string): Promise<boolean> {
    return (
      (await this.isKnownCandidatePath(p)) ||
      Boolean(this.inventory?.apps.some((a) => a.path === p)) ||
      Boolean(this.duplicates?.groups.some((g) => g.files.some((f) => f.path === p))) ||
      this.isStorageInventoryPath(p) ||
      isBrowsablePath(p, await this.browseDeps())
    );
  }

  // ------------------------------------------------------------ applications (#67, read-only)

  /**
   * Installed Applications inventory. Kept in memory only (it lists personal software, so
   * it is never written to history or exports). Concurrent callers share one run.
   */
  async applications(opts: { refresh?: boolean } = {}): Promise<ApplicationInventory> {
    if (this.inventory && !opts.refresh) return this.inventory;
    this.inventoryRun ??= inventoryApplications({
      platform: this.platform,
      runner: this.runner,
      caskroomDirs: this.caskroomDirs,
    }).finally(() => {
      this.inventoryRun = null;
    });
    this.inventory = await this.inventoryRun;
    return this.inventory;
  }

  /**
   * PNG icon of an app in the current inventory, by its id (never by a path from the
   * browser). Null when the app has no PNG icon; the dashboard then draws its own tile.
   */
  async appIcon(id: string): Promise<Buffer | null> {
    const app = this.inventory?.apps.find((a) => a.id === id);
    if (!app) throw new AppError('unknown-item', 'Not an app of the current inventory', 404);
    if (this.icons.has(id)) return this.icons.get(id)!;
    const png = await appIconPng(app.path, this.runner);
    if (this.icons.size >= 500) this.icons.clear();
    this.icons.set(id, png);
    return png;
  }

  /** Fresh, unmeasured assessment of specific bundles (used right before acting). */
  private async assessApps(paths: string[]): Promise<Map<string, InstalledApplication>> {
    const inv = await inventoryApplications({
      platform: this.platform,
      runner: this.runner,
      caskroomDirs: this.caskroomDirs,
      onlyPaths: paths,
      measure: false,
    });
    return new Map(inv.apps.map((a) => [a.path, a]));
  }

  /**
   * Review (dry run) for moving apps the user ticked to the Trash. Nothing changes here.
   * Each app is re-assessed and checked by the safety policy; the plan records its identity.
   */
  async planAppRemoval(req: AppRemovalRequest): Promise<AppRemovalPlan> {
    const inv = this.inventory;
    if (!inv) throw new AppError('no-inventory', 'Open the Applications list first.', 409);
    const chosen = [...new Set(req.appIds)].map((id) => {
      const a = inv.apps.find((x) => x.id === id);
      if (!a)
        throw new AppError('unknown-app', 'An app in your selection is no longer listed.', 409);
      return a;
    });
    const fresh = await this.assessApps(chosen.map((a) => a.path));
    const items: AppRemovalPlan['items'] = [];
    const prints = new Map<string, FileFingerprint | null>();
    for (const a of chosen) {
      const fp = await fingerprint(a.path);
      prints.set(a.id, fp);
      const v = await verifyAppRemoval(a.path, fresh.get(a.path) ?? null, fp, this.platform);
      items.push({
        appId: a.id,
        name: a.name,
        path: a.path,
        sizeBytes: a.sizeBytes,
        ok: v.ok,
        reason: v.reason,
      });
    }
    const n = items.filter((i) => i.ok).length;
    const created = this.now();
    const plan: AppRemovalPlan = {
      planId: randomId('apps'),
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + PLAN_TTL_MS).toISOString(),
      confirmation: `move ${n} app${n === 1 ? '' : 's'} to trash`,
      items,
    };
    this.appPlans.set(plan.planId, { plan, prints });
    return plan;
  }

  /**
   * Move the reviewed apps to the Trash after the typed confirmation. Every app is
   * re-assessed and re-verified immediately before its move; a plan runs once.
   */
  async removeApps(approval: AppRemovalApproval): Promise<AppRemovalReport> {
    const entry = this.appPlans.get(approval.planId);
    if (!entry)
      throw new AppError(
        'unknown-plan',
        'This review has expired or was already used. Review again.',
        409,
      );
    const { plan, prints } = entry;
    if (this.now().getTime() > Date.parse(plan.expiresAt)) {
      this.appPlans.delete(plan.planId);
      throw new AppError('plan-expired', 'This review has expired. Review again.', 409);
    }
    if (approval.confirmation.trim().toLowerCase() !== plan.confirmation)
      throw new AppError('confirmation-mismatch', `Type "${plan.confirmation}" to confirm.`, 400);
    if (!plan.items.some((i) => i.ok))
      throw new AppError('nothing-to-do', 'No app in this review can be moved to the Trash.', 400);
    this.appPlans.delete(plan.planId); // single use, even if something below fails

    const results: AppRemovalReport['results'] = [];
    const todo = plan.items.filter((i) => i.ok);
    const fresh = await this.assessApps(todo.map((i) => i.path));
    for (const i of plan.items) {
      const base = { appId: i.appId, name: i.name, sizeBytes: i.sizeBytes, trashedTo: null };
      if (!i.ok) {
        results.push({ ...base, status: 'skipped', reason: i.reason });
        continue;
      }
      const v = await verifyAppRemoval(
        i.path,
        fresh.get(i.path) ?? null,
        prints.get(i.appId) ?? null,
        this.platform,
      );
      if (!v.ok) {
        results.push({ ...base, status: 'skipped', reason: v.reason });
        continue;
      }
      const r = await moveToTrash(i.path, this.platform.trashDir!, this.now());
      results.push(
        r.ok
          ? { ...base, status: 'moved-to-trash', reason: null, trashedTo: r.trashedTo }
          : { ...base, status: 'failed', reason: r.reason },
      );
    }
    this.inventory = null; // the list is stale now
    return { planId: plan.planId, results };
  }

  // ------------------------------------------------------------ duplicates (#62, read-only)

  /**
   * Find duplicate files under the given folders (default: the scan roots). Report only:
   * results stay in memory and are never selected for cleanup. One search at a time.
   */
  async findDuplicates(req: DuplicateRequest): Promise<DuplicateReport> {
    if (this.duplicateRun)
      throw new AppError('busy', 'A duplicate search is already running.', 409);
    const settings = await this.getSettings();
    const roots = req.roots?.length
      ? req.roots.map((r) => this.resolveUserPath(r))
      : await this.defaultRoots(settings);
    // Personal folders such as Downloads or Pictures are protected from cleanup, but this
    // search only reads them: allowed when they pass the same checks as media locations.
    const mediaOk = new Set(
      (await this.checkMediaRoots(roots)).roots.filter((c) => c.status === 'ok').map((c) => c.path),
    );
    for (const r of roots)
      if (
        r === path.parse(r).root ||
        (!mediaOk.has(r) &&
          this.platform.protectedPaths().some((p) => p === r && p !== this.platform.homeDir))
      )
        throw new AppError('invalid-path', `"${r}" is a system location and cannot be searched.`);
    const controller = new AbortController();
    this.duplicateRun = controller;
    try {
      this.duplicates = await findDuplicates({
        roots,
        exclusions: [...this.platform.defaultExclusions(), ...settings.exclusions],
        minBytes: req.minBytes,
        signal: controller.signal,
        concurrency: Math.min(4, settings.concurrency),
        now: this.now,
      });
      return this.duplicates;
    } finally {
      this.duplicateRun = null;
    }
  }

  /** The last duplicate report of this process (kept in memory only), or null. */
  latestDuplicates(): DuplicateReport | null {
    return this.duplicates ?? null;
  }

  cancelDuplicates(): boolean {
    if (!this.duplicateRun) return false;
    this.duplicateRun.abort();
    return true;
  }
}

export { BROWSE_MAX_ENTRIES } from './browse.ts';

/**
 * The app macOS asks about for Full Disk Access: the terminal or editor the analyzer runs
 * in (TERM_PROGRAM), or null when it cannot be told.
 */
/**
 * Home folders macOS protects with Full Disk Access (TCC). Listing them without that
 * permission fails silently (no prompt). Desktop, Documents and Downloads are not here:
 * they have their own one-time prompt and are part of every deep scan.
 */
export const FULL_DISK_ACCESS_HOME: readonly string[] = [
  '.Trash',
  'Library/Mail',
  'Library/Messages',
  'Library/Safari',
  'Library/Cookies',
  'Library/HomeKit',
  'Library/IdentityServices',
  'Library/Suggestions',
  'Library/PersonalizationPortrait',
  'Library/Metadata/CoreSpotlight',
  'Library/Calendars',
  'Library/Application Support/AddressBook',
  'Library/Application Support/CallHistoryDB',
  'Library/Application Support/CallHistoryTransactions',
  'Library/Application Support/Knowledge',
  'Library/Application Support/com.apple.TCC',
];
/** System locations protected the same way (full disk analysis only). */
export const FULL_DISK_ACCESS_SYSTEM: readonly string[] = [
  '/Library/Application Support/com.apple.TCC',
];

/** Protected locations the access check opens (never listed): id → home-relative path. */
const ACCESS_PROBES: ReadonlyArray<readonly [string, string]> = [
  ['trash', '.Trash'],
  ['mail', 'Library/Mail'],
  ['messages', 'Library/Messages'],
  ['safari', 'Library/Safari'],
  ['tcc', 'Library/Application Support/com.apple.TCC'],
];

/** Summarise probe results: every existing location readable, some, none, or nothing to try. */
export function accessFromProbes(
  probes: ReadonlyArray<{ status: 'accessible' | 'denied' | 'missing' }>,
): 'granted' | 'partial' | 'denied' | 'unknown' {
  const tried = probes.filter((p) => p.status !== 'missing');
  if (!tried.length) return 'unknown';
  const ok = tried.filter((p) => p.status === 'accessible').length;
  return ok === tried.length ? 'granted' : ok === 0 ? 'denied' : 'partial';
}

const TERM_PROGRAMS: Record<string, string> = {
  Apple_Terminal: 'Terminal',
  'iTerm.app': 'iTerm',
  vscode: 'Visual Studio Code',
  WarpTerminal: 'Warp',
  ghostty: 'Ghostty',
  WezTerm: 'WezTerm',
  Hyper: 'Hyper',
  Tabby: 'Tabby',
};
const BUNDLES: Record<string, string> = {
  'com.apple.Terminal': 'Terminal',
  'com.googlecode.iterm2': 'iTerm',
  'com.microsoft.VSCode': 'Visual Studio Code',
  'com.microsoft.VSCodeInsiders': 'Visual Studio Code - Insiders',
  'com.todesktop.230313mzl4w4u92': 'Cursor',
  'com.exafunction.windsurf': 'Windsurf',
  'dev.zed.Zed': 'Zed',
  'dev.warp.Warp-Stable': 'Warp',
  'com.mitchellh.ghostty': 'Ghostty',
  'com.github.wez.wezterm': 'WezTerm',
  'co.zeit.hyper': 'Hyper',
  'com.jetbrains.intellij': 'IntelliJ IDEA',
  'com.jetbrains.WebStorm': 'WebStorm',
  'com.anthropic.claudefordesktop': 'Claude',
};

/**
 * The app macOS asks about Full Disk Access for this process: the app that started the
 * analyzer (Terminal, iTerm, an editor's terminal, Claude, …), never assumed. Two signals:
 * TERM_PROGRAM (set by terminals) and __CFBundleIdentifier (set by macOS for the app that
 * launched the shell). One signal, or two that agree: likely. Two that disagree (for example
 * a terminal multiplexer or an app started from another app): uncertain.
 */
export function permissionHostInfo(env: NodeJS.ProcessEnv): {
  name: string | null;
  confidence: 'likely' | 'uncertain' | 'unknown';
  alternatives: string[];
} {
  const tp = env.TERM_PROGRAM;
  const id = env.__CFBundleIdentifier;
  const fromBundle = id ? (BUNDLES[id] ?? id) : null;
  let fromTerm = tp ? (TERM_PROGRAMS[tp] ?? (tp === 'tmux' || tp === 'screen' ? null : tp)) : null;
  // Editors built on VS Code also report TERM_PROGRAM=vscode: the bundle tells which one.
  if (tp === 'vscode' && fromBundle && fromBundle !== 'Visual Studio Code') fromTerm = fromBundle;
  if (tp === 'vscode' && !fromBundle && env.CURSOR_TRACE_ID) fromTerm = 'Cursor';
  if (fromTerm && fromBundle && fromTerm !== fromBundle)
    return { name: fromBundle, confidence: 'uncertain', alternatives: [fromTerm] };
  const name = fromBundle ?? fromTerm;
  if (!name) return { name: null, confidence: 'unknown', alternatives: [] };
  return { name, confidence: 'likely', alternatives: [] };
}

/** The host app's name, when it can be told (recorded on scan results). */
export function permissionHost(env: NodeJS.ProcessEnv): string | null {
  return permissionHostInfo(env).name;
}
