import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  Candidate,
  Category,
  Project,
  ScanEvent,
  ScannerStatus,
  ScanPhase,
  ScanResult,
  ScanWarning,
  Totals,
} from '@dsa/contracts';
import { NEVER_AUTO_SELECT_CATEGORIES, PERSONAL_CATEGORIES, SCHEMA_VERSION } from '@dsa/contracts';
import { isCleanupOpportunity, reclaimableTotal } from '@dsa/contracts/selection';
import type { CommandRunner } from './command.ts';
import { CancelledError, isCancelled, Limiter, throwIfAborted } from './concurrency.ts';
import { randomId, stableId } from './ids.ts';
import type { PlatformAdapter } from './platform.ts';
import { isStrictlyWithin, isWithin, normalizeAbsolute } from './paths.ts';
import { discoverProjects, type DetectedProject, type RuleBinding } from './projects.ts';
import type {
  RawCandidate,
  SafetyPolicy,
  ScanContext,
  ScannerDefinition,
  ScannerRegistry,
} from './scanner.ts';
import { ToolUnavailableError } from './scanner.ts';
import { InodeLedger, measurePath } from './size.ts';
import { buildInventory, type InventoryOptions, type InventoryRunningTotals } from './inventory.ts';

export interface ScanOptions {
  registry: ScannerRegistry;
  policy: SafetyPolicy;
  platform: PlatformAdapter;
  runner: CommandRunner;
  toolVersion: string;
  roots: string[];
  exclusions?: string[];
  categories?: Category[];
  scannerIds?: string[];
  disabledScanners?: string[];
  /** Opt-in scanners the user enabled. */
  enabledScanners?: string[];
  concurrency?: number;
  maxDepth?: number;
  signal?: AbortSignal;
  onEvent?: (event: ScanEvent) => void;
  scanId?: string;
  /** Media locations and minimum size for the media scanner (media and full modes). */
  media?: { roots: string[]; minBytes: number };
  /** Personal exclusions for the media scanner (user exclusions only). */
  mediaExclusions?: string[];
  /** Scanners left out by the scan mode (reported as not part of this scan). */
  modeExcluded?: string[];
  /** Scan mode, recorded on the result. */
  mode?: ScanResult['mode'];
  /**
   * Storage inventory (deep and full disk scans): every accessible file under these
   * roots, measured once from metadata. Report-only.
   */
  inventory?: Pick<
    InventoryOptions,
    | 'roots'
    | 'exclusions'
    | 'protectedFolders'
    | 'extendedAccessFolders'
    | 'displayPath'
    | 'keepFolderBytes'
    | 'permissionHost'
    | 'profile'
  >;
}

const MAX_WARNINGS = 500;

