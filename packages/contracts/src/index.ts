/**
 * Shared, versioned domain contracts for Developer Storage Analyzer.
 *
 * Every structure that crosses a boundary (scanner -> engine, engine -> CLI/JSON,
 * server -> dashboard, persistence) is described here once as a Zod schema, and the
 * TypeScript type is derived from it. Nothing in this package touches the filesystem.
 */
import { z } from 'zod';
import { MEDIA_KINDS } from './media.ts';
import { STORAGE_CATEGORIES } from './storage.ts';

export const SCHEMA_VERSION = 1 as const;

export const RISK_LEVELS = ['low', 'medium', 'high', 'protected'] as const;
export const RiskLevel = z.enum(RISK_LEVELS);
export type RiskLevel = z.infer<typeof RiskLevel>;

export const CATEGORIES = [
  'node',
  'package-cache',
  'build-artifacts',
  'docker',
  'xcode',
  'homebrew',
  'ide',
  'android',
  'python',
  'jvm',
  'rust',
  'go',
  'ruby',
  'mobile',
  'languages',
  'test-tools',
  'browser-caches',
  'devops',
  'design',
  'ai',
  'runtimes',
  'app-leftovers',
  'large-files',
  'backups',
  'other',
] as const;
export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

export const CATEGORY_LABELS: Record<Category, string> = {
  node: 'Node.js dependencies',
  'package-cache': 'Package manager caches',
  'build-artifacts': 'Build artifacts',
  docker: 'Docker',
  xcode: 'Xcode & simulators',
  homebrew: 'Homebrew',
  ide: 'IDE & editor caches',
  android: 'Android tooling',
  python: 'Python',
  jvm: 'Gradle & Maven',
  rust: 'Rust & Cargo',
  go: 'Go',
  ruby: 'Ruby',
  mobile: 'Mobile tooling',
  languages: 'More languages',
  'test-tools': 'Browser & test tools',
  'browser-caches': 'Browser caches',
  devops: 'DevOps & VMs',
  design: 'Design & creative tools',
  ai: 'AI tools & models',
  runtimes: 'SDKs & runtimes',
  'app-leftovers': 'App leftovers',
  'large-files': 'Media & large files',
  backups: 'Device backups',
  other: 'Other',
};

/** Personal files: discovered only by opt-in scanners and reviewed separately from developer cleanup. */
export const PERSONAL_CATEGORIES: readonly Category[] = ['large-files', 'backups'];

/**
 * Categories that are never preselected, whatever the risk preference: personal files,
 * phone backups, application data, AI model weights and installed runtimes.
 */
export const NEVER_AUTO_SELECT_CATEGORIES: readonly Category[] = [
  'large-files',
  'backups',
  'app-leftovers',
  'ai',
  'runtimes',
  // Opt-in browser caches (#86): the browser must be quit first, so always the user's pick.
  'browser-caches',
];

export const Platform = z.enum(['darwin', 'linux', 'win32']);
export type Platform = z.infer<typeof Platform>;

/** How trustworthy a size figure is. Unknown sizes are `null`, never `0`. */
export const SizeAccuracy = z.enum(['exact', 'partial', 'estimated', 'unknown']);
export type SizeAccuracy = z.infer<typeof SizeAccuracy>;

export const CleanupMethod = z.enum(['trash', 'delete', 'native', 'none']);
export type CleanupMethod = z.infer<typeof CleanupMethod>;

export const NativeCommand = z.object({
  /** Allowlisted adapter id, e.g. `npm-cache-clean`. Never a free-form command line. */
  adapterId: z.string().min(1),
  /** Validated parameters for adapters that need one (e.g. a model name). */
  params: z.array(z.string()).max(4).default([]),
  /** Human readable preview of what will run, e.g. `npm cache clean --force`. */
  preview: z.string(),
  description: z.string(),
});
export type NativeCommand = z.infer<typeof NativeCommand>;

export const Sizes = z.object({
  /** Sum of apparent file sizes (st_size). */
  logicalBytes: z.number().nonnegative().nullable(),
  /** Sum of allocated blocks (st_blocks * 512). Hard links counted once per scan. */
  allocatedBytes: z.number().nonnegative().nullable(),
  /** Bytes the scanner estimates would be released by cleanup. */
  reclaimableBytes: z.number().nonnegative().nullable(),
  /** Allocated bytes of files with more than one hard link (may not be freed). */
  sharedBytes: z.number().nonnegative().default(0),
  fileCount: z.number().int().nonnegative().nullable(),
  unreadableEntries: z.number().int().nonnegative().default(0),
  accuracy: SizeAccuracy,
});
export type Sizes = z.infer<typeof Sizes>;

export const ProjectRef = z.object({ id: z.string(), name: z.string(), root: z.string() });
export type ProjectRef = z.infer<typeof ProjectRef>;

