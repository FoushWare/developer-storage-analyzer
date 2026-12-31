import type {
  Candidate,
  Category,
  CleanupMethod,
  MediaKind,
  NativeCommand,
  Platform,
  RiskLevel,
  ScanWarning,
  Sizes,
} from '@dsa/contracts';
import type { CommandRunner } from './command.ts';
import type { PlatformAdapter } from './platform.ts';

/**
 * A candidate as proposed by a scanner, before sizing and before the central
 * safety engine has had its say. Scanners can only *propose* a risk; the safety
 * engine can raise it (never lower it) and decides eligibility.
 */
export interface RawCandidate {
  scannerId: string;
  category: Category;
  kind: 'directory' | 'file' | 'native';
  path: string | null;
  resourceId: string | null;
  displayName: string;
  projectRoot?: string | null;
  proposedRisk: RiskLevel;
  method: CleanupMethod;
  native?: NativeCommand | null;
  reason: string;
  evidence: string[];
  safetyNotes?: string[];
  regeneration: string;
  /** For native resources whose size comes from the tool itself. */
  sizes?: Sizes;
  /** Whether the engine should measure `path` on disk (default: true for path candidates). */
  measure?: boolean;
  modifiedAt?: string | null;
  /** For project artifacts: what kind of storage this is, used for project aggregation. */
  artifactKind?: 'dependencies' | 'build' | 'cache';
  /** Personal files: Trash only, never preselected or bulk-selected. */
  personalData?: boolean;
  confidence?: { score: number; label: 'low' | 'medium' | 'high' } | null;
  /** Scanner-private metadata passed from `scan` to `refine`; never exported. */
  meta?: Record<string, string | number | boolean | null>;
  /** Media & Large Files kind (personal files only). */
  media?: { kind: MediaKind; extension: string } | null;
}

export interface ScanContext {
  platform: PlatformAdapter;
  runner: CommandRunner;
  signal: AbortSignal;
  /** Resolve `~`-relative paths. */
  home(...segments: string[]): string;
  warn(w: Omit<ScanWarning, 'scannerId'> & { scannerId?: string | null }): void;
  /** Check whether a path exists (lstat, never follows links); returns kind or null. */
  exists(p: string): Promise<'directory' | 'file' | 'symlink' | 'other' | null>;
  /** Media locations this scan is authorised to list (media and full scans only). */
  media?: { roots: readonly string[]; minBytes: number };
  /** True for paths under a user exclusion (subtrees are skipped, never listed). */
  isExcluded?(p: string): boolean;
  /** Report a folder a scanner listed, for real progress (counts and current path). */
  onDirectory?(p: string): void;
  /** Report how many file entries a scanner looked at (metadata only), for the scan stats. */
  onFiles?(count: number): void;
}

/** Context handed to project-artifact rules for each directory child of a project. */
export interface ArtifactContext {
  /** Absolute path of the candidate child directory. */
  path: string;
  name: string;
  projectRoot: string;
  /** Names of entries directly inside the project root. */
  rootEntries: ReadonlySet<string>;
  /** Entries of enclosing projects (nearest first), e.g. a monorepo root with the lockfile. */
  ancestorEntries: ReadonlyArray<ReadonlySet<string>>;
  /** Lines from the project's root .gitignore (read only when a rule asks). */
  gitignore(): Promise<string[]>;
  exists(p: string): Promise<'directory' | 'file' | 'symlink' | 'other' | null>;
}

export interface ArtifactMatch {
  /** Defaults to ctx.path; may point to a sub-directory (e.g. `.nx/cache`). */
  path?: string;
  displayName?: string;
  risk: RiskLevel;
  reason: string;
  evidence: string[];
  regeneration: string;
  safetyNotes?: string[];
  method?: CleanupMethod;
  artifactKind?: 'dependencies' | 'build' | 'cache';
}

export interface ArtifactRule {
  /** Directory names this rule inspects (exact match). */
  names: readonly string[];
  /** Only apply inside projects with one of these technologies (empty = any project). */
  technologies?: readonly string[];
  match(ctx: ArtifactContext): Promise<ArtifactMatch | null>;
}

export interface ScannerDefinition {
  id: string;
  name: string;
  category: Category;
  description: string;
  platforms: readonly Platform[];
  /** How the scanner detects its resources. */
  detection: string;
  /** Filesystem/tool permissions needed. */
  permissions: string;
  riskPolicy: string;
  cleanupStrategy: string;
  regeneration: string;
  cancellation: string;
  errorHandling: string;
  /** Known-location / native discovery. */
  scan?(ctx: ScanContext): Promise<RawCandidate[]>;
  /** Rules evaluated during the shared project traversal. */
  projectRules?: readonly ArtifactRule[];
  /** Off unless the user enables it in settings or names it explicitly (personal folders). */
  optIn?: boolean;
  /**
   * Runs after project discovery with this scanner's own candidates and the detected
   * project roots, so it can add usage evidence (e.g. runtime version pins).
   */
  refine?(own: RawCandidate[], ctx: RefineContext): Promise<RawCandidate[]>;
}

export interface RefineContext extends ScanContext {
  projectRoots: readonly string[];
}

export class ScannerRegistry {
  private readonly scanners = new Map<string, ScannerDefinition>();

  register(def: ScannerDefinition): this {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(def.id)) throw new Error(`Invalid scanner id: ${def.id}`);
    if (this.scanners.has(def.id)) throw new Error(`Duplicate scanner id: ${def.id}`);
    if (!def.scan && !def.projectRules?.length)
      throw new Error(`Scanner ${def.id} has no detection strategy`);
    this.scanners.set(def.id, def);
    return this;
  }

  get(id: string): ScannerDefinition | undefined {
    return this.scanners.get(id);
  }

  list(): ScannerDefinition[] {
    return [...this.scanners.values()];
  }

  has(id: string): boolean {
    return this.scanners.has(id);
  }
}

/** Throw from `scan()` when the scanner's tool is not installed / not running. */
export class ToolUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolUnavailableError';
  }
}

/** Central safety policy interface (implemented by @dsa/safety, injected into the engine). */
export interface SafetyDecision {
  risk: RiskLevel;
  eligible: boolean;
  reason: string;
  safetyNotes: string[];
  selectedByDefault: boolean;
}

export interface SafetyPolicy {
  /** Recheck paths after broader inventory discovery. */
  projectProtection?(target: string, roots: ReadonlySet<string>): string | null;
  classify(
    raw: RawCandidate,
    ctx: { knownScanner: boolean; projectRoots: ReadonlySet<string> },
  ): SafetyDecision;
  /**
   * "Recommended cleanup" verdicts for the finished candidate list. Optional so test
   * doubles can omit it; without it nothing is recommended (fail closed).
   */
  recommend?(
    candidates: readonly Candidate[],
  ): ReadonlyMap<string, { recommended: boolean; reason: string }>;
}