export async function runScan(opts: ScanOptions): Promise<ScanResult> {
  const scanId = opts.scanId ?? randomId('scan');
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const emit = (e: ScanEvent) => {
    try {
      opts.onEvent?.(e);
    } catch {
      /* listeners must not break the scan */
    }
  };
  const signal = opts.signal ?? new AbortController().signal;
  const limiter = new Limiter(opts.concurrency ?? 8);
  const ledger = new InodeLedger();
  const warnings: ScanWarning[] = [];
  let warningCount = 0;
  const warn = (w: ScanWarning) => {
    warningCount++;
    if (warnings.length < MAX_WARNINGS) warnings.push(w);
    emit({ type: 'warning', scanId, warning: w });
  };

  const roots = [...new Set(opts.roots.map((r) => normalizeAbsolute(r)))];
  // Explicit roots override default exclusions that would otherwise hide them.
  const exclusions = (opts.exclusions ?? [])
    .map((e) => normalizeAbsolute(e))
    .filter((e) => !roots.some((r) => isWithin(r, e)));

  // ---- select scanners
  const statuses = new Map<string, ScannerStatus>();
  const selected: ScannerDefinition[] = [];
  for (const def of opts.registry.list()) {
    const base: ScannerStatus = {
      id: def.id,
      name: def.name,
      category: def.category,
      status: 'ok',
      message: null,
      candidateCount: 0,
      durationMs: 0,
    };
    if (opts.scannerIds?.length && !opts.scannerIds.includes(def.id)) continue;
    if (opts.modeExcluded?.includes(def.id)) {
      statuses.set(def.id, {
        ...base,
        status: 'disabled',
        message: 'Not part of this scan mode',
      });
      continue;
    }
    if (opts.categories?.length && !opts.categories.includes(def.category)) continue;
    if (!def.platforms.includes(opts.platform.platform)) {
      statuses.set(def.id, {
        ...base,
        status: 'unsupported',
        message: `Not supported on ${opts.platform.platform}`,
      });
      continue;
    }
    if (
      def.optIn &&
      !opts.enabledScanners?.includes(def.id) &&
      !opts.scannerIds?.includes(def.id)
    ) {
      statuses.set(def.id, {
        ...base,
        status: 'disabled',
        message: 'Opt-in scanner: enable it in Settings or select it explicitly',
      });
      continue;
    }
    if (opts.disabledScanners?.includes(def.id)) {
      statuses.set(def.id, { ...base, status: 'disabled', message: 'Disabled in settings' });
      continue;
    }
    statuses.set(def.id, base);
    selected.push(def);
  }

  emit({ type: 'scan-started', scanId, startedAt, roots, scanners: selected.map((s) => s.id) });

  let directoriesVisited = 0;
  let filesVisited = 0;
  let currentPath: string | null = null;
  let currentScanner: string | null = null;
  const candidates: Candidate[] = [];
  let inventoryTotals: InventoryRunningTotals | null = null;
  const artifactKinds = new Map<string, RawCandidate['artifactKind']>();
  let lastProgress = 0;
  const progress = (force = false) => {
    const now = Date.now();
    if (!force && now - lastProgress < 150) return;
    lastProgress = now;
    emit({
      type: 'progress',
      scanId,
      elapsedMs: now - started,
      directoriesVisited,
      filesVisited,
      candidatesFound: candidates.length,
      currentPath,
      currentScanner,
      ...(inventoryTotals ? { inventory: inventoryTotals } : {}),
    });
  };
  const phase = (p: ScanPhase) => emit({ type: 'phase', scanId, phase: p });

  const ctxFor = (def: ScannerDefinition): ScanContext => ({
    platform: opts.platform,
    runner: opts.runner,
    signal,
    home: (...s) => path.join(opts.platform.homeDir, ...s),
    warn: (w) => warn({ ...w, scannerId: w.scannerId ?? def.id }),
    media: opts.media,
    isExcluded: (p) => mediaExclusions.some((e) => isWithin(p, e)),
    onDirectory: (d) => {
      directoriesVisited++;
      currentPath = d;
      progress();
    },
    onFiles: (n) => {
      filesVisited += n;
    },
    exists: async (p) => {
      try {
        const st = await fs.lstat(p);
        return st.isSymbolicLink()
          ? 'symlink'
          : st.isDirectory()
            ? 'directory'
            : st.isFile()
              ? 'file'
              : 'other';
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EACCES' || code === 'EPERM')
          warn({
            code: 'permission-denied',
            message: 'Permission denied',
            path: p,
            scannerId: def.id,
          });
        return null;
      }
    },
  });

  const mediaExclusions = (opts.mediaExclusions ?? []).map((e) => normalizeAbsolute(e));
  const raws: RawCandidate[] = [];
  let inventory: ScanResult['inventory'] = null;
  let projects: DetectedProject[] = [];
  let status: ScanResult['status'] = 'completed';

  try {
    // ---- phase 1: known locations & native tools
    phase('known-locations');
    const locLimiter = new Limiter(4);
    await Promise.all(
      selected
        .filter((d) => d.scan)
        .map((def) =>
          locLimiter.run(async () => {
            throwIfAborted(signal);
            const t0 = Date.now();
            currentScanner = def.name;
            emit({ type: 'scanner-started', scanId, scannerId: def.id, name: def.name });
            const st = statuses.get(def.id)!;
            try {
              const found = await def.scan!(ctxFor(def));
              for (const r of found)
                raws.push({
                  ...r,
                  scannerId: def.id,
                  category: r.scannerId ? r.category : def.category,
                });
            } catch (err) {
              if (isCancelled(err)) {
                st.status = 'cancelled';
                throw err;
              }
              if (err instanceof ToolUnavailableError) {
                st.status = 'unavailable';
                st.message = err.message;
              } else {
                st.status = 'error';
                st.message = err instanceof Error ? err.message : String(err);
                warn({
                  code: 'other',
                  message: `Scanner failed: ${st.message}`,
                  path: null,
                  scannerId: def.id,
                });
              }
            } finally {
              st.durationMs += Date.now() - t0;
            }
            if (!def.projectRules?.length)
              emit({ type: 'scanner-finished', scanId, status: { ...st } });
            progress();
          }),
        ),
    );

    // ---- phase 2: project traversal
    const bindings: RuleBinding[] = [];
    for (const def of selected)
      for (const rule of def.projectRules ?? [])
        bindings.push({ scannerId: def.id, category: def.category, rule });
    if (bindings.length > 0 && roots.length > 0) {
      phase('projects');
      currentScanner = 'Project discovery';
      const t0 = Date.now();
      const found = await discoverProjects({
        roots,
        exclusions,
        rules: bindings,
        limiter,
        signal,
        maxDepth: opts.maxDepth,
        warn: (w) => warn({ ...w, scannerId: null }),
        onDirectory: (d) => {
          directoriesVisited++;
          currentPath = d;
          progress();
        },
      });
      filesVisited += found.filesVisited;
      projects = found.projects;
      raws.push(...found.artifacts);
      const elapsed = Date.now() - t0;
      for (const def of selected) {
        if (!def.projectRules?.length) continue;
        const st = statuses.get(def.id)!;
        st.durationMs += elapsed;
        emit({ type: 'scanner-finished', scanId, status: { ...st } });
      }
    }

    // ---- phase 2b: refinement with project context (e.g. runtime version pins)
    const projectRootList = projects.map((p) => p.root);
    for (const def of selected) {
      if (!def.refine) continue;
      throwIfAborted(signal);
      const own = raws.filter((r) => r.scannerId === def.id);
      if (own.length === 0) continue;
      try {
        const refined = await def.refine(own, { ...ctxFor(def), projectRoots: projectRootList });
        const rest = raws.filter((r) => r.scannerId !== def.id);
        raws.length = 0;
        raws.push(...rest, ...refined.map((r) => ({ ...r, scannerId: def.id })));
      } catch (err) {
        if (isCancelled(err)) throw err;
        warn({
          code: 'other',
          message: `Scanner refinement failed: ${err instanceof Error ? err.message : String(err)}`,
          path: null,
          scannerId: def.id,
        });
      }
    }

    // ---- phase 3: sizing + classification (global locations first, so shared stores claim inodes)
    phase('sizing');
    const ordered = dedupe(raws, warn);
    ordered.sort((a, b) => Number(Boolean(a.projectRoot)) - Number(Boolean(b.projectRoot)));
    const projectRoots = new Set(projects.map((p) => p.root));
    const sizeLimiter = new Limiter(Math.max(1, Math.min(4, opts.concurrency ?? 8)));
    await Promise.all(
      ordered.map((raw) =>
        sizeLimiter.run(async () => {
          throwIfAborted(signal);
          currentPath = raw.path ?? raw.resourceId;
          const candidate = await buildCandidate(raw);
          artifactKinds.set(candidate.id, raw.artifactKind);
          candidates.push(candidate);
          const st = statuses.get(raw.scannerId);
          if (st) st.candidateCount++;
          emit({ type: 'candidate', scanId, candidate });
          progress();
        }),
      ),
    );

    async function buildCandidate(raw: RawCandidate): Promise<Candidate> {
      let sizes = raw.sizes ?? null;
      let modifiedAt = raw.modifiedAt ?? null;
      if (raw.path && raw.measure !== false) {
        const m = await measurePath(raw.path, {
          limiter,
          ledger,
          signal,
          onProgress: () => progress(),
        });
        filesVisited += m.fileCount ?? 0;
        directoriesVisited += m.directories;
        sizes = {
          logicalBytes: m.logicalBytes,
          allocatedBytes: m.allocatedBytes,
          reclaimableBytes: m.reclaimableBytes,
          sharedBytes: m.sharedBytes,
          fileCount: m.fileCount,
          unreadableEntries: m.unreadableEntries,
          accuracy: m.accuracy,
        };
        if (m.newestMtimeMs !== null) modifiedAt = new Date(m.newestMtimeMs).toISOString();
        if (m.unreadableEntries > 0)
          warn({
            code: 'permission-denied',
            message: `${m.unreadableEntries} entries could not be read; size is partial`,
            path: raw.path,
            scannerId: raw.scannerId,
          });
      }
      sizes ??= {
        logicalBytes: null,
        allocatedBytes: null,
        reclaimableBytes: null,
        sharedBytes: 0,
        fileCount: null,
        unreadableEntries: 0,
        accuracy: 'unknown',
      };
      const decision = opts.policy.classify(
        { ...raw, sizes },
        { knownScanner: opts.registry.has(raw.scannerId), projectRoots },
      );
      const project = raw.projectRoot
        ? projects.find((p) => p.root === raw.projectRoot)
        : undefined;
      return {
        id: stableId(raw.scannerId, raw.path ?? raw.resourceId ?? raw.displayName),
        scannerId: raw.scannerId,
        category: raw.category,
        kind: raw.kind,
        path: raw.path,
        resourceId: raw.resourceId,
        displayName: raw.displayName,
        project: project
          ? { id: stableId('project', project.root), name: project.name, root: project.root }
          : null,
        sizes,
        risk: decision.risk,
        eligible: decision.eligible,
        reason: decision.reason,
        safetyNotes: decision.safetyNotes,
        evidence: raw.evidence,
        modifiedAt,
        cleanup: { method: decision.eligible ? raw.method : 'none', native: raw.native ?? null },
        regeneration: raw.regeneration,
        selectedByDefault:
          decision.selectedByDefault &&
          !raw.personalData &&
          !NEVER_AUTO_SELECT_CATEGORIES.includes(raw.category),
        personalData: Boolean(raw.personalData),
        confidence: raw.confidence ?? null,
        artifactKind: raw.artifactKind ?? null,
        recommendation: { recommended: false, reason: 'Decided when the scan finishes' },
        media: raw.media ?? null,
      };
    }
    // ---- phase 4: storage inventory (deep and full disk scans)
    if (opts.inventory?.roots.length) {
      phase('inventory');
      currentScanner = 'Storage inventory';
      inventory = await buildInventory({
        ...opts.inventory,
        home: opts.platform.homeDir,
        trashDir: opts.platform.trashDir,
        applicationDirs: opts.platform.applicationDirs(),
        signal,
        onDirectory: (d) => {
          directoriesVisited++;
          currentPath = d;
          progress();
        },
        onFiles: (n) => {
          filesVisited += n;
        },
        onTotals: (t) => {
          inventoryTotals = t;
          progress();
        },
      });
      throwIfAborted(signal);
    }
    phase('done');
  } catch (err) {
    if (isCancelled(err) || signal.aborted) {
      status = 'cancelled';
      for (const st of statuses.values())
        if (st.status === 'ok' && selected.some((s) => s.id === st.id)) st.status = 'cancelled';
    } else {
      status = 'failed';
      warn({
        code: 'other',
        message: err instanceof Error ? err.message : String(err),
        path: null,
        scannerId: null,
      });
    }
  }

  if (inventory?.checkouts?.length && opts.policy.projectProtection) {
    const roots = new Set(inventory.checkouts.map((p) => p.root));
    for (const c of candidates) {
      if (!c.path || !c.eligible) continue;
      const reason = opts.policy.projectProtection(c.path, roots);
      if (reason) {
        c.eligible = false;
        c.risk = 'protected';
        c.reason = reason;
        c.cleanup.method = 'none';
      }
    }
  }
  const verdicts = opts.policy.recommend?.(candidates);
  for (const c of candidates)
    c.recommendation = verdicts?.get(c.id) ?? {
      recommended: false,
      reason: 'No recommendation policy',
    };
  candidates.sort((a, b) => (b.sizes.allocatedBytes ?? -1) - (a.sizes.allocatedBytes ?? -1));
  progress(true);
  const disk = await opts.platform.diskUsage(opts.platform.homeDir);
  const finished = Date.now();
  const result: ScanResult = {
    schemaVersion: SCHEMA_VERSION,
    scanId,
    toolVersion: opts.toolVersion,
    platform: `${opts.platform.platform}-${process.arch}`,
    startedAt,
    finishedAt: new Date(finished).toISOString(),
    durationMs: finished - started,
    status,
    partial:
      status !== 'completed' ||
      [...statuses.values()].some((s) => s.status === 'error') ||
      warnings.some((w) => w.code === 'permission-denied') ||
      (inventory !== null && !inventory.complete),
    roots,
    categories: opts.categories ?? [],
    disk,
    scanners: [...statuses.values()],
    candidates,
    projects: buildProjects(projects, candidates, artifactKinds),
    warnings,
    warningCount,
    totals: computeTotals(candidates),
    stats: { directoriesVisited, filesVisited },
    mode: opts.mode ?? null,
    mediaRoots: opts.media?.roots ?? [],
    inventory,
  };
  emit({ type: 'scan-finished', scanId, status, durationMs: result.durationMs });
  return result;
}

