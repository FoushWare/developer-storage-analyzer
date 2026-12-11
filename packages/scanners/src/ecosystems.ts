import type { ArtifactRule, ScannerDefinition } from '@dsa/core';
import { has, hasMatching, isGitIgnored, probeLocations } from './helpers.ts';

const venv: ArtifactRule = {
  names: ['.venv', 'venv', 'env'],
  technologies: ['python'],
  async match(ctx) {
    if ((await ctx.exists(`${ctx.path}/pyvenv.cfg`)) !== 'file') return null;
    const declared = has(
      ctx,
      'pyproject.toml',
      'requirements.txt',
      'Pipfile',
      'setup.py',
      'uv.lock',
      'poetry.lock',
    );
    return {
      risk: declared ? 'medium' : 'high',
      artifactKind: 'dependencies',
      reason: 'Python virtual environment',
      evidence: [
        'pyvenv.cfg present',
        ...(declared ? ['Dependency manifest present'] : ['No dependency manifest found']),
      ],
      regeneration: has(ctx, 'uv.lock')
        ? 'uv sync'
        : has(ctx, 'poetry.lock')
          ? 'poetry install'
          : 'python -m venv .venv && pip install -r requirements.txt',
      safetyNotes: ['Packages installed manually into the environment will need reinstalling'],
    };
  },
};

const pyCache = (name: string, label: string): ArtifactRule => ({
  names: [name],
  technologies: ['python'],
  async match() {
    return {
      risk: 'low',
      artifactKind: 'cache',
      reason: `${label}`,
      evidence: [`${name} inside a Python project`],
      regeneration: 'Recreated automatically',
    };
  },
});

export const pythonScanner: ScannerDefinition = {
  id: 'python',
  name: 'Python',
  category: 'python',
  description: 'pip, uv and Poetry caches; virtual environments and tool caches inside projects.',
  platforms: ['darwin', 'linux'],
  detection:
    'Known cache locations; project traversal for virtual environments (pyvenv.cfg) and tool caches.',
  permissions: 'Read access to home and scan roots.',
  riskPolicy: 'Caches low; virtualenvs medium (high without a manifest); .tox medium.',
  cleanupStrategy: 'pip/uv native cache commands when available, otherwise move to Trash.',
  regeneration: 'Reinstall dependencies from the manifest; caches re-download.',
  cancellation: 'Abort checked per directory.',
  errorHandling: 'Per-item warnings.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    return probeLocations(ctx, [
      {
        path: darwin ? 'Library/Caches/pip' : '.cache/pip',
        displayName: 'pip cache',
        risk: 'low',
        reason: 'pip wheel and HTTP cache',
        regeneration: 'Re-downloaded by pip',
      },
      {
        path: darwin ? 'Library/Caches/pypoetry' : '.cache/pypoetry',
        displayName: 'Poetry cache',
        risk: 'low',
        reason: 'Poetry package cache (not virtualenvs managed elsewhere)',
        regeneration: 'Re-downloaded by poetry install',
      },
      {
        path: '.cache/uv',
        displayName: 'uv cache',
        risk: 'low',
        reason: 'uv package and build cache',
        regeneration: 'Re-downloaded by uv',
        native: {
          tool: 'uv',
          command: {
            adapterId: 'uv-cache-clean',
            preview: 'uv cache clean',
            description: 'Clear the uv cache using uv',
          },
        },
      },
      ...(darwin
        ? [
            {
              path: 'Library/Caches/uv',
              displayName: 'uv cache',
              risk: 'low' as const,
              reason: 'uv package and build cache',
              regeneration: 'Re-downloaded by uv',
            },
          ]
        : []),
    ]);
  },
  projectRules: [
    venv,
    pyCache('__pycache__', 'Python bytecode cache'),
    pyCache('.pytest_cache', 'pytest cache'),
    pyCache('.mypy_cache', 'mypy cache'),
    pyCache('.ruff_cache', 'Ruff cache'),
    {
      names: ['.tox', '.nox'],
      technologies: ['python'],
      async match(ctx) {
        return {
          risk: 'medium',
          artifactKind: 'dependencies',
          reason: 'tox/nox test environments',
          evidence: [`${ctx.name} directory in a Python project`],
          regeneration: `Recreated by the next ${ctx.name.slice(1)} run`,
        };
      },
    },
  ],
};

