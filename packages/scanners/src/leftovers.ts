import fs from 'node:fs/promises';
import path from 'node:path';
import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { listEntries, readSmallText } from '@dsa/core';

/**
 * Application leftovers (#31): data in ~/Library that belongs to apps that no longer
 * appear to be installed. Every match is heuristic, so each candidate carries an
 * evidence score. A name mismatch alone never makes an item eligible, shared vendor
 * folders and Apple data are excluded, and sandbox containers are never opened.
 */

/** Library folders inspected (one level deep, names only). Containers are skipped on purpose: TCC-protected. */
export const LEFTOVER_LOCATIONS = [
  'Library/Application Support',
  'Library/Caches',
  'Library/Logs',
  'Library/HTTPStorages',
  'Library/Saved Application State',
  'Library/WebKit',
] as const;

const BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+){2,}$/;

/** Names that are shared by several apps, belong to the OS, or to tools we report elsewhere. */
export const SHARED_ALLOWLIST: readonly RegExp[] = [
  /^com\.apple\./i,
  /^group\./i,
  /^(Apple|AddressBook|CallHistoryDB|CloudDocs|CrashReporter|DiskImages|FileProvider|Knowledge|MobileSync|iCloud|icdd|com\.crashlytics.*|SyncServices|Dock|Accounts|AppleMediaServices|CloudKit|GeoServices|homed|identityservicesd|networkserviced|tipsd|SpeechRecognitionCore|AMPLibraryAgent|Spotlight|familycircled|ContextStoreAgent|DifferentialPrivacy|Siri|Animoji|Dictionary|AssistantServices|MediaAnalysis)$/i,
  /^(Google|Microsoft|JetBrains|Adobe|Mozilla|Firefox|Code|Code - Insiders|Cursor|Electron|Zoom|Slack|Docker|Homebrew|node-gyp|pip|pypoetry|ms-playwright|Yarn|pnpm|typescript|Jedi|Sublime Text|BraveSoftware|Chromium|Vivaldi|Arc)$/i,
  /^(org\.swift\.|com\.github\.|io\.sentry|com\.plausiblelabs|SentryCrash|Sparkle)/i,
  /^developer-storage-analyzer$/,
];

export interface InstalledApp {
  name: string;
  bundleId: string | null;
  path: string;
}

/** Extract CFBundleIdentifier from an XML property list (binary plists return null). */
export function bundleIdFromXmlPlist(text: string): string | null {
  const m = /<key>\s*CFBundleIdentifier\s*<\/key>\s*<string>\s*([^<\s]+)\s*<\/string>/.exec(text);
  return m && BUNDLE_ID.test(m[1]!) ? m[1]! : null;
}

async function bundleIdOf(ctx: ScanContext, appPath: string): Promise<string | null> {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  const text = await readSmallText(plist, 256 * 1024);
  if (text === null) return null;
  if (!text.startsWith('bplist')) return bundleIdFromXmlPlist(text);
  // Binary plist: ask plutil (read-only, no shell).
  const plutil = await ctx.runner.which('plutil');
  if (!plutil) return null;
  const r = await ctx.runner.run(
    plutil,
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist],
    {
      timeoutMs: 5_000,
      signal: ctx.signal,
    },
  );
  const id = r.stdout.trim();
  return r.exitCode === 0 && BUNDLE_ID.test(id) ? id : null;
}

export async function installedApps(ctx: ScanContext): Promise<InstalledApp[]> {
  const out: InstalledApp[] = [];
  const visit = async (dir: string, depth: number) => {
    for (const e of await listEntries(dir)) {
      if (e.kind !== 'directory') continue;
      const p = path.join(dir, e.name);
      if (e.name.endsWith('.app'))
        out.push({ name: e.name.slice(0, -4), bundleId: await bundleIdOf(ctx, p), path: p });
      else if (depth < 1 && !e.name.startsWith('.')) await visit(p, depth + 1); // e.g. /Applications/Utilities
    }
  };
  for (const d of ctx.platform.applicationDirs()) await visit(d, 0);
  return out;
}