/** Remove exact duplicates and candidates nested inside another candidate. */
export function dedupe(raws: RawCandidate[], warn?: (w: ScanWarning) => void): RawCandidate[] {
  const byPath = new Map<string, RawCandidate>();
  const natives: RawCandidate[] = [];
  const seenResource = new Set<string>();
  for (const r of raws) {
    if (!r.path) {
      const key = `${r.scannerId}:${r.resourceId ?? r.displayName}`;
      if (!seenResource.has(key)) {
        seenResource.add(key);
        natives.push(r);
      }
      continue;
    }
    if (!byPath.has(r.path)) byPath.set(r.path, r);
  }
  const sorted = [...byPath.values()].sort((a, b) => a.path!.length - b.path!.length);
  const kept: RawCandidate[] = [];
  // Ancestor lookup (O(items × depth)) instead of comparing every pair: a media scan can
  // return thousands of files.
  const keptByPath = new Map<string, RawCandidate>();
  const parentOf = (p: string): RawCandidate | undefined => {
    for (let d = path.dirname(p); ; d = path.dirname(d)) {
      const k = keptByPath.get(d);
      if (k && isStrictlyWithin(p, d)) return k;
      if (path.dirname(d) === d) return undefined;
    }
  };
  for (const r of sorted) {
    const parent = parentOf(r.path!);
    if (parent) {
      warn?.({
        code: 'other',
        message: `Nested inside ${parent.displayName}; counted once`,
        path: r.path,
        scannerId: r.scannerId,
      });
      continue;
    }
    kept.push(r);
    keptByPath.set(r.path!, r);
  }
  return [...kept, ...natives];
}

