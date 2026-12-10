import fs from 'node:fs/promises';
import path from 'node:path';
import type { RawCandidate, RefineContext, ScanContext, ScannerDefinition } from '@dsa/core';
import { listEntries, readSmallText } from '@dsa/core';

/**
 * Runtime / SDK inventory (#29).
 *
 * Lists installed language runtimes managed per user (nvm, fnm, pyenv, SDKMAN, user JDKs,
 * rustup toolchains) and Xcode installations. Usage evidence comes from the version
 * manager's default and from version pin files in the scanned projects. Uninstalling is
 * never automatic: only versions with high-confidence "unused" evidence become eligible,
 * as high-risk Trash items that are never preselected. Everything else is review-only.
 */

export type RuntimeKind = 'node' | 'python' | 'java' | 'rust' | 'xcode';

const RUNTIME_LABEL: Record<RuntimeKind, string> = {
  node: 'Node.js',
  python: 'Python',
  java: 'Java JDK',
  rust: 'Rust toolchain',
  xcode: 'Xcode',
};

/** Pin files read from project roots (each at most 1 KB, never following links). */
export const PIN_FILES: ReadonlyArray<readonly [string, RuntimeKind | 'asdf']> = [
  ['.nvmrc', 'node'],
  ['.node-version', 'node'],
  ['.python-version', 'python'],
  ['.java-version', 'java'],
  ['rust-toolchain', 'rust'],
  ['rust-toolchain.toml', 'rust'],
  ['.tool-versions', 'asdf'],
];

const ASDF_NAMES: Record<string, RuntimeKind> = {
  nodejs: 'node',
  node: 'node',
  python: 'python',
  java: 'java',
  rust: 'rust',
};

export interface VersionPin {
  runtime: RuntimeKind;
  /** Normalised version spec (no leading `v`). */
  spec: string;
  project: string;
  file: string;
}

/** Parses one pin file into version specs. Unknown formats yield nothing. */
export function parsePinFile(
  file: string,
  kind: RuntimeKind | 'asdf',
  text: string,
): Array<{ runtime: RuntimeKind; spec: string }> {
  const out: Array<{ runtime: RuntimeKind; spec: string }> = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
  if (kind === 'asdf') {
    for (const l of lines) {
      const [name, version] = l.split(/\s+/);
      const rt = name ? ASDF_NAMES[name] : undefined;
      if (rt && version) out.push({ runtime: rt, spec: normaliseSpec(version) });
    }
    return out;
  }
  if (file === 'rust-toolchain.toml') {
    const m = /channel\s*=\s*"([^"]+)"/.exec(text);
    if (m) out.push({ runtime: 'rust', spec: m[1]! });
    return out;
  }
  if (lines[0]) out.push({ runtime: kind, spec: normaliseSpec(lines[0]) });
  return out;
}

export function normaliseSpec(spec: string): string {
  return spec.trim().replace(/^v(?=\d)/, '');
}

/** Specs that refer to a moving target we cannot resolve offline (e.g. `lts/*`, `node`, `system`). */
export function isResolvableSpec(spec: string): boolean {
  return /^\d+(\.\d+){0,2}/.test(spec) || /^(stable|beta|nightly)/.test(spec);
}

/** Does an installed version identifier satisfy a pin spec? Prefix match on dotted parts. */
export function versionMatches(installed: string, spec: string): boolean {
  const v = normaliseSpec(installed);
  const s = normaliseSpec(spec);
  if (!s) return false;
  if (v === s) return true;
  // rustup names: "stable-aarch64-apple-darwin", "1.75.0-x86_64-…"
  if (v.startsWith(`${s}-`)) return true;
  // JDK names: "17.0.9-tem", "openjdk-21.0.1", "temurin-17.jdk"
  const numeric = /(\d+(?:\.\d+)*)/.exec(v)?.[1];
  if (!numeric || !/^\d/.test(s)) return false;
  return numeric === s || numeric.startsWith(`${s}.`);
}

function versionKey(v: string): number[] {
  return (/(\d+(?:\.\d+)*)/.exec(v)?.[1] ?? '0').split('.').map((n) => Number(n));
}

