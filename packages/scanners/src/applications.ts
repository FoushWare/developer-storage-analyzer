import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AppEligibility,
  AppSource,
  ApplicationInventory,
  InstalledApplication,
} from '@dsa/contracts';
import {
  InodeLedger,
  Limiter,
  listEntries,
  measurePath,
  readSmallText,
  stableId,
  type CommandRunner,
  type PlatformAdapter,
} from '@dsa/core';
import { LEFTOVER_LOCATIONS, ownedByInstalled, type InstalledApp } from './leftovers.ts';

/**
 * Installed Applications inventory (#67). Read-only: bundles are found by listing the
 * application folders, sized without reading file contents, and usage comes only from
 * macOS Spotlight metadata. Missing evidence is reported as Unknown, never guessed;
 * file modification times are never used as usage evidence.
 */

export interface InventoryDeps {
  platform: PlatformAdapter;
  runner: CommandRunner;
  signal?: AbortSignal;
  /** Homebrew Caskroom folders (names only are listed). */
  caskroomDirs?: readonly string[];
  /** Current user id; bundles owned by others need an administrator to remove. */
  uid?: number | null;
  /** Only assess these bundle paths (fresh re-check before an action). */
  onlyPaths?: readonly string[];
  /** Measure bundle and Library sizes (default true). Re-checks skip it. */
  measure?: boolean;
}

export const DEFAULT_CASKROOMS = ['/opt/homebrew/Caskroom', '/usr/local/Caskroom'] as const;
const BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+){2,}$/;
const MDLS_BATCH = 25;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Found {
  name: string;
  path: string;
  dir: string;
  nested: boolean;
  symlink: boolean;
  dev: number;
  ino: number;
  uid: number;
}

/** Read a string value from an Info.plist (XML directly; binary through plutil, no shell). */
export async function plistString(
  runner: CommandRunner,
  plist: string,
  key: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const text = await readSmallText(plist, 512 * 1024);
  if (text === null) return null;
  if (!text.startsWith('bplist')) {
    const re = new RegExp(`<key>\\s*${key}\\s*</key>\\s*<string>([^<]{1,200})</string>`);
    const m = re.exec(text);
    return m ? m[1]!.trim() || null : null;
  }
  const plutil = await runner.which('plutil');
  if (!plutil) return null;
  const r = await runner.run(plutil, ['-extract', key, 'raw', '-o', '-', plist], {
    timeoutMs: 5_000,
    signal,
  });
  const v = r.stdout.trim();
  return r.exitCode === 0 && v && v.length <= 200 ? v : null;
}

/**
 * Parse `mdls -raw -name kMDItemLastUsedDate -name kMDItemUseCount <paths…>` output:
 * NUL-separated values, two per path, "(null)" when Spotlight has no value.
 */
export function parseMdls(
  stdout: string,
  count: number,
): Array<{ lastUsedAt: string | null; useCount: number | null }> {
  const parts = stdout.split('\0');
  const out: Array<{ lastUsedAt: string | null; useCount: number | null }> = [];
  for (let i = 0; i < count; i++) {
    const date = (parts[i * 2] ?? '').trim();
    const uses = (parts[i * 2 + 1] ?? '').trim();
    // "2026-11-02 10:11:12 +0000"
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/.exec(date);
    const t = m ? Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : NaN;
    const n = /^\d{1,9}$/.test(uses) ? Number(uses) : null;
    out.push({ lastUsedAt: Number.isFinite(t) ? new Date(t).toISOString() : null, useCount: n });
  }
  return out;
}

async function findBundles(platform: PlatformAdapter, warnings: string[]): Promise<Found[]> {
  const out: Found[] = [];
  const seen = new Set<string>();
  const visit = async (dir: string, depth: number) => {
    let entries: Awaited<ReturnType<typeof listEntries>>;
    try {
      await fs.access(dir);
      entries = await listEntries(dir);
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.name.endsWith('.app') && (e.kind === 'directory' || e.kind === 'symlink')) {
        try {
          const st = await fs.lstat(p);
          const key = `${st.dev}:${st.ino}`;
          if (seen.has(key)) continue; // the same bundle reached twice
          seen.add(key);
          out.push({
            name: e.name.slice(0, -4),
            path: p,
            dir,
            nested: depth > 0,
            symlink: st.isSymbolicLink(),
            dev: st.dev,
            ino: st.ino,
            uid: st.uid,
          });
        } catch (err) {
          warnings.push(`Could not read ${p}: ${(err as NodeJS.ErrnoException).code ?? 'error'}`);
        }
      } else if (e.kind === 'directory' && depth < 1) {
        await visit(p, depth + 1); // e.g. /Applications/Utilities, vendor suite folders
      }
    }
  };
  for (const d of platform.applicationDirs()) await visit(d, 0);
  return out;
}