export const Candidate = z.object({
  id: z.string().regex(/^[a-f0-9]{16}$/),
  scannerId: z.string(),
  category: Category,
  kind: z.enum(['directory', 'file', 'native']),
  /** Absolute local path (for filesystem candidates). */
  path: z.string().nullable(),
  /** Native resource id (e.g. `docker:build-cache`). */
  resourceId: z.string().nullable(),
  displayName: z.string(),
  project: ProjectRef.nullable(),
  sizes: Sizes,
  risk: RiskLevel,
  eligible: z.boolean(),
  /** Human explanation for the classification. */
  reason: z.string(),
  safetyNotes: z.array(z.string()),
  evidence: z.array(z.string()),
  modifiedAt: z.string().nullable(),
  cleanup: z.object({ method: CleanupMethod, native: NativeCommand.nullable() }),
  regeneration: z.string(),
  selectedByDefault: z.boolean(),
  /** Personal files (downloads, archives, backups): Trash only, never bulk-selected. */
  personalData: z.boolean().default(false),
  /** Heuristic confidence (0–100) with its explanation, for evidence-scored items. */
  confidence: z
    .object({ score: z.number().int().min(0).max(100), label: z.enum(['low', 'medium', 'high']) })
    .nullable()
    .default(null),
  /** Project artifact kind, used to keep project totals in sync after cleanup. */
  artifactKind: z.enum(['dependencies', 'build', 'cache']).nullable().default(null),
  /**
   * Dashboard "Recommended cleanup" verdict, decided by `packages/safety` after the scan.
   * Only verified low-risk, eligible, reproducible items are recommended. Results saved by
   * older versions have no verdict and are treated as not recommended.
   */
  recommendation: z
    .object({ recommended: z.boolean(), reason: z.string() })
    .default({ recommended: false, reason: 'Not evaluated by this version' }),
  /**
   * Media & Large Files (personal files only): kind from the file name and its lower-case
   * extension. Contents are never read to decide it. Null for everything else.
   */
  media: z
    .object({ kind: z.enum(MEDIA_KINDS), extension: z.string().max(16) })
    .nullable()
    .default(null),
});
export type Candidate = z.infer<typeof Candidate>;

export const Project = z.object({
  id: z.string(),
  name: z.string(),
  root: z.string(),
  technologies: z.array(z.string()),
  packageManager: z.string().nullable(),
  dependencyBytes: z.number().nonnegative(),
  buildBytes: z.number().nonnegative(),
  cacheBytes: z.number().nonnegative(),
  reclaimableBytes: z.number().nonnegative(),
  lastModifiedAt: z.string().nullable(),
  hasGit: z.boolean(),
  activitySignals: z.array(z.string()),
  candidateIds: z.array(z.string()),
  regeneration: z.array(z.string()),
});
export type Project = z.infer<typeof Project>;

export const ScanWarning = z.object({
  code: z.enum([
    'permission-denied',
    'not-found',
    'vanished',
    'symlink-skipped',
    'boundary-skipped',
    'tool-missing',
    'tool-error',
    'timeout',
    'unsupported',
    'excluded',
    'other',
  ]),
  message: z.string(),
  path: z.string().nullable(),
  scannerId: z.string().nullable(),
});
export type ScanWarning = z.infer<typeof ScanWarning>;

export const ScannerStatus = z.object({
  id: z.string(),
  name: z.string(),
  category: Category,
  status: z.enum(['ok', 'unsupported', 'unavailable', 'disabled', 'error', 'cancelled']),
  message: z.string().nullable(),
  candidateCount: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
});
export type ScannerStatus = z.infer<typeof ScannerStatus>;

export const DiskUsage = z.object({
  totalBytes: z.number().nonnegative(),
  freeBytes: z.number().nonnegative(),
  usedBytes: z.number().nonnegative(),
  mount: z.string(),
});
export type DiskUsage = z.infer<typeof DiskUsage>;

export const Totals = z.object({
  candidateCount: z.number().int().nonnegative(),
  logicalBytes: z.number().nonnegative(),
  allocatedBytes: z.number().nonnegative(),
  reclaimableBytes: z.number().nonnegative(),
  unknownSizeCount: z.number().int().nonnegative(),
  byCategory: z.record(
    z.string(),
    z.object({ count: z.number(), allocatedBytes: z.number(), reclaimableBytes: z.number() }),
  ),
  byRisk: z.record(
    z.string(),
    z.object({ count: z.number(), allocatedBytes: z.number(), reclaimableBytes: z.number() }),
  ),
  /** Personal files are counted here only, never in the developer totals above. */
  personal: z
    .object({ count: z.number(), allocatedBytes: z.number() })
    .default({ count: 0, allocatedBytes: 0 }),
});
export type Totals = z.infer<typeof Totals>;

export const ScanStatus = z.enum(['running', 'completed', 'cancelled', 'failed']);
export type ScanStatus = z.infer<typeof ScanStatus>;

/**
 * developer: Quick developer scan: projects, dependencies, caches, SDKs and tools only.
 * media: personal files, media, downloads, archives and large files in the authorised
 * media locations only (kept for compatibility).
 * full: Deep user storage scan: developer + media + an inventory of every accessible file
 * in the home folder (and any extra inventory roots).
 * disk: Full disk analysis: the deep scan plus every accessible file on the startup data
 * volume (one filesystem, read-only, no elevated privileges).
 */
export const ScanMode = z.enum(['developer', 'media', 'full', 'disk']);
export type ScanMode = z.infer<typeof ScanMode>;

const Bytes = z.object({
  files: z.number().int().nonnegative(),
  logicalBytes: z.number().nonnegative(),
  allocatedBytes: z.number().nonnegative(),
});
export const StorageCategorySchema = z.enum(STORAGE_CATEGORIES);

/**
 * Storage inventory (deep and full disk scans): every accessible file under the
 * inventory roots, measured from metadata only (lstat), each counted once.
 * Report-only: nothing here is selectable for cleanup.
 */