function compareVersions(a: string, b: string): number {
  const x = versionKey(a);
  const y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

async function readLinkName(p: string): Promise<string | null> {
  try {
    return path.basename(await fs.readlink(p));
  } catch {
    return null;
  }
}

async function mtimeMs(p: string): Promise<number | null> {
  try {
    return (await fs.lstat(p)).mtimeMs;
  } catch {
    return null;
  }
}

interface Install {
  runtime: RuntimeKind;
  manager: string;
  version: string;
  dir: string;
  isDefault: boolean;
  defaultSource: string | null;
  regeneration: string;
}

/** Resolve a default alias (e.g. nvm `20`) to the highest matching installed version. */
function resolveDefault(versions: string[], spec: string | null): string | null {
  if (!spec) return null;
  const s = normaliseSpec(spec.trim());
  const matching = versions.filter((v) => versionMatches(v, s));
  matching.sort(compareVersions);
  return matching.at(-1) ?? null;
}

async function inventory(ctx: ScanContext): Promise<Install[]> {
  const out: Install[] = [];
  const dirs = async (p: string) =>
    (await listEntries(p)).filter((e) => e.kind === 'directory').map((e) => e.name);

  // nvm
  const nvmVersions = ctx.home('.nvm/versions/node');
  const nvm = (await dirs(nvmVersions)).filter((n) => /^v\d/.test(n));
  if (nvm.length) {
    const alias = (await readSmallText(ctx.home('.nvm/alias/default'), 256))?.trim() ?? null;
    const def = resolveDefault(nvm, alias);
    for (const v of nvm)
      out.push({
        runtime: 'node',
        manager: 'nvm',
        version: v,
        dir: path.join(nvmVersions, v),
        isDefault: v === def,
        defaultSource: alias ? `nvm default alias "${alias}"` : null,
        regeneration: `nvm install ${v}`,
      });
  }

  // fnm
  for (const base of [
    ctx.home('.local/share/fnm'),
    ctx.home('Library/Application Support/fnm'),
    ctx.home('.fnm'),
  ]) {
    const versionsDir = path.join(base, 'node-versions');
    const fnm = (await dirs(versionsDir)).filter((n) => /^v\d/.test(n));
    if (!fnm.length) continue;
    const def = await readLinkName(path.join(base, 'aliases', 'default'));
    for (const v of fnm)
      out.push({
        runtime: 'node',
        manager: 'fnm',
        version: v,
        dir: path.join(versionsDir, v),
        isDefault: def === v,
        defaultSource: def ? `fnm default alias → ${def}` : null,
        regeneration: `fnm install ${v}`,
      });
  }

  // pyenv
  const pyenvVersions = ctx.home('.pyenv/versions');
  const py = await dirs(pyenvVersions);
  if (py.length) {
    const global = (await readSmallText(ctx.home('.pyenv/version'), 1024)) ?? '';
    const globals = global
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const v of py)
      out.push({
        runtime: 'python',
        manager: 'pyenv',
        version: v,
        dir: path.join(pyenvVersions, v),
        isDefault: globals.includes(v),
        defaultSource: globals.length ? `pyenv global: ${globals.join(', ')}` : null,
        regeneration: `pyenv install ${v}`,
      });
  }

  // SDKMAN Java
  const sdkJava = ctx.home('.sdkman/candidates/java');
  const sdk = (await dirs(sdkJava)).filter((n) => n !== 'current');
  if (sdk.length) {
    const current = await readLinkName(path.join(sdkJava, 'current'));
    for (const v of sdk)
      out.push({
        runtime: 'java',
        manager: 'SDKMAN',
        version: v,
        dir: path.join(sdkJava, v),
        isDefault: current === v,
        defaultSource: current ? `SDKMAN current → ${current}` : null,
        regeneration: `sdk install java ${v}`,
      });
  }

  // User-level JDKs (macOS). System JDKs in /Library are outside the home directory and never touched.
  if (ctx.platform.platform === 'darwin') {
    const jvms = ctx.home('Library/Java/JavaVirtualMachines');
    for (const v of (await dirs(jvms)).filter((n) => n.endsWith('.jdk')))
      out.push({
        runtime: 'java',
        manager: 'user JDK',
        version: v,
        dir: path.join(jvms, v),
        isDefault: false,
        defaultSource: null,
        regeneration: 'Reinstall the JDK (e.g. from your IDE or vendor installer)',
      });
  }

  // rustup toolchains
  const toolchains = ctx.home('.rustup/toolchains');
  const rust = await dirs(toolchains);
  if (rust.length) {
    const settings = (await readSmallText(ctx.home('.rustup/settings.toml'), 4096)) ?? '';
    const def = /default_toolchain\s*=\s*"([^"]+)"/.exec(settings)?.[1] ?? null;
    for (const v of rust)
      out.push({
        runtime: 'rust',
        manager: 'rustup',
        version: v,
        dir: path.join(toolchains, v),
        isDefault: def !== null && (v === def || v.startsWith(`${def}-`)),
        defaultSource: def ? `rustup default_toolchain "${def}"` : null,
        regeneration: `rustup toolchain install ${v.replace(/-(x86_64|aarch64|arm64).*$/, '')}`,
      });
  }
  return out;
}

