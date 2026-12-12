import path from 'node:path';
import type { Platform, RiskLevel } from '@dsa/contracts';
import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { listSubdirs } from './helpers.ts';

/**
 * Browser disk caches for web developers (#86). Opt-in. Only named cache folders inside a
 * browser profile are ever candidates (HTTP cache, compiled-code cache, GPU shader caches,
 * Firefox cache2). Profiles themselves, cookies, history, logins, extensions, local storage
 * and IndexedDB are never candidates: their paths are never emitted. Links are not followed.
 * Never preselected or recommended (category `browser-caches`), and a running browser
 * raises its caches to medium risk.
 */

interface CacheDir {
  /** Folder name inside a profile (or inside the user-data folder when `top`). */
  name: string;
  label: string;
  risk: RiskLevel;
  /** Lives directly in the user-data folder rather than inside each profile. */
  top?: boolean;
}

/** Chromium cache folders. Everything else in a profile is user data. */
const CHROMIUM_CACHES: readonly CacheDir[] = [
  { name: 'Cache', label: 'HTTP cache', risk: 'low' },
  { name: 'Code Cache', label: 'compiled script cache', risk: 'low' },
  { name: 'GPUCache', label: 'GPU cache', risk: 'low' },
  { name: 'DawnGraphiteCache', label: 'GPU cache', risk: 'low' },
  { name: 'DawnWebGPUCache', label: 'WebGPU cache', risk: 'low' },
  // Service worker caches can hold the only copy of a site's offline data.
  {
    name: path.join('Service Worker', 'CacheStorage'),
    label: 'service worker caches',
    risk: 'medium',
  },
  { name: 'GrShaderCache', label: 'shader cache', risk: 'low', top: true },
  { name: 'ShaderCache', label: 'shader cache', risk: 'low', top: true },
  { name: 'GraphiteDawnCache', label: 'GPU cache', risk: 'low', top: true },
];

const FIREFOX_CACHES: readonly CacheDir[] = [{ name: 'cache2', label: 'HTTP cache', risk: 'low' }];

export interface BrowserSpec {
  id: string;
  name: string;
  /** Profile folders' parents ("user data" folders), relative to home, per platform. */
  roots: Partial<Record<Platform, string[]>>;
  caches: readonly CacheDir[];
  /** Matches a running process path/name of this browser (from `ps -o comm=`). */
  process: Partial<Record<Platform, RegExp>>;
}

const mac = (...p: string[]) => path.join('Library', ...p);
const chromium = (
  id: string,
  name: string,
  roots: BrowserSpec['roots'],
  process: BrowserSpec['process'],
): BrowserSpec => ({ id, name, roots, caches: CHROMIUM_CACHES, process });
const winLocal = (...p: string[]) => path.join('AppData', 'Local', ...p);