export const Checkout = z.object({
  root: z.string(),
  size: z.number().nullable(),
  git: z.number(),
  dependencies: z.number(),
  build: z.number(),
  modified: z.number(),
  hasGit: z.boolean(),
  dev: z.number(),
  ino: z.number(),
});
export type Checkout = z.infer<typeof Checkout>;
export const StorageInventory = z.object({
  checkouts: z.array(Checkout).optional(),
  /** Roots walked, in order, after removing roots nested in another root. */
  roots: z.array(
    z.object({
      path: z.string(),
      status: z.enum(['scanned', 'partial', 'denied', 'missing', 'excluded', 'cancelled']),
      allocatedBytes: z.number().nonnegative(),
    }),
  ),
  totals: Bytes.extend({
    directories: z.number().int().nonnegative(),
    /** Extra hard links to a file already counted (not counted again). */
    hardLinkDuplicates: z.object({ files: z.number(), allocatedBytes: z.number() }),
    /** Cloud files whose contents are not on this disk (size > 0, no allocated blocks). */
    cloudOnly: z.object({ files: z.number(), logicalBytes: z.number() }),
    symlinksNotFollowed: z.number().int().nonnegative(),
  }),
  /** Mutually exclusive: the sum of all categories equals totals. */
  categories: z.record(z.string(), Bytes),
  /** Folders at or above the size threshold (sizes include everything below them). */
  directories: z.array(
    z.object({
      path: z.string(),
      allocatedBytes: z.number().nonnegative(),
      logicalBytes: z.number().nonnegative(),
      files: z.number().int().nonnegative(),
      /** Largest category inside this folder. */
      topCategory: StorageCategorySchema.nullable(),
      /**
       * Allocated bytes of the largest categories inside this folder (at most four; the rest
       * is not split). Lets the Explorer drill from a category into the folders holding it.
       */
      categories: z.record(z.string(), z.number().nonnegative()).default({}),
      /** Something inside could not be listed (size is a lower bound). */
      incomplete: z.boolean(),
    }),
  ),
  largestFiles: z.array(
    z.object({
      path: z.string(),
      allocatedBytes: z.number().nonnegative(),
      logicalBytes: z.number().nonnegative(),
      modifiedAt: z.string().nullable(),
      category: StorageCategorySchema,
      productionRole: z.enum(['source', 'output', 'intermediate', 'unknown']).nullable(),
    }),
  ),
  /** Folders that were not analysed and why (sizes are unknown: never estimated). */
  unscanned: z.array(
    z.object({
      path: z.string(),
      reason: z.enum([
        'permission-denied',
        'excluded',
        'app-data-protected',
        'other-filesystem',
        'system-protected',
        'needs-extended-access',
        'missing',
        'cancelled',
      ]),
    }),
  ),
  unscannedCount: z.record(z.string(), z.number()),
  durationMs: z.number().nonnegative(),
  /** True when every root was walked to the end (still not every byte on the disk). */
  complete: z.boolean(),
  /**
   * The app macOS checks for Full Disk Access when this scan runs (the terminal or editor
   * that started the analyzer), when it could be told; null otherwise.
   */
  permissionHost: z.string().nullable().default(null),
  /** The user's Trash folder (display path) when the inventory covers it; null otherwise. */
  trashPath: z.string().nullable().default(null),
});
export type StorageInventory = z.infer<typeof StorageInventory>;

export const ScanResult = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  scanId: z.string(),
  toolVersion: z.string(),
  platform: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().nonnegative(),
  status: ScanStatus,
  /** True when results are incomplete (cancelled, permission errors, failed scanners). */
  partial: z.boolean(),
  roots: z.array(z.string()),
  categories: z.array(Category),
  disk: DiskUsage.nullable(),
  scanners: z.array(ScannerStatus),
  candidates: z.array(Candidate),
  projects: z.array(Project),
  warnings: z.array(ScanWarning),
  warningCount: z.number().int().nonnegative(),
  totals: Totals,
  stats: z.object({ directoriesVisited: z.number(), filesVisited: z.number() }),
  /** Scan mode requested (absent: a scan from an older version or the CLI default). */
  mode: ScanMode.nullable().default(null),
  /** Media locations the media scan was authorised to list (empty when none ran). */
  mediaRoots: z.array(z.string()).default([]),
  /** Storage inventory (deep and full disk scans only; null otherwise). */
  inventory: StorageInventory.nullable().default(null),
});
export type ScanResult = z.infer<typeof ScanResult>;

export const ScanRequest = z.object({
  roots: z.array(z.string().min(1)).max(64).optional(),
  categories: z.array(Category).optional(),
  scanners: z.array(z.string()).optional(),
  /**
   * `launch`: the launch-scan scope (default developer locations, no opt-in scanners).
   * With `mode: 'full'` it also lists the saved media locations (an explicit request).
   */
  scope: z.enum(['launch']).optional(),
  /** Scan mode. Media and full scans are an explicit opt-in to list personal files. */
  mode: ScanMode.optional(),
  /** Media locations for this scan (default: the saved media locations). */
  mediaRoots: z.array(z.string().min(1).max(4096)).max(32).optional(),
});
export type ScanRequest = z.infer<typeof ScanRequest>;

/** Outcome of `POST /api/scans/auto` (the scan the dashboard starts on launch). */
export const AutoScanStatus = z.object({
  /**
   * started: this call started the scan · running: a scan is already running (joined) ·
   * already-ran: this dashboard process already ran its launch scan · disabled: turned off in Settings.
   */
  state: z.enum(['started', 'running', 'already-ran', 'disabled']),
  scanId: z.string().nullable(),
  /** Folders searched for projects. Known cache locations are always checked. */
  roots: z.array(z.string()),
  /**
   * True when the launch scan is a full storage scan (`launchScanMode: 'full'`, the default):
   * the media scanner lists the media locations too. Other opt-in scanners are never part
   * of the launch scan, and nothing is ever selected automatically.
   */
  personalScannersIncluded: z.boolean(),
  /** Media locations the launch scan lists (empty for a developer-only launch scan). */
  mediaRoots: z.array(z.string()).default([]),
});
export type AutoScanStatus = z.infer<typeof AutoScanStatus>;

export const ScanPhase = z.enum([
  'preparing',
  'known-locations',
  'projects',
  'native-tools',
  'sizing',
  'classifying',
  'inventory',
  'done',
]);
export type ScanPhase = z.infer<typeof ScanPhase>;