async function xcodeInstalls(ctx: ScanContext): Promise<RawCandidate[]> {
  if (ctx.platform.platform !== 'darwin') return [];
  const out: RawCandidate[] = [];
  let selected: string | null = null;
  const xs = await ctx.runner.which('xcode-select');
  if (xs) {
    const r = await ctx.runner.run(xs, ['-p'], { timeoutMs: 5_000, signal: ctx.signal });
    if (r.exitCode === 0) selected = r.stdout.trim();
  }
  for (const dir of ctx.platform.applicationDirs()) {
    for (const e of await listEntries(dir)) {
      if (e.kind !== 'directory' || !/^Xcode.*\.app$/.test(e.name)) continue;
      const appPath = path.join(dir, e.name);
      const active = selected !== null && selected.startsWith(`${appPath}/`);
      out.push({
        scannerId: '',
        category: 'runtimes',
        kind: 'directory',
        path: appPath,
        resourceId: null,
        displayName: `${e.name.replace(/\.app$/, '')}${active ? ' (selected)' : ''}`,
        proposedRisk: 'protected',
        method: 'none',
        reason: 'Installed Xcode application. Remove unused versions from Finder or Xcodes',
        evidence: [
          `${e.name} found in ${dir}`,
          active
            ? `xcode-select -p points into this Xcode`
            : 'Not the xcode-select developer directory',
        ],
        safetyNotes: ['Applications are never removed by this tool'],
        regeneration: 'Reinstall from the App Store or developer.apple.com',
      });
    }
  }
  return out;
}

async function scanRuntimes(ctx: ScanContext): Promise<RawCandidate[]> {
  const installs = await inventory(ctx);
  const byRuntimeManager = new Map<string, Install[]>();
  for (const i of installs) {
    const key = `${i.runtime}:${i.manager}`;
    byRuntimeManager.set(key, [...(byRuntimeManager.get(key) ?? []), i]);
  }
  const out: RawCandidate[] = [];
  for (const i of installs) {
    const siblings = byRuntimeManager.get(`${i.runtime}:${i.manager}`) ?? [];
    const major = versionKey(i.version)[0];
    const superseded = siblings.some(
      (s) =>
        s !== i && versionKey(s.version)[0] === major && compareVersions(s.version, i.version) > 0,
    );
    const m = await mtimeMs(i.dir);
    out.push({
      scannerId: '',
      category: 'runtimes',
      kind: 'directory',
      path: i.dir,
      resourceId: null,
      displayName: `${RUNTIME_LABEL[i.runtime]} ${i.version} (${i.manager})`,
      proposedRisk: 'high',
      method: 'none',
      reason: 'Installed runtime version',
      evidence: [`Installed by ${i.manager} in ${path.dirname(i.dir)}`],
      regeneration: i.regeneration,
      meta: {
        runtime: i.runtime,
        version: i.version,
        isDefault: i.isDefault,
        defaultSource: i.defaultSource,
        superseded,
        mtimeMs: m,
      },
    });
  }
  out.push(...(await xcodeInstalls(ctx)));
  return out;
}

const STALE_MS = 180 * 24 * 60 * 60 * 1000;

/** Usage-confidence model: how confident are we that a runtime version is unused? */
export function scoreUnused(input: {
  isDefault: boolean;
  pinnedBy: number;
  unresolvedPins: number;
  superseded: boolean;
  stale: boolean;
  projectsScanned: number;
}): { score: number; label: 'low' | 'medium' | 'high'; reasons: string[] } {
  const reasons: string[] = [];
  if (input.isDefault) return { score: 0, label: 'low', reasons: ['Default version'] };
  if (input.pinnedBy > 0)
    return { score: 0, label: 'low', reasons: [`Pinned by ${input.pinnedBy} project(s)`] };
  let score = 40;
  reasons.push('Not the default version (+40)');
  if (input.projectsScanned > 0) {
    score += 15;
    reasons.push(`Not pinned by any of ${input.projectsScanned} scanned project(s) (+15)`);
  } else reasons.push('No projects scanned, so project usage is unknown');
  if (input.superseded) {
    score += 25;
    reasons.push('A newer version of the same major is installed (+25)');
  }
  if (input.stale) {
    score += 20;
    reasons.push('Not modified in 180 days (+20)');
  }
  if (input.unresolvedPins > 0) {
    score -= 40;
    reasons.push(`${input.unresolvedPins} project pin(s) use aliases we cannot resolve (−40)`);
  }
  score = Math.max(0, Math.min(100, score));
  return { score, label: score >= 80 ? 'high' : score >= 55 ? 'medium' : 'low', reasons };
}