export function computeTotals(candidates: Candidate[]): Totals {
  const totals: Totals = {
    candidateCount: 0,
    logicalBytes: 0,
    allocatedBytes: 0,
    reclaimableBytes: 0,
    unknownSizeCount: 0,
    byCategory: {},
    byRisk: {},
    personal: { count: 0, allocatedBytes: 0 },
  };
  for (const c of candidates) {
    if (c.personalData || PERSONAL_CATEGORIES.includes(c.category)) {
      totals.personal.count++;
      totals.personal.allocatedBytes += c.sizes.allocatedBytes ?? 0;
      continue;
    }
    totals.candidateCount++;
    const alloc = c.sizes.allocatedBytes ?? 0;
    const recl = c.eligible ? (c.sizes.reclaimableBytes ?? 0) : 0;
    if (c.sizes.allocatedBytes === null) totals.unknownSizeCount++;
    totals.logicalBytes += c.sizes.logicalBytes ?? 0;
    totals.allocatedBytes += alloc;
    totals.reclaimableBytes += recl;
    const cat = (totals.byCategory[c.category] ??= {
      count: 0,
      allocatedBytes: 0,
      reclaimableBytes: 0,
    });
    cat.count++;
    cat.allocatedBytes += alloc;
    cat.reclaimableBytes += recl;
    const risk = (totals.byRisk[c.risk] ??= { count: 0, allocatedBytes: 0, reclaimableBytes: 0 });
    risk.count++;
    risk.allocatedBytes += alloc;
    risk.reclaimableBytes += recl;
  }
  // Potential savings: eligible non-personal items, nested items counted once. The same
  // rule the dashboard uses for Potential savings and Recommended cleanup (v0.5.1).
  totals.reclaimableBytes = reclaimableTotal(candidates.filter(isCleanupOpportunity)).bytes;
  return totals;
}