export type ScanEvent =
  | { type: 'scan-started'; scanId: string; startedAt: string; roots: string[]; scanners: string[] }
  | { type: 'phase'; scanId: string; phase: ScanPhase }
  | { type: 'scanner-started'; scanId: string; scannerId: string; name: string }
  | { type: 'scanner-finished'; scanId: string; status: ScannerStatus }
  | {
      type: 'progress';
      scanId: string;
      elapsedMs: number;
      directoriesVisited: number;
      filesVisited: number;
      candidatesFound: number;
      currentPath: string | null;
      currentScanner: string | null;
      /** Storage found so far by the inventory (deep and full disk scans only). */
      inventory?: {
        files: number;
        directories: number;
        allocatedBytes: number;
        unscanned: number;
        byCategory: Partial<Record<z.infer<typeof StorageCategorySchema>, number>>;
      };
    }
  | { type: 'candidate'; scanId: string; candidate: Candidate }
  | { type: 'warning'; scanId: string; warning: ScanWarning }
  | { type: 'scan-finished'; scanId: string; status: ScanStatus; durationMs: number };

// ---------------------------------------------------------------- Cleanup plans

export const FileFingerprint = z.object({
  dev: z.number(),
  ino: z.number(),
  mtimeMs: z.number(),
  type: z.enum(['directory', 'file']),
});
export type FileFingerprint = z.infer<typeof FileFingerprint>;

export const CleanupMode = z.enum(['trash', 'permanent']);
export type CleanupMode = z.infer<typeof CleanupMode>;

export const PlanAction = z.object({
  actionId: z.string(),
  candidateId: z.string(),
  scannerId: z.string(),
  displayName: z.string(),
  category: Category,
  method: z.enum(['trash', 'delete', 'native']),
  path: z.string().nullable(),
  native: NativeCommand.nullable(),
  risk: RiskLevel,
  estimatedBytes: z.number().nonnegative().nullable(),
  fingerprint: FileFingerprint.nullable(),
  regeneration: z.string(),
  consequences: z.array(z.string()),
});
export type PlanAction = z.infer<typeof PlanAction>;

export const CleanupPlan = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  planId: z.string(),
  scanId: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  mode: CleanupMode,
  actions: z.array(PlanAction),
  rejected: z.array(z.object({ candidateId: z.string(), reason: z.string() })),
  estimatedBytes: z.number().nonnegative(),
  requiresHighRiskAcknowledgement: z.boolean(),
  requiresPermanentAcknowledgement: z.boolean(),
  warnings: z.array(z.string()),
  /** sha256 over the canonical plan body; approval must echo it. */
  hash: z.string(),
});
export type CleanupPlan = z.infer<typeof CleanupPlan>;

export const PlanRequest = z.object({
  scanId: z.string(),
  candidateIds: z.array(z.string()).min(1).max(5000),
  mode: CleanupMode.default('trash'),
});
export type PlanRequest = z.infer<typeof PlanRequest>;

export const Approval = z.object({
  planId: z.string(),
  planHash: z.string(),
  dryRun: z.boolean(),
  acknowledgeHighRisk: z.boolean().default(false),
  acknowledgePermanent: z.boolean().default(false),
});
export type Approval = z.infer<typeof Approval>;

export const ActionStatus = z.enum(['succeeded', 'failed', 'skipped', 'dry-run', 'cancelled']);
export type ActionStatus = z.infer<typeof ActionStatus>;

export const ActionResult = z.object({
  actionId: z.string(),
  candidateId: z.string(),
  displayName: z.string(),
  method: z.enum(['trash', 'delete', 'native']),
  status: ActionStatus,
  reason: z.string().nullable(),
  estimatedBytes: z.number().nullable(),
  durationMs: z.number().nonnegative(),
  trashedTo: z.string().nullable(),
});
export type ActionResult = z.infer<typeof ActionResult>;

export const ExecutionReport = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  executionId: z.string(),
  planId: z.string(),
  scanId: z.string(),
  mode: CleanupMode,
  dryRun: z.boolean(),
  startedAt: z.string(),
  finishedAt: z.string(),
  status: z.enum(['completed', 'partial', 'failed', 'cancelled', 'dry-run']),
  results: z.array(ActionResult),
  estimatedBytes: z.number().nonnegative(),
  estimatedSucceededBytes: z.number().nonnegative(),
  /** Succeeded bytes by method: Trash moves do not free space until the Trash is emptied. */
  breakdown: z
    .object({
      movedToTrashBytes: z.number().nonnegative(),
      deletedBytes: z.number().nonnegative(),
      toolCleanedBytes: z.number().nonnegative(),
    })
    .default({ movedToTrashBytes: 0, deletedBytes: 0, toolCleanedBytes: 0 }),
  disk: z
    .object({
      freeBeforeBytes: z.number(),
      freeAfterBytes: z.number(),
      measuredRecoveredBytes: z.number(),
    })
    .nullable(),
  caveats: z.array(z.string()),
});
export type ExecutionReport = z.infer<typeof ExecutionReport>;

export type CleanupEvent =
  | {
      type: 'execution-started';
      executionId: string;
      planId: string;
      actionCount: number;
      dryRun: boolean;
    }
  | { type: 'action-started'; executionId: string; actionId: string; displayName: string }
  | { type: 'action-finished'; executionId: string; result: ActionResult }
  | { type: 'execution-finished'; executionId: string; report: ExecutionReport };

// ---------------------------------------------------------------- Settings & history