async function caskTokens(dirs: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const d of dirs) for (const e of await listEntries(d)) out.add(norm(e.name));
  return out;
}

async function runningExecutables(deps: InventoryDeps): Promise<string[] | null> {
  const ps = await deps.runner.which('ps');
  if (!ps) return null;
  const r = await deps.runner.run(ps, ['-axww', '-o', 'comm='], {
    timeoutMs: 5_000,
    signal: deps.signal,
    maxBuffer: 8 * 1024 * 1024,
  });
  return r.exitCode === 0 ? r.stdout.split('\n').map((l) => l.trim()) : null;
}

/** True when any running process executes from inside the bundle. */
export function isRunning(bundle: string, executables: readonly string[]): boolean {
  const prefix = bundle.endsWith('/') ? bundle : `${bundle}/`;
  return executables.some((x) => x.startsWith(prefix));
}

async function spotlightUsage(
  deps: InventoryDeps,
  paths: readonly string[],
): Promise<{
  available: boolean;
  usage: Map<string, { lastUsedAt: string | null; useCount: number | null }>;
}> {
  const usage = new Map<string, { lastUsedAt: string | null; useCount: number | null }>();
  const mdls = await deps.runner.which('mdls');
  if (!mdls) return { available: false, usage };
  let available = false;
  for (let i = 0; i < paths.length; i += MDLS_BATCH) {
    const batch = paths.slice(i, i + MDLS_BATCH);
    const r = await deps.runner.run(
      mdls,
      ['-raw', '-name', 'kMDItemLastUsedDate', '-name', 'kMDItemUseCount', ...batch],
      { timeoutMs: 15_000, signal: deps.signal },
    );
    if (r.exitCode !== 0) continue;
    available = true;
    parseMdls(r.stdout, batch.length).forEach((u, j) => usage.set(batch[j]!, u));
  }
  return { available, usage };
}

/** Parse `mdutil -s /` output; anything unrecognised is 'unknown'. */
export function parseMdutil(stdout: string): 'enabled' | 'disabled' | 'unknown' {
  if (/Indexing enabled/i.test(stdout)) return 'enabled';
  if (
    /Indexing disabled|Spotlight server is disabled|Indexing and searching disabled/i.test(stdout)
  )
    return 'disabled';
  return 'unknown';
}

async function spotlightIndexing(deps: InventoryDeps): Promise<'enabled' | 'disabled' | 'unknown'> {
  const mdutil = await deps.runner.which('mdutil');
  if (!mdutil) return 'unknown';
  // Status query only (-s): never changes the indexing state.
  const r = await deps.runner.run(mdutil, ['-s', '/'], { timeoutMs: 5_000, signal: deps.signal });
  return parseMdutil(`${r.stdout}\n${r.stderr}`);
}

/**
 * Usage data is "limited" when Spotlight indexing is off, or when at least five apps were
 * checked and more than half of them have no date. The UI then explains that Unknown
 * means "no record", never "not used".
 */