const REGEN: Record<string, string> = {
  pnpm: 'pnpm install',
  yarn: 'yarn install',
  npm: 'npm ci',
  bun: 'bun install',
  poetry: 'poetry install',
  uv: 'uv sync',
  pipenv: 'pipenv install',
  cargo: 'cargo build',
  bundler: 'bundle install',
  go: 'go mod download',
};

function buildProjects(
  detected: DetectedProject[],
  candidates: Candidate[],
  kinds: Map<string, RawCandidate['artifactKind']>,
): Project[] {
  return detected
    .map((p) => {
      const own = candidates.filter((c) => c.project?.root === p.root);
      const sum = (pred: (c: Candidate) => boolean) =>
        own.filter(pred).reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
      const signals: string[] = [];
      if (p.lastModifiedMs)
        signals.push(
          `Project folder last modified ${new Date(p.lastModifiedMs).toISOString().slice(0, 10)}`,
        );
      signals.push(p.hasGit ? 'Git repository present' : 'No Git repository detected');
      if (p.packageManager) signals.push(`Lockfile for ${p.packageManager}`);
      const regeneration =
        p.packageManager && REGEN[p.packageManager] ? [REGEN[p.packageManager]!] : [];
      for (const c of own)
        if (!regeneration.includes(c.regeneration)) regeneration.push(c.regeneration);
      return {
        id: stableId('project', p.root),
        name: p.name,
        root: p.root,
        technologies: p.technologies,
        packageManager: p.packageManager,
        dependencyBytes: sum((c) => kinds.get(c.id) === 'dependencies'),
        buildBytes: sum((c) => (kinds.get(c.id) ?? 'build') === 'build'),
        cacheBytes: sum((c) => kinds.get(c.id) === 'cache'),
        reclaimableBytes: reclaimableTotal(own.filter(isCleanupOpportunity)).bytes,
        lastModifiedAt: p.lastModifiedMs ? new Date(p.lastModifiedMs).toISOString() : null,
        hasGit: p.hasGit,
        activitySignals: signals,
        candidateIds: own.map((c) => c.id),
        regeneration: regeneration.slice(0, 6),
      };
    })
    .sort(
      (a, b) => b.reclaimableBytes + b.dependencyBytes - (a.reclaimableBytes + a.dependencyBytes),
    );
}