export const Settings = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  scanRoots: z.array(z.string().min(1)).max(64).default([]),
  exclusions: z.array(z.string().min(1)).max(256).default([]),
  disabledScanners: z.array(z.string()).default([]),
  /** Opt-in scanners (e.g. personal large files) that the user turned on. */
  enabledScanners: z.array(z.string()).default([]),
  riskPreference: z.enum(['conservative', 'balanced']).default('conservative'),
  concurrency: z.number().int().min(1).max(32).default(8),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  historyRetentionDays: z.number().int().min(1).max(3650).default(90),
  autoOpenBrowser: z.boolean().default(true),
  port: z.number().int().min(1024).max(65535).default(4874),
  defaultCleanupMode: CleanupMode.default('trash'),
  /**
   * Privacy (presentation) mode: the dashboard masks the home directory, user names
   * and e-mail-like path segments everywhere it shows a path. Intended for screen
   * sharing and recordings. Full paths stay available locally via Copy path.
   */
  privacyMode: z.boolean().default(false),
  /**
   * Start a read-only scan when the dashboard opens (what it covers: `launchScanMode`).
   * Other opt-in scanners never run automatically. Cleanup never starts automatically.
   */
  autoScanOnLaunch: z.boolean().default(true),
  /**
   * What the launch scan covers. `full` (default since 0.4.0): developer storage plus
   * large media and personal files in the media locations. `developer`: developer storage
   * only. Read-only either way; personal files are never selected for cleanup automatically.
   */
  launchScanMode: z.enum(['full', 'developer']).default('full'),
  /**
   * @deprecated Replaced by `launchScanMode` in 0.4.0 and ignored. Kept so settings
   * files written by 0.4.0-beta.2 still load.
   */
  autoScanIncludeMedia: z.boolean().default(false),
  /** Preselect the "Recommended cleanup" items (verified low risk only) after a scan. */
  recommendSelection: z.boolean().default(true),
  /**
   * Folders the Media & Personal scan may list (absolute or ~/…). Empty: Downloads,
   * Desktop, Documents, Movies, Pictures and Music. Never the home folder itself, Library
   * or system folders.
   */
  mediaRoots: z.array(z.string().min(1)).max(32).default([]),
  /** Smallest media file (photos, videos, audio, documents) the media scan lists. */
  mediaMinBytes: z.number().int().min(100_000).max(10_000_000_000).default(1_000_000),
  /**
   * Extra folders the deep scan and full disk analysis inventory (absolute or ~/…), e.g.
   * an external project drive. The home folder is always included.
   */
  inventoryRoots: z.array(z.string().min(1)).max(32).default([]),
  /**
   * Include ~/Library/Containers and ~/Library/Group Containers (other apps' data) in the
   * inventory. Off by default: listing them makes macOS ask for permission to access
   * data from other apps. Denied folders are reported, never estimated.
   */
  inventoryIncludeAppContainers: z.boolean().default(false),
  /**
   * Extended Storage Access (macOS): when on, scans also try the locations macOS protects
   * with Full Disk Access (Trash, Mail, Messages, Safari, …). Off by default: those are
   * reported as needing extended access and not tried. This setting never grants or
   * revokes a macOS permission; that is only done by the user in System Settings.
   */
  extendedStorageAccess: z.boolean().default(false),
});
export type Settings = z.infer<typeof Settings>;

/** The app macOS asks about Full Disk Access for this analyzer process, as far as it can be told. */
export const PermissionHostInfo = z.object({
  /** Display name of the host app, or null when it cannot be told. */
  name: z.string().nullable(),
  /** likely: one consistent signal · uncertain: signals disagree or are indirect · unknown: none. */
  confidence: z.enum(['likely', 'uncertain', 'unknown']),
  /** Other apps that might be the host (when uncertain). */
  alternatives: z.array(z.string()).default([]),
});
export type PermissionHostInfo = z.infer<typeof PermissionHostInfo>;

/**
 * Result of the read-only access check behind Extended Storage Access. Each probe only
 * opens a protected folder (never lists or reads files) to see whether macOS allows it.
 */
export const StorageAccessStatus = z.object({
  /** False where the operating system has no such permission (not macOS). */
  supported: z.boolean(),
  /** granted: every protected location tried is readable · partial · denied · unknown: nothing to try. */
  access: z.enum(['granted', 'partial', 'denied', 'unknown', 'unsupported']),
  probes: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['accessible', 'denied', 'missing']),
    }),
  ),
  /** The Extended Storage Access setting (what later scans try). */
  enabled: z.boolean(),
  host: PermissionHostInfo,
  checkedAt: z.string(),
});
export type StorageAccessStatus = z.infer<typeof StorageAccessStatus>;

/**
 * A partial settings update. Fields left out must stay untouched, so the defaults of
 * `Settings` are removed first: with Zod 4, `.partial()` alone still fills every missing
 * field with its default, and saving one setting would reset all the others.
 */
const settingsFields = Settings.omit({ schemaVersion: true }).shape;
type SettingsFields = Omit<Settings, 'schemaVersion'>;
export type SettingsPatch = Partial<SettingsFields>;
export const SettingsPatch = z.object(
  Object.fromEntries(
    Object.entries(settingsFields).map(([k, s]) => [
      k,
      (s instanceof z.ZodDefault ? s.unwrap() : s).optional(),
    ]),
  ),
) as unknown as z.ZodType<SettingsPatch>;

const SizeBucket = z.object({
  count: z.number(),
  allocatedBytes: z.number(),
  reclaimableBytes: z.number(),
});

/** Most projects kept per history entry (largest reclaimable first). */
export const SNAPSHOT_PROJECT_LIMIT = 40;

/**
 * Compact breakdown saved with each history entry so that two scans can be compared
 * later without keeping full scan results. Entries written before 0.2.0 have none.
 */