export const BROWSERS: readonly BrowserSpec[] = [
  chromium(
    'chrome',
    'Google Chrome',
    {
      darwin: [mac('Caches', 'Google', 'Chrome'), mac('Application Support', 'Google', 'Chrome')],
      linux: [path.join('.cache', 'google-chrome'), path.join('.config', 'google-chrome')],
      win32: [winLocal('Google', 'Chrome', 'User Data')],
    },
    { darwin: /\/Google Chrome\.app\//, linux: /(^|\/)chrome$/, win32: /chrome\.exe$/i },
  ),
  chromium(
    'chrome-beta',
    'Google Chrome Beta',
    {
      darwin: [
        mac('Caches', 'Google', 'Chrome Beta'),
        mac('Application Support', 'Google', 'Chrome Beta'),
      ],
      linux: [
        path.join('.cache', 'google-chrome-beta'),
        path.join('.config', 'google-chrome-beta'),
      ],
      win32: [winLocal('Google', 'Chrome Beta', 'User Data')],
    },
    { darwin: /\/Google Chrome Beta\.app\//, linux: /google-chrome-beta/ },
  ),
  chromium(
    'chrome-dev',
    'Google Chrome Dev',
    {
      darwin: [
        mac('Caches', 'Google', 'Chrome Dev'),
        mac('Application Support', 'Google', 'Chrome Dev'),
      ],
      linux: [
        path.join('.cache', 'google-chrome-unstable'),
        path.join('.config', 'google-chrome-unstable'),
      ],
      win32: [winLocal('Google', 'Chrome Dev', 'User Data')],
    },
    { darwin: /\/Google Chrome Dev\.app\//, linux: /google-chrome-unstable/ },
  ),
  chromium(
    'chrome-canary',
    'Google Chrome Canary',
    {
      darwin: [
        mac('Caches', 'Google', 'Chrome Canary'),
        mac('Application Support', 'Google', 'Chrome Canary'),
      ],
      win32: [winLocal('Google', 'Chrome SxS', 'User Data')],
    },
    { darwin: /\/Google Chrome Canary\.app\// },
  ),
  chromium(
    'chromium',
    'Chromium',
    {
      darwin: [mac('Caches', 'Chromium'), mac('Application Support', 'Chromium')],
      linux: [path.join('.cache', 'chromium'), path.join('.config', 'chromium')],
      win32: [winLocal('Chromium', 'User Data')],
    },
    { darwin: /\/Chromium\.app\//, linux: /(^|\/)chromium(-browser)?$/ },
  ),
  chromium(
    'edge',
    'Microsoft Edge',
    {
      darwin: [mac('Caches', 'Microsoft Edge'), mac('Application Support', 'Microsoft Edge')],
      linux: [path.join('.cache', 'microsoft-edge'), path.join('.config', 'microsoft-edge')],
      win32: [winLocal('Microsoft', 'Edge', 'User Data')],
    },
    {
      darwin: /\/Microsoft Edge\.app\//,
      linux: /microsoft-edge|(^|\/)msedge$/,
      win32: /msedge\.exe$/i,
    },
  ),
  chromium(
    'brave',
    'Brave',
    {
      darwin: [
        mac('Caches', 'BraveSoftware', 'Brave-Browser'),
        mac('Application Support', 'BraveSoftware', 'Brave-Browser'),
      ],
      linux: [
        path.join('.cache', 'BraveSoftware', 'Brave-Browser'),
        path.join('.config', 'BraveSoftware', 'Brave-Browser'),
      ],
      win32: [winLocal('BraveSoftware', 'Brave-Browser', 'User Data')],
    },
    { darwin: /\/Brave Browser\.app\//, linux: /(^|\/)brave$/, win32: /brave\.exe$/i },
  ),
  chromium(
    'arc',
    'Arc',
    {
      darwin: [mac('Caches', 'Arc', 'User Data'), mac('Application Support', 'Arc', 'User Data')],
      win32: [
        winLocal(
          'Packages',
          'TheBrowserCompany.Arc_ttt1ap7aakyb4',
          'LocalCache',
          'Local',
          'Arc',
          'User Data',
        ),
      ],
    },
    { darwin: /\/Arc\.app\//, win32: /arc\.exe$/i },
  ),
  {
    id: 'firefox',
    name: 'Firefox',
    roots: {
      darwin: [mac('Caches', 'Firefox', 'Profiles')],
      linux: [path.join('.cache', 'mozilla', 'firefox')],
      win32: [winLocal('Mozilla', 'Firefox', 'Profiles')],
    },
    caches: FIREFOX_CACHES,
    process: {
      darwin: /\/Firefox( Developer Edition| Nightly)?\.app\//,
      linux: /(^|\/)firefox(-bin)?$/,
      win32: /firefox\.exe$/i,
    },
  },
];

/** Profile folder names: Chromium "Default", "Profile N", "Guest Profile"; any Firefox profile. */
const CHROMIUM_PROFILE = /^(Default|Profile \d{1,4}|Guest Profile)$/;

async function runningProcesses(ctx: ScanContext): Promise<string[] | null> {
  const ps = await ctx.runner.which('ps');
  if (!ps) return null;
  const r = await ctx.runner.run(ps, ['-axww', '-o', 'comm='], {
    timeoutMs: 5_000,
    signal: ctx.signal,
    maxBuffer: 8 * 1024 * 1024,
  });
  return r.exitCode === 0 ? r.stdout.split('\n').map((l) => l.trim()) : null;
}

export const browserCachesScanner: ScannerDefinition = {
  id: 'browser-caches',
  name: 'Browser caches',
  category: 'browser-caches',
  description:
    'Disk caches of Chrome (Beta, Dev, Canary), Chromium, Edge, Brave, Arc and Firefox: HTTP, compiled-code and GPU caches only. Profiles, cookies, history, logins, extensions and site storage are never touched.',
  platforms: ['darwin', 'linux', 'win32'],
  detection: 'Known cache folders inside each browser profile; links are not followed.',
  permissions: 'Read access to the browser cache and profile folders in your home directory.',
  riskPolicy:
    'HTTP, code and GPU caches are low risk; service worker caches are medium (they can hold offline site data). A running browser raises its caches to medium. Never preselected or recommended.',
  cleanupStrategy: 'Move to Trash only, after you tick them yourself. Quit the browser first.',
  regeneration: 'Rebuilt by the browser as you browse (the first page loads are slower).',
  cancellation: 'Abort checked between browsers.',
  errorHandling: 'Browsers that are not installed are skipped.',
  optIn: true,
  async scan(ctx) {
    const platform = ctx.platform.platform;
    const out: RawCandidate[] = [];
    let procs: string[] | null | undefined;
    for (const b of BROWSERS) {
      if (ctx.signal.aborted) break;
      const roots = b.roots[platform] ?? [];
      const found: Array<{ abs: string; label: string; risk: RiskLevel; profile: string | null }> =
        [];
      const seen = new Set<string>();
      for (const rel of roots) {
        const root = ctx.home(rel);
        if ((await ctx.exists(root)) !== 'directory') continue;
        const probe = async (abs: string, c: CacheDir, profile: string | null) => {
          if (seen.has(abs)) return;
          const kind = await ctx.exists(abs);
          if (kind === 'symlink') {
            ctx.warn({
              code: 'symlink-skipped',
              message: `${b.name} ${c.label} is a symbolic link; not followed`,
              path: abs,
            });
            return;
          }
          if (kind !== 'directory') return;
          seen.add(abs);
          found.push({ abs, label: c.label, risk: c.risk, profile });
        };
        for (const c of b.caches.filter((x) => x.top))
          await probe(path.join(root, c.name), c, null);
        const profiles = (await listSubdirs(root)).filter(
          (n) => b.id === 'firefox' || CHROMIUM_PROFILE.test(n),
        );
        for (const profile of profiles.sort()) {
          const dir = path.join(root, profile);
          if ((await ctx.exists(dir)) !== 'directory') continue;
          for (const c of b.caches.filter((x) => !x.top))
            await probe(path.join(dir, c.name), c, profile);
        }
      }
      if (!found.length) continue;
      if (procs === undefined) procs = await runningProcesses(ctx);
      const re = b.process[platform];
      const running = procs && re ? procs.some((p) => re.test(p)) : null;
      for (const f of found) {
        const risk: RiskLevel = running && f.risk === 'low' ? 'medium' : f.risk;
        const where = f.profile ? ` (${f.profile})` : '';
        const notes = [`Quit ${b.name} before cleaning`];
        if (running) notes.push(`${b.name} is running now: quit it first`);
        else if (running === null) notes.push(`Could not check whether ${b.name} is running`);
        out.push({
          scannerId: '',
          category: 'browser-caches',
          kind: 'directory',
          path: f.abs,
          resourceId: null,
          displayName: `${b.name} ${f.label}${where}`,
          proposedRisk: risk,
          method: 'trash',
          native: null,
          reason:
            f.risk === 'medium'
              ? `${b.name} service worker caches: sites may keep offline data here`
              : `${b.name} ${f.label}: rebuilt as you browse`,
          evidence: [`Known ${b.name} cache folder "${path.basename(f.abs)}" exists`],
          safetyNotes: notes,
          regeneration: `Rebuilt by ${b.name} as you browse`,
        });
      }
    }
    return out;
  },
};