/**
 * Bring a scan result in line with a completed cleanup: candidates whose action
 * succeeded are removed, and totals and project summaries are recomputed from the
 * remaining candidates. Failed, skipped and cancelled actions leave their candidate
 * in place. Returns the same object when nothing changed.
 */
export function reconcileScanAfterCleanup(
  scan: ScanResult,
  succeededCandidateIds: ReadonlySet<string>,
): ScanResult {
  if (!scan.candidates.some((c) => succeededCandidateIds.has(c.id))) return scan;
  const candidates = scan.candidates.filter((c) => !succeededCandidateIds.has(c.id));
  const projects = scan.projects.map((p) => {
    const own = candidates.filter((c) => c.project?.root === p.root);
    const removed = scan.candidates.filter(
      (c) => c.project?.root === p.root && succeededCandidateIds.has(c.id),
    );
    if (!removed.length) return p;
    const sub = (kind: Candidate['artifactKind'], current: number, fallback: boolean) =>
      Math.max(
        0,
        current -
          removed
            .filter((c) => c.artifactKind === kind || (fallback && c.artifactKind === null))
            .reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0),
      );
    return {
      ...p,
      dependencyBytes: sub('dependencies', p.dependencyBytes, false),
      buildBytes: sub('build', p.buildBytes, true),
      cacheBytes: sub('cache', p.cacheBytes, false),
      reclaimableBytes: reclaimableTotal(own.filter(isCleanupOpportunity)).bytes,
      candidateIds: own.map((c) => c.id),
    };
  });
  return { ...scan, candidates, projects, totals: computeTotals(candidates) };
}

export { CancelledError };