export const ScanSnapshot = z.object({
  /** Categories with at least one scanner that finished ok: only these sizes are measured. */
  measuredCategories: z.array(Category),
  scanners: z.record(z.string(), ScannerStatus.shape.status),
  byCategory: z.record(z.string(), SizeBucket),
  personal: z.object({ count: z.number(), allocatedBytes: z.number() }),
  unknownSizeCount: z.number(),
  projects: z.array(
    z.object({
      root: z.string(),
      name: z.string(),
      reclaimableBytes: z.number(),
      dependencyBytes: z.number(),
      buildBytes: z.number(),
      cacheBytes: z.number(),
    }),
  ),
  /** True when more projects were found than SNAPSHOT_PROJECT_LIMIT. */
  projectsTruncated: z.boolean(),
});
export type ScanSnapshot = z.infer<typeof ScanSnapshot>;
/** Result of checking one scan-root entry before it is saved (#63). */
export const RootCheck = z.object({
  input: z.string(),
  /** Absolute, normalised path; null when the entry is not a usable path. */
  path: z.string().nullable(),
  /**
   * ok · missing (not there now, e.g. an unplugged drive; kept) · not-directory · symlink
   * (not followed) · permission-denied (the OS refused to list it) · invalid (not a path)
   * · blocked (system location, never scanned).
   */
  status: z.enum([
    'ok',
    'missing',
    'not-directory',
    'symlink',
    'permission-denied',
    'invalid',
    'blocked',
  ]),
  /** broad: the home folder or above it · personal: inside a personal folder. Both need consent. */
  sensitivity: z.enum(['normal', 'broad', 'personal']),
  /** duplicate / inside: already covered by `other` and dropped on save · contains: covers `other`. */
  overlap: z
    .object({ kind: z.enum(['duplicate', 'inside', 'contains']), other: z.string() })
    .nullable(),
  message: z.string().nullable(),
});
export type RootCheck = z.infer<typeof RootCheck>;

export const RootCheckResult = z.object({
  roots: z.array(RootCheck),
  /** Roots that would be saved (valid, not blocked, overlaps collapsed), in order. */
  effective: z.array(z.string()),
  /** True when a new root is broad or personal and must be confirmed explicitly. */
  needsConfirmation: z.boolean(),
  /** True when an entry cannot be saved (invalid, blocked or not a folder). */
  hasErrors: z.boolean(),
});
export type RootCheckResult = z.infer<typeof RootCheckResult>;

/**
 * What a scan could analyse (v0.5.1): enough to compare the coverage of two scans of the
 * same scope, e.g. before and after Extended Storage Access was turned on. Only scans of
 * the same mode and inventory roots are comparable.
 */
export const ScanCoverageSummary = z.object({
  mode: ScanMode.nullable(),
  /** Extended Storage Access setting when the scan ran (null: not recorded / not macOS). */
  extendedAccess: z.boolean().nullable(),
  inventoried: z.boolean(),
  /** Inventory roots (display paths), sorted. */
  inventoryRoots: z.array(z.string()),
  /** Allocated bytes the inventory measured (0 without an inventory). */
  analysedBytes: z.number().nonnegative(),
  analysedFiles: z.number().int().nonnegative(),
  /** Trash size when the inventory could list the Trash; null otherwise. */
  trashBytes: z.number().nonnegative().nullable(),
  /** Folders not analysed, by reason. */
  unscannedCount: z.record(z.string(), z.number()),
  /** Folders that could not be read (permission or Extended Access), at most 200. */
  blocked: z.array(z.string()).max(200),
});
export type ScanCoverageSummary = z.infer<typeof ScanCoverageSummary>;

export const ScanHistoryEntry = z.object({
  scanId: z.string(),
  startedAt: z.string(),
  durationMs: z.number(),
  status: ScanStatus,
  partial: z.boolean(),
  roots: z.array(z.string()),
  candidateCount: z.number(),
  allocatedBytes: z.number(),
  reclaimableBytes: z.number(),
  projectCount: z.number(),
  warningCount: z.number(),
  snapshot: ScanSnapshot.optional(),
  coverage: ScanCoverageSummary.optional(),
});
export type ScanHistoryEntry = z.infer<typeof ScanHistoryEntry>;

export const CleanupHistoryEntry = z.object({
  executionId: z.string(),
  planId: z.string(),
  scanId: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  mode: CleanupMode,
  dryRun: z.boolean(),
  status: ExecutionReport.shape.status,
  actionCount: z.number(),
  succeeded: z.number(),
  failed: z.number(),
  skipped: z.number(),
  estimatedBytes: z.number(),
  estimatedSucceededBytes: z.number(),
  /** Succeeded bytes by method: Trash moves do not free space until the Trash is emptied. */
  breakdown: z
    .object({
      movedToTrashBytes: z.number().nonnegative(),
      deletedBytes: z.number().nonnegative(),
      toolCleanedBytes: z.number().nonnegative(),
    })
    .default({ movedToTrashBytes: 0, deletedBytes: 0, toolCleanedBytes: 0 }),
  measuredRecoveredBytes: z.number().nullable(),
  results: z.array(ActionResult),
});
export type CleanupHistoryEntry = z.infer<typeof CleanupHistoryEntry>;

export const History = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  scans: z.array(ScanHistoryEntry).default([]),
  cleanups: z.array(CleanupHistoryEntry).default([]),
});
export type History = z.infer<typeof History>;

// ---------------------------------------------------------------- scan comparison

export const SizeChange = z.object({
  /** null when the side has no data (not measured, or not in that scan). */
  before: SizeBucket.nullable(),
  after: SizeBucket.nullable(),
  /** after - before, null when either side is missing. */
  allocatedDelta: z.number().nullable(),
  reclaimableDelta: z.number().nullable(),
  change: z.enum(['added', 'removed', 'grew', 'shrank', 'unchanged', 'unknown']),
});
export type SizeChange = z.infer<typeof SizeChange>;