export const jvmScanner: ScannerDefinition = {
  id: 'jvm',
  name: 'Gradle & Maven',
  category: 'jvm',
  description: 'Gradle caches/wrappers, the Maven local repository and project build directories.',
  platforms: ['darwin', 'linux'],
  detection:
    'Known ~/.gradle and ~/.m2 locations; project traversal for build/ and target/ beside build files.',
  permissions: 'Read access to home and scan roots.',
  riskPolicy:
    'Gradle caches low; Maven local repository medium (may contain artifacts installed locally with `mvn install` that cannot be re-downloaded).',
  cleanupStrategy: 'Move to Trash.',
  regeneration: 'Dependencies are re-downloaded on the next build.',
  cancellation: 'Abort checked per directory.',
  errorHandling: 'Per-item warnings.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: '.gradle/caches',
        displayName: 'Gradle caches',
        risk: 'low',
        reason: 'Gradle dependency and build caches',
        regeneration: 'Re-downloaded on next Gradle build',
      },
      {
        path: '.gradle/wrapper/dists',
        displayName: 'Gradle wrapper distributions',
        risk: 'low',
        reason: 'Downloaded Gradle distributions',
        regeneration: 'Downloaded again by ./gradlew',
      },
      {
        path: '.gradle/daemon',
        displayName: 'Gradle daemon logs',
        risk: 'low',
        reason: 'Gradle daemon log files and registry',
        regeneration: 'Recreated by the next Gradle build',
        safetyNotes: ['Stop running daemons first (./gradlew --stop)'],
      },
      {
        path: '.m2/repository',
        displayName: 'Maven local repository',
        risk: 'medium',
        reason: 'Maven dependency cache',
        regeneration: 'Re-downloaded by Maven',
        safetyNotes: [
          'May contain artifacts installed locally that are not in any remote repository',
        ],
      },
    ]);
  },
  projectRules: [
    {
      names: ['build'],
      technologies: ['gradle'],
      async match(ctx) {
        if (!hasMatching(ctx, /^build\.gradle(\.kts)?$/)) return null;
        return {
          risk: 'low',
          reason: 'Gradle build output',
          evidence: ['build.gradle beside build/'],
          regeneration: './gradlew build',
        };
      },
    },
    {
      names: ['.gradle'],
      technologies: ['gradle'],
      async match() {
        return {
          risk: 'low',
          artifactKind: 'cache',
          reason: 'Project-level Gradle cache',
          evidence: ['.gradle in a Gradle project'],
          regeneration: 'Recreated by Gradle',
        };
      },
    },
    {
      names: ['target'],
      technologies: ['maven'],
      async match(ctx) {
        if (!has(ctx, 'pom.xml')) return null;
        return {
          risk: 'low',
          reason: 'Maven build output',
          evidence: ['pom.xml beside target/'],
          regeneration: 'mvn package',
        };
      },
    },
  ],
};

export const rustScanner: ScannerDefinition = {
  id: 'rust',
  name: 'Rust & Cargo',
  category: 'rust',
  description: 'Cargo registry caches and target/ directories of Cargo projects.',
  platforms: ['darwin', 'linux'],
  detection:
    'Known ~/.cargo locations; target/ beside Cargo.toml, confirmed by the CACHEDIR.TAG Cargo writes.',
  permissions: 'Read access to home and scan roots.',
  riskPolicy:
    'Low: fully regenerable build output and download caches. Installed binaries (~/.cargo/bin) are never candidates.',
  cleanupStrategy: 'Move to Trash.',
  regeneration: 'cargo build / cargo fetch',
  cancellation: 'Abort checked per directory.',
  errorHandling: 'Per-item warnings.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: '.cargo/registry/cache',
        displayName: 'Cargo registry cache',
        risk: 'low',
        reason: 'Downloaded crate archives',
        regeneration: 'cargo fetch',
      },
      {
        path: '.cargo/registry/src',
        displayName: 'Cargo registry sources',
        risk: 'low',
        reason: 'Extracted crate sources',
        regeneration: 'Re-extracted by cargo',
      },
      {
        path: '.cargo/git/checkouts',
        displayName: 'Cargo git checkouts',
        risk: 'low',
        reason: 'Checked-out git dependencies',
        regeneration: 'Re-fetched by cargo',
      },
    ]);
  },
  projectRules: [
    {
      names: ['target'],
      technologies: ['rust'],
      async match(ctx) {
        if (!has(ctx, 'Cargo.toml')) return null;
        const tagged = (await ctx.exists(`${ctx.path}/CACHEDIR.TAG`)) === 'file';
        return {
          risk: tagged ? 'low' : 'medium',
          reason: 'Cargo build output',
          evidence: [
            'Cargo.toml beside target/',
            ...(tagged ? ['CACHEDIR.TAG written by Cargo'] : []),
          ],
          regeneration: 'cargo build',
        };
      },
    },
  ],
};