export async function receiptIds(ctx: ScanContext): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ctx.platform.receiptsDir) return out;
  for (const e of await listEntries(ctx.platform.receiptsDir)) {
    const m = /^(.+)\.(bom|plist)$/.exec(e.name);
    if (m) out.add(m[1]!.toLowerCase());
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Is a Library entry name owned by an installed app (bundle id prefix, or app name)? */
export function ownedByInstalled(name: string, apps: InstalledApp[]): InstalledApp | null {
  const base = name.replace(/\.(savedState|binarycookies|plist)$/i, '');
  const lower = base.toLowerCase();
  for (const a of apps) {
    if (!a.bundleId) continue;
    const id = a.bundleId.toLowerCase();
    // Same id, a helper of the app (id.Helper), or app id as a child of a vendor prefix.
    if (lower === id || lower.startsWith(`${id}.`) || id.startsWith(`${lower}.`)) return a;
  }
  const n = norm(base);
  for (const a of apps) {
    const an = norm(a.name);
    if (an.length >= 3 && (n === an || (BUNDLE_ID.test(base) && n.endsWith(an)))) return a;
  }
  return null;
}

export interface LeftoverEvidence {
  name: string;
  locations: string[];
  newestMtimeMs: number | null;
  receipt: boolean;
  cliOnPath: boolean;
  appsKnown: number;
  bundleIdsKnown: number;
}

/**
 * Evidence score for "this belongs to an app that is no longer installed".
 * Name mismatch alone stays below the eligibility threshold by construction.
 */
export function scoreLeftover(
  e: LeftoverEvidence,
  now = Date.now(),
): { score: number; label: 'low' | 'medium' | 'high'; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const isBundleId = BUNDLE_ID.test(e.name.replace(/\.savedState$/i, ''));
  if (isBundleId) {
    score += 35;
    reasons.push('Named with a bundle identifier that no installed app uses (+35)');
  } else {
    score += 10;
    reasons.push('Folder name does not match any installed app name (+10)');
  }
  if (e.bundleIdsKnown === 0) {
    score -= 30;
    reasons.push('No installed bundle identifiers could be read, so matching is unreliable (−30)');
  }
  if (e.locations.length >= 2) {
    score += 15;
    reasons.push(`Present in ${e.locations.length} Library locations (+15)`);
  }
  if (e.newestMtimeMs !== null) {
    const days = (now - e.newestMtimeMs) / 86_400_000;
    if (days > 365) {
      score += 30;
      reasons.push('Not modified for over a year (+30)');
    } else if (days > 90) {
      score += 15;
      reasons.push('Not modified for over 90 days (+15)');
    } else {
      score -= 20;
      reasons.push('Modified in the last 90 days: something may still use it (−20)');
    }
  }
  if (e.receipt) {
    score -= 40;
    reasons.push('An installer receipt with this identifier exists (−40)');
  }
  if (e.cliOnPath) {
    score -= 40;
    reasons.push('A command-line tool with this name is installed (−40)');
  }
  score = Math.max(0, Math.min(100, score));
  return { score, label: score >= 80 ? 'high' : score >= 50 ? 'medium' : 'low', reasons };
}

async function newestMtime(p: string): Promise<number | null> {
  try {
    const st = await fs.lstat(p);
    let newest = st.mtimeMs;
    if (st.isDirectory())
      for (const e of await listEntries(p)) {
        try {
          newest = Math.max(newest, (await fs.lstat(path.join(p, e.name))).mtimeMs);
        } catch {
          /* vanished */
        }
      }
    return newest;
  } catch {
    return null;
  }
}

async function scanLeftovers(ctx: ScanContext): Promise<RawCandidate[]> {
  if (ctx.platform.platform !== 'darwin') return [];
  const apps = await installedApps(ctx);
  const receipts = await receiptIds(ctx);
  const bundleIdsKnown = apps.filter((a) => a.bundleId).length;
  const groups = new Map<string, Array<{ path: string; location: string }>>();
  for (const loc of LEFTOVER_LOCATIONS) {
    const dir = ctx.home(loc);
    for (const e of await listEntries(dir)) {
      if (e.kind === 'symlink' || e.name.startsWith('.')) continue;
      if (loc === 'Library/Saved Application State' && !e.name.endsWith('.savedState')) continue;
      const key = e.name.replace(/\.savedState$/i, '');
      if (SHARED_ALLOWLIST.some((re) => re.test(key))) continue;
      if (ownedByInstalled(key, apps)) continue;
      groups.set(key, [
        ...(groups.get(key) ?? []),
        { path: path.join(dir, e.name), location: loc },
      ]);
    }
  }
  const out: RawCandidate[] = [];
  for (const [name, entries] of groups) {
    const lastSegment = name.split('.').at(-1) ?? name;
    const cliOnPath = /^[a-z][a-z0-9-]{2,}$/i.test(lastSegment)
      ? Boolean(await ctx.runner.which(lastSegment.toLowerCase()))
      : false;
    const mtimes = await Promise.all(entries.map((e) => newestMtime(e.path)));
    const known = mtimes.filter((m): m is number => m !== null);
    const evidence: LeftoverEvidence = {
      name,
      locations: entries.map((e) => e.location),
      newestMtimeMs: known.length ? Math.max(...known) : null,
      receipt: receipts.has(name.toLowerCase()),
      cliOnPath,
      appsKnown: apps.length,
      bundleIdsKnown,
    };
    const s = scoreLeftover(evidence);
    for (const entry of entries) {
      const eligible = s.label === 'high';
      out.push({
        scannerId: '',
        category: 'app-leftovers',
        kind: 'directory',
        path: entry.path,
        resourceId: null,
        displayName: `${name} (${path.basename(entry.location)})`,
        proposedRisk: 'high',
        method: eligible ? 'trash' : 'none',
        reason: eligible
          ? 'Likely left behind by an app that is no longer installed. Review before removing'
          : 'Possibly left behind by an uninstalled app. Review-only: evidence is not strong enough',
        evidence: [
          `${apps.length} installed apps inspected (${bundleIdsKnown} with readable bundle ids)`,
          ...s.reasons,
        ],
        safetyNotes: [
          'Heuristic match: never certain. May contain settings, licences or documents',
          'Moved to the Trash only, so it can be restored',
        ],
        regeneration: 'Not regenerable if the app is reinstalled later: settings start fresh',
        confidence: { score: s.score, label: s.label },
      });
    }
  }
  return out;
}

export const leftoversScanner: ScannerDefinition = {
  id: 'app-leftovers',
  name: 'App leftovers',
  category: 'app-leftovers',
  description:
    'Folders in ~/Library that appear to belong to apps that are no longer installed, each with an evidence score.',
  platforms: ['darwin'],
  detection:
    'Compares ~/Library folder names with bundle ids of apps in /Applications and ~/Applications (Info.plist CFBundleIdentifier), installer receipt names and command-line tools on PATH. Sandbox containers are never opened.',
  permissions: 'Read access to ~/Library and the Applications folders. No Full Disk Access needed.',
  riskPolicy:
    'Always high risk and never preselected. Only items with a high evidence score (≥80) are eligible; a name mismatch alone can never reach that. Apple, shared vendor and group folders are excluded.',
  cleanupStrategy: 'Move to Trash only.',
  regeneration: 'Not regenerable; the app recreates empty defaults if reinstalled.',
  cancellation: 'Abort checked between locations.',
  errorHandling:
    'Unreadable locations and plists are skipped; with no readable bundle ids the score is lowered.',
  scan: scanLeftovers,
};