export const ScanComparison = z.object({
  before: ScanHistoryEntry.omit({ snapshot: true }),
  after: ScanHistoryEntry.omit({ snapshot: true }),
  /**
   * full: same roots and categories, both scans complete and detailed.
   * limited: the scans looked at different things or one is partial: deltas may reflect scope, not growth.
   * summary-only: at least one scan was saved before detailed snapshots existed.
   */
  comparability: z.enum(['full', 'limited', 'summary-only']),
  reasons: z.array(z.string()),
  roots: z.object({
    common: z.array(z.string()),
    onlyBefore: z.array(z.string()),
    onlyAfter: z.array(z.string()),
  }),
  totals: z.object({
    allocatedDelta: z.number(),
    reclaimableDelta: z.number(),
    candidateDelta: z.number(),
    projectDelta: z.number(),
  }),
  categories: z.array(SizeChange.extend({ category: z.string(), scanned: z.boolean() })),
  projects: z.array(SizeChange.extend({ root: z.string(), name: z.string() })),
  /** True when either snapshot dropped smaller projects: a missing project may only be below the cut. */
  projectsTruncated: z.boolean(),
  /**
   * Cleanups that ran between the two scans. Their bytes are estimates unless measured;
   * scan deltas are never presented as measured recovery.
   */
  cleanupsBetween: z.array(
    z.object({
      executionId: z.string(),
      startedAt: z.string(),
      dryRun: z.boolean(),
      estimatedSucceededBytes: z.number(),
      measuredRecoveredBytes: z.number().nullable(),
    }),
  ),
});
export type ScanComparison = z.infer<typeof ScanComparison>;
// ---------------------------------------------------------------- applications (#67)

export const AppSource = z.enum(['apple', 'app-store', 'homebrew', 'other']);
export type AppSource = z.infer<typeof AppSource>;

/**
 * removable: verified standalone app you own; it can be moved to the Trash after review.
 * review: keep or remove it yourself (needs a password, managed by a package manager,
 * running, or not fully verified). protected: Apple or system app; never offered.
 */
export const AppEligibility = z.enum(['removable', 'review', 'protected']);
export type AppEligibility = z.infer<typeof AppEligibility>;

export const InstalledApplication = z.object({
  id: z.string(),
  name: z.string(),
  bundleId: z.string().nullable(),
  version: z.string().nullable(),
  path: z.string(),
  location: z.enum(['applications', 'user-applications', 'other']),
  source: AppSource,
  /** Bundle size on disk; null when it could not be measured. */
  sizeBytes: z.number().nullable(),
  sizeAccuracy: z.enum(['exact', 'partial', 'unknown']),
  /** From macOS Spotlight (kMDItemLastUsedDate). Null means Unknown, never "unused". */
  lastUsedAt: z.string().nullable(),
  /** From macOS Spotlight (kMDItemUseCount). Null means Unknown. */
  useCount: z.number().int().nullable(),
  /** Null when running state could not be checked. */
  running: z.boolean().nullable(),
  /** Estimated size of this app's data in ~/Library (never removed with the app). */
  associatedDataBytes: z.number().nullable(),
  associatedDataPaths: z.array(z.string()),
  eligibility: AppEligibility,
  reasons: z.array(z.string()),
  /** How to remove it when the app cannot be moved to the Trash from here. */
  instructions: z.string().nullable(),
});
export type InstalledApplication = z.infer<typeof InstalledApplication>;

export const ApplicationInventory = z.object({
  generatedAt: z.string(),
  supported: z.boolean(),
  /** True when Spotlight usage data could be read at all. */
  usageAvailable: z.boolean(),
  /**
   * Spotlight indexing state of the startup volume (`mdutil -s /`, read-only). When it is
   * off, Spotlight keeps few or no usage records, so most apps show Unknown (#96).
   */
  spotlightIndexing: z.enum(['enabled', 'disabled', 'unknown']).default('unknown'),
  /**
   * True when usage dates are missing for most apps (indexing off, or most records
   * missing): "Last used: Unknown" then means "no record", not "never used".
   */
  usageLimited: z.boolean().default(false),
  /** Bundles asked about (links excluded) and how many of them have a Spotlight date. */
  usageChecked: z.number().int().default(0),
  usageWithDate: z.number().int().default(0),
  apps: z.array(InstalledApplication),
  warnings: z.array(z.string()),
  durationMs: z.number(),
});
export type ApplicationInventory = z.infer<typeof ApplicationInventory>;

export const AppRemovalPlan = z.object({
  planId: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  /** Type exactly this to confirm. */
  confirmation: z.string(),
  items: z.array(
    z.object({
      appId: z.string(),
      name: z.string(),
      path: z.string(),
      sizeBytes: z.number().nullable(),
      /** Dry-run verdict: would this app be moved to the Trash right now? */
      ok: z.boolean(),
      reason: z.string(),
    }),
  ),
});
export type AppRemovalPlan = z.infer<typeof AppRemovalPlan>;

export const AppRemovalRequest = z.object({
  appIds: z.array(z.string().min(1).max(64)).min(1).max(50),
});
export type AppRemovalRequest = z.infer<typeof AppRemovalRequest>;

export const AppRemovalApproval = z.object({
  planId: z.string().min(1).max(200),
  confirmation: z.string().max(200),
});
export type AppRemovalApproval = z.infer<typeof AppRemovalApproval>;

export const AppRemovalReport = z.object({
  planId: z.string(),
  results: z.array(
    z.object({
      appId: z.string(),
      name: z.string(),
      status: z.enum(['moved-to-trash', 'skipped', 'failed']),
      reason: z.string().nullable(),
      trashedTo: z.string().nullable(),
      sizeBytes: z.number().nullable(),
    }),
  ),
});
export type AppRemovalReport = z.infer<typeof AppRemovalReport>;
// ---------------------------------------------------------------- duplicates (#62)

