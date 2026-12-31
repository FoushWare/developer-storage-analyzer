import fs from 'node:fs/promises';
import path from 'node:path';
import type { Category, ScanWarning } from '@dsa/contracts';
import { Limiter, throwIfAborted } from './concurrency.ts';
import { isWithin } from './paths.ts';
import type { ArtifactContext, ArtifactRule, RawCandidate } from './scanner.ts';

/** Marker files (names only, contents are never read) that identify a project root. */
const MARKERS: Record<string, string> = {
  'package.json': 'javascript',
  'pnpm-workspace.yaml': 'javascript',
  'deno.json': 'deno',
  'Cargo.toml': 'rust',
  'go.mod': 'go',
  'pyproject.toml': 'python',
  'setup.py': 'python',
  'requirements.txt': 'python',
  Pipfile: 'python',
  'build.gradle': 'gradle',
  'build.gradle.kts': 'gradle',
  'settings.gradle': 'gradle',
  'settings.gradle.kts': 'gradle',
  'pom.xml': 'maven',
  Gemfile: 'ruby',
  'Package.swift': 'swift',
  'pubspec.yaml': 'dart',
  'composer.json': 'php',
  'mix.exs': 'elixir',
  'build.sbt': 'scala',
  'build.zig': 'zig',
  'CMakeLists.txt': 'cmake',
  'stack.yaml': 'haskell',
  'cabal.project': 'haskell',
  'terragrunt.hcl': 'terraform',
  Vagrantfile: 'vagrant',
};

/** Marker file patterns (names only) for ecosystems without one fixed file name. */
const MARKER_PATTERNS: Array<[RegExp, string]> = [
  [/\.(csproj|fsproj|vbproj|sln)$/, 'dotnet'],
  [/\.cabal$/, 'haskell'],
  [/\.tf$/, 'terraform'],
];

const TECH_HINTS: Array<[RegExp, string]> = [
  [/^next\.config\.(js|mjs|cjs|ts)$/, 'next.js'],
  [/^vite\.config\.(js|mjs|cjs|ts|mts)$/, 'vite'],
  [/^nx\.json$/, 'nx'],
  [/^turbo\.json$/, 'turborepo'],
  [/^tsconfig\.json$/, 'typescript'],
  [/^\.storybook$/, 'storybook'],
  [/^nuxt\.config\.(js|ts)$/, 'nuxt'],
  [/^svelte\.config\.(js|ts)$/, 'svelte'],
  [/^angular\.json$/, 'angular'],
  [/\.xcodeproj$/, 'xcode'],
  [/\.xcworkspace$/, 'xcode'],
  [/^Podfile$/, 'cocoapods'],
  [/^Dockerfile$/, 'docker'],
];

const LOCKFILES: Array<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['poetry.lock', 'poetry'],
  ['uv.lock', 'uv'],
  ['Pipfile.lock', 'pipenv'],
  ['Cargo.lock', 'cargo'],
  ['go.sum', 'go'],
  ['Gemfile.lock', 'bundler'],
];

export interface DetectedProject {
  root: string;
  name: string;
  technologies: string[];
  packageManager: string | null;
  hasGit: boolean;
  lastModifiedMs: number | null;
  entries: ReadonlySet<string>;
  parent: DetectedProject | null;
}

export interface RuleBinding {
  scannerId: string;
  category: Category;
  rule: ArtifactRule;
}

export interface DiscoverOptions {
  roots: string[];
  exclusions: string[];
  rules: RuleBinding[];
  limiter: Limiter;
  signal?: AbortSignal;
  maxDepth?: number;
  warn(w: Omit<ScanWarning, 'scannerId'>): void;
  onDirectory?(dir: string): void;
}

export interface DiscoverResult {
  projects: DetectedProject[];
  artifacts: RawCandidate[];
  directoriesVisited: number;
  filesVisited: number;
}