export const goScanner: ScannerDefinition = {
  id: 'go',
  name: 'Go',
  category: 'go',
  description: 'Go build cache and module download cache.',
  platforms: ['darwin', 'linux'],
  detection: 'Known default GOCACHE and GOMODCACHE locations.',
  permissions: 'Read access to home.',
  riskPolicy: 'Build cache low; module cache medium (read-only files, needs network to restore).',
  cleanupStrategy:
    '`go clean -cache` / `go clean -modcache` when Go is installed (the module cache is read-only and must be removed by Go).',
  regeneration: 'Rebuilt/re-downloaded by go build.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing Go skipped.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    return probeLocations(ctx, [
      {
        path: darwin ? 'Library/Caches/go-build' : '.cache/go-build',
        displayName: 'Go build cache',
        risk: 'low',
        reason: 'Compiled package cache',
        regeneration: 'Rebuilt by go build',
        native: {
          tool: 'go',
          command: {
            adapterId: 'go-clean-cache',
            preview: 'go clean -cache',
            description: 'Clear the Go build cache using go',
          },
        },
      },
      {
        path: 'go/pkg/mod',
        displayName: 'Go module cache',
        risk: 'medium',
        reason: 'Downloaded module sources (read-only files)',
        regeneration: 'go mod download',
        method: 'none',
        native: {
          tool: 'go',
          command: {
            adapterId: 'go-clean-modcache',
            preview: 'go clean -modcache',
            description: 'Clear the Go module cache using go',
          },
        },
      },
    ]);
  },
};

export const rubyScanner: ScannerDefinition = {
  id: 'ruby',
  name: 'Ruby',
  category: 'ruby',
  description: 'Bundler download cache and project vendor/bundle directories.',
  platforms: ['darwin', 'linux'],
  detection: 'Known ~/.bundle/cache; vendor/bundle beside Gemfile.',
  permissions: 'Read access to home and scan roots.',
  riskPolicy:
    'Bundler cache low; vendor/bundle medium. Installed gems (~/.gem, rbenv) are never candidates.',
  cleanupStrategy: 'Move to Trash.',
  regeneration: 'bundle install',
  cancellation: 'Abort checked per directory.',
  errorHandling: 'Per-item warnings.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: '.bundle/cache',
        displayName: 'Bundler cache',
        risk: 'low',
        reason: 'Downloaded gem archives',
        regeneration: 'bundle install',
      },
    ]);
  },
  projectRules: [
    {
      names: ['vendor'],
      technologies: ['ruby'],
      async match(ctx) {
        if (!has(ctx, 'Gemfile')) return null;
        const bundle = `${ctx.path}/bundle`;
        if ((await ctx.exists(bundle)) !== 'directory') return null;
        if (!(await isGitIgnored(ctx, 'vendor/bundle')) && !(await isGitIgnored(ctx, 'vendor')))
          return null;
        return {
          path: bundle,
          risk: 'medium',
          artifactKind: 'dependencies',
          reason: 'Gems installed into the project',
          evidence: ['Gemfile present', 'vendor/bundle is Git-ignored'],
          regeneration: 'bundle install',
        };
      },
    },
  ],
};