export const DuplicateRequest = z.object({
  /** Folders to search; defaults to the scan roots. */
  roots: z.array(z.string().min(1).max(4096)).max(16).optional(),
  /** Smallest file size considered (default 1 MB). */
  minBytes: z.number().int().min(1).max(1e12).default(1_000_000),
});
export type DuplicateRequest = z.infer<typeof DuplicateRequest>;

export const DuplicateReport = z.object({
  startedAt: z.string(),
  durationMs: z.number(),
  status: z.enum(['completed', 'cancelled', 'truncated']),
  roots: z.array(z.string()),
  minBytes: z.number(),
  groups: z.array(
    z.object({
      sizeBytes: z.number(),
      /** First 12 hex characters of the SHA-256 of the content. */
      hash: z.string(),
      /** Space the extra copies take: size × (copies − 1). Hard links are not extra copies. */
      extraBytes: z.number(),
      files: z.array(z.object({ path: z.string(), mtime: z.string().nullable() })),
      /** Paths that are hard links to a file already listed (same data, no extra space). */
      hardLinks: z.array(z.string()),
    }),
  ),
  totals: z.object({ groups: z.number(), extraBytes: z.number() }),
  stats: z.object({
    filesSeen: z.number(),
    candidates: z.number(),
    bytesHashed: z.number(),
    skippedFolders: z.number(),
  }),
  warnings: z.array(z.string()),
});
export type DuplicateReport = z.infer<typeof DuplicateReport>;

// ---------------------------------------------------------------- API helpers

export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export type ApiError = z.infer<typeof ApiError>;

export const ScannerInfo = z.object({
  id: z.string(),
  name: z.string(),
  category: Category,
  description: z.string(),
  platforms: z.array(Platform),
  supported: z.boolean(),
  enabled: z.boolean(),
  optIn: z.boolean().default(false),
  detection: z.string(),
  permissions: z.string(),
  riskPolicy: z.string(),
  cleanupStrategy: z.string(),
  regeneration: z.string(),
});
export type ScannerInfo = z.infer<typeof ScannerInfo>;

export const EXIT_CODES = {
  ok: 0,
  error: 1,
  usage: 2,
  unsupportedPlatform: 3,
  partial: 4,
  cancelled: 130,
  refused: 5,
} as const;

/** Ollama model references: name[:tag], optionally namespaced; no leading dash or shell metacharacters. */
/**
 * Native cleanup adapters that are disabled in this version because their effect cannot be
 * verified safely without real macOS acceptance testing: stopped Docker containers can hold
 * data, and removing an Ollama model deletes AI model weights. Items using them are
 * report-only; the command is shown so people can run it themselves after reviewing.
 */
export const BETA_DISABLED_NATIVE_ADAPTERS: readonly string[] = Object.freeze([
  'docker-container-prune',
  'ollama-rm',
]);

export const OLLAMA_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-/]*(:[A-Za-z0-9._-]+)?$/;

export { redactPath } from './redact.ts';
export * from './media.ts';
export * from './storage.ts';
export * from './accounting.ts';
export { isStrictlyInside, outermostOnly, selectionEstimate } from './selection.ts';

// ---------------------------------------------------------------- file browser

/** One entry of a read-only directory listing. */
export const BrowseEntry = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(['directory', 'file', 'symlink', 'other']),
  hidden: z.boolean(),
  /** Allocated bytes: files from stat; directories only when known from the scan or measured. */
  sizeBytes: z.number().nonnegative().nullable(),
  sizeSource: z.enum(['stat', 'scan', 'none']),
  modifiedAt: z.string().nullable(),
  /** Human file type, e.g. "Folder", "TypeScript", "Symbolic link". */
  type: z.string(),
  /** Symlink target as stored in the link (never followed). */
  linkTarget: z.string().nullable(),
  /** Directory can be opened by this browser. */
  browsable: z.boolean(),
  /** Why it cannot be opened: permission denied, privacy exclusion, outside roots, … */
  restriction: z
    .enum(['permission-denied', 'privacy-excluded', 'symlink', 'other-filesystem', 'protected'])
    .nullable(),
  /** A verified cleanup candidate at exactly this path (from the latest scan). */
  candidate: z
    .object({
      id: z.string(),
      displayName: z.string(),
      risk: RiskLevel,
      eligible: z.boolean(),
      category: Category,
      reclaimableBytes: z.number().nullable(),
    })
    .nullable(),
  /** Verified candidates found inside this directory. */
  candidatesInside: z.number().int().nonnegative(),
});
export type BrowseEntry = z.infer<typeof BrowseEntry>;

export const BrowseResult = z.object({
  path: z.string(),
  /** Allowed root this path belongs to (home or a scan root). */
  root: z.string(),
  /** Parent path when it is still inside an allowed root, else null. */
  parent: z.string().nullable(),
  breadcrumbs: z.array(z.object({ name: z.string(), path: z.string() })),
  entries: z.array(BrowseEntry),
  hiddenCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  /** The directory itself could not be listed. */
  error: z.enum(['permission-denied', 'not-found', 'not-a-directory']).nullable(),
  roots: z.array(z.string()),
});
export type BrowseResult = z.infer<typeof BrowseResult>;

export const BrowseRequest = z.object({
  path: z.string().min(1).max(4096).optional(),
  showHidden: z.boolean().default(false),
});
export type BrowseRequest = z.infer<typeof BrowseRequest>;

export const MeasureResult = z.object({
  path: z.string(),
  allocatedBytes: z.number().nullable(),
  fileCount: z.number().nullable(),
  accuracy: z.enum(['exact', 'estimated', 'partial', 'unknown']),
  unreadableEntries: z.number(),
});
export type MeasureResult = z.infer<typeof MeasureResult>;

/** Folder names that can suggest a project root for an explicit scanner pass. */
export const PROJECT_HINTS: ReadonlySet<string> = new Set([
  'node_modules',
  '.venv',
  '.gradle',
  '.next',
]);