export function isUsageLimited(
  available: boolean,
  indexing: 'enabled' | 'disabled' | 'unknown',
  checked: number,
  withDate: number,
): boolean {
  if (!available || checked === 0) return false;
  if (indexing === 'disabled') return true;
  return checked >= 5 && withDate * 2 < checked;
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

async function hasOwnUninstaller(bundle: string, siblings: readonly string[]): Promise<boolean> {
  if (siblings.some((s) => /uninstall/i.test(s))) return true;
  const res = await listEntries(path.join(bundle, 'Contents', 'Resources'));
  return res.some((e) => /uninstall/i.test(e.name) && /\.(app|sh|command|pkg|tool)$/i.test(e.name));
}

export async function inventoryApplications(deps: InventoryDeps): Promise<ApplicationInventory> {
  const started = Date.now();
  const warnings: string[] = [];
  const { platform } = deps;
  if (platform.platform !== 'darwin')
    return {
      generatedAt: new Date().toISOString(),
      supported: false,
      usageAvailable: false,
      spotlightIndexing: 'unknown',
      usageLimited: false,
      usageChecked: 0,
      usageWithDate: 0,
      apps: [],
      warnings: ['The Applications inventory is available on macOS only.'],
      durationMs: 0,
    };

  const only = deps.onlyPaths ? new Set(deps.onlyPaths) : null;
  const measure = deps.measure ?? true;
  const allFound = await findBundles(platform, warnings);
  const found = allFound.filter((f) => !only || only.has(f.path));
  const casks = await caskTokens(deps.caskroomDirs ?? DEFAULT_CASKROOMS);
  const executables = await runningExecutables(deps);
  if (!executables) warnings.push('Could not check which apps are running.');
  const { available: usageAvailable, usage } = await spotlightUsage(
    deps,
    found.filter((f) => !f.symlink).map((f) => f.path),
  );
  if (!usageAvailable)
    warnings.push('Spotlight usage data is not available, so "Last used" shows Unknown.');
  const indexing = usageAvailable ? await spotlightIndexing(deps) : 'unknown';
  const checked = found.filter((f) => !f.symlink).length;
  const withDate = [...usage.values()].filter((u) => u.lastUsedAt !== null).length;
  const usageLimited = isUsageLimited(usageAvailable, indexing, checked, withDate);

  const limiter = new Limiter(4);
  const ledger = new InodeLedger();
  const uid = deps.uid === undefined ? (process.getuid?.() ?? null) : deps.uid;
  const userApps = path.join(platform.homeDir, 'Applications');

  const base: Array<{ f: Found; bundleId: string | null; version: string | null }> = [];
  for (const f of allFound) {
    const plist = path.join(f.path, 'Contents', 'Info.plist');
    const rawId = f.symlink
      ? null
      : await plistString(deps.runner, plist, 'CFBundleIdentifier', deps.signal);
    const bundleId = rawId && BUNDLE_ID.test(rawId) ? rawId : null;
    const version = f.symlink
      ? null
      : await plistString(deps.runner, plist, 'CFBundleShortVersionString', deps.signal);
    base.push({ f, bundleId, version });
  }

  // App data in ~/Library, matched by bundle id or name (estimate; never removed with the app).
  const owners: InstalledApp[] = base.map((b) => ({
    name: b.f.name,
    bundleId: b.bundleId,
    path: b.f.path,
  }));
  const dataPaths = new Map<string, string[]>();
  for (const loc of LEFTOVER_LOCATIONS) {
    const dir = path.join(platform.homeDir, loc);
    for (const e of await listEntries(dir)) {
      if (e.kind === 'symlink' || e.name.startsWith('.')) continue;
      const owner = ownedByInstalled(e.name, owners);
      if (owner)
        dataPaths.set(owner.path, [...(dataPaths.get(owner.path) ?? []), path.join(dir, e.name)]);
    }
  }

  const ids = new Map<string, number>();
  for (const b of base) if (b.bundleId) ids.set(b.bundleId, (ids.get(b.bundleId) ?? 0) + 1);

  const apps: InstalledApplication[] = [];
  for (const { f, bundleId, version } of base.filter((b) => !only || only.has(b.f.path))) {
    if (deps.signal?.aborted) break;
    const reasons: string[] = [];
    let eligibility: AppEligibility = 'removable';
    let instructions: string | null = null;
    const demote = (why: string) => {
      reasons.push(why);
      if (eligibility === 'removable') eligibility = 'review';
    };

    let source: AppSource = 'other';
    if (bundleId?.toLowerCase().startsWith('com.apple.')) source = 'apple';
    else if (!f.symlink && (await exists(path.join(f.path, 'Contents', '_MASReceipt', 'receipt'))))
      source = 'app-store';
    else if (casks.has(norm(f.name))) source = 'homebrew';

    let sizeBytes: number | null = null;
    let sizeAccuracy: InstalledApplication['sizeAccuracy'] = 'unknown';
    if (!f.symlink && measure) {
      try {
        const m = await measurePath(f.path, {
          limiter,
          ledger,
          signal: deps.signal,
          maxEntries: 200_000,
        });
        sizeBytes = m.allocatedBytes;
        sizeAccuracy =
          m.accuracy === 'exact' ? 'exact' : m.accuracy === 'unknown' ? 'unknown' : 'partial';
        if (m.accuracy === 'unknown') sizeBytes = null;
      } catch {
        sizeBytes = null;
      }
    }

    let associatedDataBytes: number | null = null;
    const assoc = dataPaths.get(f.path) ?? [];
    if (assoc.length && measure) {
      associatedDataBytes = 0;
      for (const p of assoc) {
        try {
          const m = await measurePath(p, {
            limiter,
            ledger,
            signal: deps.signal,
            maxEntries: 50_000,
          });
          associatedDataBytes += m.allocatedBytes ?? 0;
        } catch {
          /* vanished or unreadable: estimate stays partial */
        }
      }
    }

    const running = executables ? isRunning(f.path, executables) : null;
    const u = usage.get(f.path) ?? { lastUsedAt: null, useCount: null };

    if (source === 'apple' || f.path.startsWith('/System/')) {
      eligibility = 'protected';
      reasons.push('Apple or system app: managed by macOS.');
    }
    if (f.symlink)
      demote(
        'Is a link to an app elsewhere; links are not followed, so usage and size are not read.',
      );
    if (!bundleId) demote('App identity (bundle identifier) could not be read.');
    if (bundleId && (ids.get(bundleId) ?? 0) > 1)
      demote('Another copy with the same identifier is installed: check which one you use.');
    if (source === 'app-store') {
      demote('Installed from the App Store.');
      instructions =
        'Remove it from Launchpad (hold the icon, then ×) or in Finder; macOS may ask for your password.';
    }
    if (source === 'homebrew') {
      demote('Appears to be managed by Homebrew.');
      instructions = `Remove it with Homebrew so it stays in sync: brew uninstall --cask <name> (see brew list --cask).`;
    }
    if (f.nested) {
      demote('Inside a vendor folder that may contain shared components.');
      instructions ??= "Use the vendor's uninstaller or instructions for the whole suite.";
    }
    if (
      !f.symlink &&
      (await hasOwnUninstaller(
        f.path,
        (await listEntries(f.dir)).map((e) => e.name).filter((n) => n !== path.basename(f.path)),
      ))
    ) {
      demote('Comes with its own uninstaller.');
      instructions ??=
        "Use the app's own uninstaller; it can remove helpers and system extensions too.";
    }
    if (uid !== null && f.uid !== uid) {
      demote('Owned by another user or the system: removing it needs an administrator password.');
      instructions ??= 'Remove it in Finder (Move to Trash) and enter your password if asked.';
    }
    if (running === true) demote('Running now: quit it before removing.');
    if (running === null) demote('Could not check whether it is running.');
    if (measure && sizeBytes === null && !f.symlink) demote('Size could not be measured.');
    if (eligibility === 'removable')
      reasons.push('Standalone app you own: can be moved to the Trash after review.');

    apps.push({
      id: stableId('app', f.path),
      name: f.name,
      bundleId,
      version: version && version.length <= 50 ? version : null,
      path: f.path,
      location: f.path.startsWith(`${userApps}/`) ? 'user-applications' : 'applications',
      source,
      sizeBytes,
      sizeAccuracy,
      lastUsedAt: u.lastUsedAt,
      useCount: u.useCount,
      running,
      associatedDataBytes,
      associatedDataPaths: assoc,
      eligibility,
      reasons,
      instructions,
    });
  }
  apps.sort((a, b) => (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) || a.name.localeCompare(b.name));
  return {
    generatedAt: new Date().toISOString(),
    supported: true,
    usageAvailable,
    spotlightIndexing: indexing,
    usageLimited,
    usageChecked: checked,
    usageWithDate: withDate,
    apps,
    warnings,
    durationMs: Date.now() - started,
  };
}