/** Never descend into these; they are either artifacts or VCS internals. */
const NEVER_DESCEND = new Set(['.git', '.hg', '.svn', 'node_modules', '.Trash', 'Library']);

export function detectProject(dir: string, names: ReadonlySet<string>): DetectedProject | null {
  const technologies = new Set<string>();
  for (const name of names) {
    const marker = Object.hasOwn(MARKERS, name) ? MARKERS[name] : undefined;
    if (marker) technologies.add(marker);
    else for (const [re, tech] of MARKER_PATTERNS) if (re.test(name)) technologies.add(tech);
  }
  const hasXcode = [...names].some((n) => n.endsWith('.xcodeproj') || n.endsWith('.xcworkspace'));
  if (technologies.size === 0 && !hasXcode) return null;
  for (const name of names)
    for (const [re, tech] of TECH_HINTS) if (re.test(name)) technologies.add(tech);
  let packageManager: string | null = null;
  for (const [file, pm] of LOCKFILES) {
    if (names.has(file)) {
      packageManager = pm;
      break;
    }
  }
  return {
    root: dir,
    name: path.basename(dir),
    technologies: [...technologies].sort(),
    packageManager,
    hasGit: names.has('.git'),
    lastModifiedMs: null,
    entries: names,
    parent: null,
  };
}

async function lstatKind(p: string): Promise<'directory' | 'file' | 'symlink' | 'other' | null> {
  try {
    const st = await fs.lstat(p);
    return st.isSymbolicLink()
      ? 'symlink'
      : st.isDirectory()
        ? 'directory'
        : st.isFile()
          ? 'file'
          : 'other';
  } catch {
    return null;
  }
}

/**
 * Walk the configured roots once, detect projects, and evaluate every registered
 * project-artifact rule. Symbolic links are never followed, mount boundaries are not
 * crossed, matched artifacts are not descended into, and no file contents are read
 * except a project's root `.gitignore` when a rule explicitly asks for it.
 */