async function collectPins(ctx: RefineContext): Promise<VersionPin[]> {
  const pins: VersionPin[] = [];
  for (const root of ctx.projectRoots) {
    for (const [file, kind] of PIN_FILES) {
      const text = await readSmallText(path.join(root, file), 1024);
      if (text === null) continue;
      for (const p of parsePinFile(file, kind, text)) pins.push({ ...p, project: root, file });
    }
  }
  return pins;
}

async function refineRuntimes(own: RawCandidate[], ctx: RefineContext): Promise<RawCandidate[]> {
  const pins = await collectPins(ctx);
  const now = Date.now();
  return own.map((raw) => {
    const meta = raw.meta;
    if (!meta || typeof meta.runtime !== 'string') return raw;
    const runtime = meta.runtime as RuntimeKind;
    const version = String(meta.version);
    const mine = pins.filter((p) => p.runtime === runtime);
    const matching = mine.filter(
      (p) => isResolvableSpec(p.spec) && versionMatches(version, p.spec),
    );
    const unresolved = mine.filter((p) => !isResolvableSpec(p.spec));
    const stale = typeof meta.mtimeMs === 'number' && now - meta.mtimeMs > STALE_MS;
    const s = scoreUnused({
      isDefault: meta.isDefault === true,
      pinnedBy: matching.length,
      unresolvedPins: unresolved.length,
      superseded: meta.superseded === true,
      stale,
      projectsScanned: ctx.projectRoots.length,
    });
    const evidence = [...raw.evidence];
    if (meta.defaultSource) evidence.push(String(meta.defaultSource));
    for (const p of matching.slice(0, 5))
      evidence.push(`Pinned by ${path.basename(p.project)} (${p.file}: ${p.spec})`);
    if (matching.length > 5) evidence.push(`…and ${matching.length - 5} more project pins`);
    evidence.push(...s.reasons);

    if (meta.isDefault === true || matching.length > 0) {
      return {
        ...raw,
        proposedRisk: 'protected',
        method: 'none',
        reason:
          meta.isDefault === true ? 'Default version: in use' : 'Pinned by your projects: in use',
        evidence,
        confidence: { score: s.score, label: s.label },
        meta: undefined,
      };
    }
    const eligible = s.label === 'high';
    return {
      ...raw,
      proposedRisk: 'high',
      method: eligible ? 'trash' : 'none',
      reason: eligible
        ? 'Probably unused runtime version (high-confidence evidence). Review before removing'
        : 'Possibly unused runtime version. Review-only: usage evidence is not strong enough',
      evidence,
      safetyNotes: [
        'Usage is inferred: shell scripts, CI configs or global tools may still use this version',
        'Prefer the version manager’s own uninstall command when available',
      ],
      confidence: { score: s.score, label: s.label },
      meta: undefined,
    };
  });
}

export const runtimesScanner: ScannerDefinition = {
  id: 'runtimes',
  name: 'SDKs & runtimes',
  category: 'runtimes',
  description:
    'Installed Node.js (nvm, fnm), Python (pyenv), Java (SDKMAN, user JDKs) and Rust (rustup) versions, plus Xcode installs, with usage evidence.',
  platforms: ['darwin', 'linux'],
  detection:
    'Version-manager directories; defaults from nvm/pyenv/rustup settings and fnm/SDKMAN links; usage from .nvmrc, .node-version, .python-version, .java-version, rust-toolchain and .tool-versions in scanned projects (≤1 KB each, links not followed).',
  permissions: 'Read access to the home directory.',
  riskPolicy:
    'Default or project-pinned versions are protected. Others are review-only unless the usage-confidence score is high (≥80), and even then high risk and never preselected. Xcode installs are report-only.',
  cleanupStrategy:
    'Move the version directory to the Trash (equivalent to the manager’s uninstall). Never runs uninstallers.',
  regeneration: 'Reinstall with the version manager (shown per item).',
  cancellation: 'Abort checked between steps.',
  errorHandling: 'Missing managers are skipped; unreadable settings are treated as "no default".',
  scan: scanRuntimes,
  refine: refineRuntimes,
};