export async function discoverProjects(opts: DiscoverOptions): Promise<DiscoverResult> {
  const maxDepth = opts.maxDepth ?? 8;
  const projects = new Map<string, DetectedProject>();
  const artifacts: RawCandidate[] = [];
  const visitedDirs = new Set<string>();
  const gitignoreCache = new Map<string, Promise<string[]>>();
  let directoriesVisited = 0;
  let filesVisited = 0;

  const rulesByName = new Map<string, RuleBinding[]>();
  for (const b of opts.rules)
    for (const n of b.rule.names) rulesByName.set(n, [...(rulesByName.get(n) ?? []), b]);

  const readGitignore = (root: string) => {
    let p = gitignoreCache.get(root);
    if (!p) {
      p = (async () => {
        try {
          const fh = await fs.open(
            path.join(root, '.gitignore'),
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
          );
          try {
            const buf = Buffer.alloc(64 * 1024);
            const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
            return buf
              .subarray(0, bytesRead)
              .toString('utf8')
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l && !l.startsWith('#'));
          } finally {
            await fh.close();
          }
        } catch {
          return [];
        }
      })();
      gitignoreCache.set(root, p);
    }
    return p;
  };

  const ancestorsOf = (p: DetectedProject) => {
    const out: ReadonlySet<string>[] = [];
    for (let a = p.parent; a; a = a.parent) out.push(a.entries);
    return out;
  };

  const excluded = (p: string) => opts.exclusions.some((e) => isWithin(p, e));

  const visit = async (
    dir: string,
    depth: number,
    rootDev: number,
    project: DetectedProject | null,
  ): Promise<void> => {
    throwIfAborted(opts.signal);
    if (visitedDirs.has(dir)) return; // duplicate roots / overlapping roots
    visitedDirs.add(dir);
    directoriesVisited++;
    opts.onDirectory?.(dir);

    let dirents: import('node:fs').Dirent[];
    try {
      dirents = await opts.limiter.run(() => fs.readdir(dir, { withFileTypes: true }));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM')
        opts.warn({ code: 'permission-denied', message: 'Permission denied', path: dir });
      else if (code !== 'ENOENT' && code !== 'ENOTDIR')
        opts.warn({ code: 'other', message: `Could not read directory (${code})`, path: dir });
      return;
    }
    const names = new Set(dirents.map((d) => d.name));
    filesVisited += dirents.length;

    const here = detectProject(dir, names);
    let current = project;
    if (here) {
      here.parent = project;
      projects.set(dir, here);
      current = here;
      try {
        const st = await fs.lstat(dir);
        here.lastModifiedMs = st.mtimeMs;
      } catch {
        /* ignore */
      }
    }

    const children: Promise<void>[] = [];
    for (const d of dirents) {
      if (!d.isDirectory()) continue; // symlinks report isSymbolicLink(), never followed
      const child = path.join(dir, d.name);
      if (excluded(child)) continue;

      if (current) {
        const bindings = rulesByName.get(d.name);
        let matched = false;
        if (bindings) {
          const ctx: ArtifactContext = {
            path: child,
            name: d.name,
            projectRoot: current.root,
            rootEntries: current.root === dir ? names : current.entries,
            ancestorEntries: ancestorsOf(current),
            gitignore: () => readGitignore(current!.root),
            exists: lstatKind,
          };
          for (const b of bindings) {
            if (
              b.rule.technologies?.length &&
              !b.rule.technologies.some((t) => current!.technologies.includes(t))
            )
              continue;
            const m = await b.rule.match(ctx);
            if (!m) continue;
            const target = m.path ?? child;
            if (!isWithin(target, child)) continue; // rules may only narrow, never escape
            artifacts.push({
              scannerId: b.scannerId,
              category: b.category,
              kind: 'directory',
              path: target,
              resourceId: null,
              displayName:
                m.displayName ?? `${current.name}/${path.relative(current.root, target)}`,
              projectRoot: current.root,
              proposedRisk: m.risk,
              method: m.method ?? 'trash',
              native: null,
              reason: m.reason,
              evidence: m.evidence,
              safetyNotes: m.safetyNotes ?? [],
              regeneration: m.regeneration,
              artifactKind: m.artifactKind ?? 'build',
            });
            matched = true;
            break;
          }
        }
        if (matched) continue;
      }

      if (NEVER_DESCEND.has(d.name)) continue;
      if (d.name.startsWith('.') && depth > 0) continue; // hidden dirs: only via explicit rules
      if (depth + 1 > maxDepth) continue;

      children.push(
        (async () => {
          try {
            const st = await opts.limiter.run(() => fs.lstat(child));
            if (st.dev !== rootDev) {
              opts.warn({
                code: 'boundary-skipped',
                message: 'Different filesystem; not scanned',
                path: child,
              });
              return;
            }
          } catch {
            return;
          }
          await visit(child, depth + 1, rootDev, current);
        })(),
      );
    }
    await Promise.all(children);
  };

  for (const root of opts.roots) {
    throwIfAborted(opts.signal);
    let st;
    try {
      st = await fs.lstat(root);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      opts.warn({
        code: code === 'EACCES' || code === 'EPERM' ? 'permission-denied' : 'not-found',
        message:
          code === 'ENOENT' ? 'Scan root does not exist' : `Cannot access scan root (${code})`,
        path: root,
      });
      continue;
    }
    if (st.isSymbolicLink()) {
      opts.warn({
        code: 'symlink-skipped',
        message: 'Scan root is a symbolic link; not followed',
        path: root,
      });
      continue;
    }
    if (!st.isDirectory()) continue;
    if (excluded(root)) continue;
    // Is the root itself inside a project? Treat it as the project.
    await visit(root, 0, st.dev, null);
  }

  return { projects: [...projects.values()], artifacts, directoriesVisited, filesVisited };
}
