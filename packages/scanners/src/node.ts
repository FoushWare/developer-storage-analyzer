import path from 'node:path';
import type { ArtifactContext, ArtifactRule, ScannerDefinition } from '@dsa/core';
import { has, hasMatching, isGitIgnored, probeLocations, type LocationSpec } from './helpers.ts';

const LOCKS = ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', 'bun.lockb', 'bun.lock'];

/** Lockfile in the project or in an enclosing workspace root. */
function findLock(ctx: ArtifactContext): { lock: string; inWorkspace: boolean } | null {
  const own = LOCKS.find((l) => ctx.rootEntries.has(l));
  if (own) return { lock: own, inWorkspace: false };
  for (const entries of ctx.ancestorEntries) {
    const l = LOCKS.find((x) => entries.has(x));
    if (l) return { lock: l, inWorkspace: true };
  }
  return null;
}

const pmInstall = (lock: string | undefined) =>
  lock === 'pnpm-lock.yaml'
    ? 'pnpm install'
    : lock === 'yarn.lock'
      ? 'yarn install'
      : lock === 'bun.lockb' || lock === 'bun.lock'
        ? 'bun install'
        : lock === 'package-lock.json'
          ? 'npm ci'
          : 'npm install';

const nodeModules: ArtifactRule = {
  names: ['node_modules'],
  async match(ctx) {
    if (!has(ctx, 'package.json')) return null;
    const found = findLock(ctx);
    const lock = found?.lock;
    return {
      risk: lock ? 'low' : 'medium',
      artifactKind: 'dependencies',
      reason: lock
        ? 'Installed dependencies; reproducible from the lockfile'
        : 'Installed dependencies; no lockfile found, so a reinstall may resolve different versions',
      evidence: [
        'package.json next to node_modules',
        ...(found
          ? [`Lockfile ${found.lock}${found.inWorkspace ? ' in workspace root' : ''}`]
          : []),
      ],
      regeneration: found?.inWorkspace
        ? `${pmInstall(lock)} (from the workspace root)`
        : pmInstall(lock),
      safetyNotes:
        lock === 'pnpm-lock.yaml'
          ? [
              'pnpm hard-links files from its global store; removing node_modules frees only the unshared part',
            ]
          : [],
    };
  },
};

const frameworkCache = (
  name: string,
  label: string,
  configRe: RegExp,
  regen: string,
): ArtifactRule => ({
  names: [name],
  async match(ctx) {
    if (!has(ctx, 'package.json')) return null;
    const configured = hasMatching(ctx, configRe);
    return {
      risk: configured ? 'low' : 'medium',
      reason: `${label} build output/cache`,
      evidence: [
        'package.json present',
        configured ? `${label} config file present` : `Directory name ${name} only`,
      ],
      regeneration: regen,
    };
  },
});

const nxCache: ArtifactRule = {
  names: ['.nx'],
  async match(ctx) {
    if (!has(ctx, 'nx.json')) return null;
    const cachePath = `${ctx.path}/cache`;
    if ((await ctx.exists(cachePath)) !== 'directory') return null;
    return {
      path: cachePath,
      risk: 'low',
      artifactKind: 'cache',
      reason: 'Nx local computation cache',
      evidence: ['nx.json present', '.nx/cache exists'],
      regeneration: 'Rebuilt automatically by the next nx run (or `nx reset`)',
    };
  },
};

const turboCache: ArtifactRule = {
  names: ['.turbo'],
  async match(ctx) {
    if (!has(ctx, 'turbo.json', 'package.json')) return null;
    return {
      risk: 'low',
      artifactKind: 'cache',
      reason: 'Turborepo local cache',
      evidence: ['.turbo directory in a JavaScript project'],
      regeneration: 'Rebuilt automatically by the next turbo run',
    };
  },
};

const buildOutput: ArtifactRule = {
  names: ['dist', 'build', 'out'],
  async match(ctx) {
    if (!has(ctx, 'package.json')) return null;
    const tool = hasMatching(
      ctx,
      /^(vite|rollup|webpack|tsup|esbuild)\.config\.|^tsconfig\.json$|^next\.config\./,
    );
    if (!tool) return null;
    if (!(await isGitIgnored(ctx, ctx.name))) return null; // tracked or unknown: may be hand-written or a release artefact
    return {
      risk: 'medium',
      reason: 'Build output ignored by Git in a project with a build tool configuration',
      evidence: [
        'package.json present',
        'Build tool configuration present',
        `${ctx.name} listed in .gitignore`,
      ],
      regeneration: 'Re-run the project build script (e.g. `npm run build`)',
      safetyNotes: ['Build folders can contain deployment artefacts; review before removing'],
    };
  },
};

const coverage: ArtifactRule = {
  names: ['coverage', '.nyc_output'],
  async match(ctx) {
    if (!has(ctx, 'package.json')) return null;
    const lcov =
      (await ctx.exists(`${ctx.path}/lcov.info`)) === 'file' ||
      (await ctx.exists(`${ctx.path}/coverage-final.json`)) === 'file';
    if (!lcov && ctx.name === 'coverage') return null;
    return {
      risk: 'low',
      reason: 'Test coverage report',
      evidence: [lcov ? 'Coverage report files present' : '.nyc_output directory'],
      regeneration: 'Re-run tests with coverage enabled',
    };
  },
};

const storybook: ArtifactRule = {
  names: ['storybook-static'],
  async match(ctx) {
    if (!has(ctx, 'package.json')) return null;
    return {
      risk: 'low',
      reason: 'Static Storybook build',
      evidence: [
        'storybook-static in a JavaScript project',
        ...(has(ctx, '.storybook') ? ['.storybook config present'] : []),
      ],
      regeneration: 'npm run build-storybook',
    };
  },
};

export const nodeProjectScanner: ScannerDefinition = {
  id: 'node-projects',
  name: 'Node.js project artifacts',
  category: 'node',
  description: 'node_modules folders and framework build caches inside JavaScript projects.',
  platforms: ['darwin', 'linux', 'win32'],
  detection:
    'Project traversal; requires package.json beside the folder. Build folders also require a build tool config and a .gitignore entry.',
  permissions:
    'Read access to the scan roots. No file contents are read except the project root .gitignore.',
  riskPolicy:
    'node_modules with a lockfile is low risk; without a lockfile medium. dist/build/out are medium and only reported when Git-ignored.',
  cleanupStrategy: 'Move to Trash (or permanent delete with separate confirmation).',
  regeneration:
    'Reinstall with the project package manager; rebuild with the project build script.',
  cancellation: 'Checks the abort signal between directory reads.',
  errorHandling:
    'Unreadable directories are reported as permission warnings; sizes become partial.',
  projectRules: [nodeModules, nxCache, turboCache, coverage, storybook],
};

export const jsBuildScanner: ScannerDefinition = {
  id: 'js-build-artifacts',
  name: 'JavaScript build outputs',
  category: 'build-artifacts',
  description:
    'Next.js, Nuxt, SvelteKit, Vite, Parcel, Angular, Astro, Docusaurus, Vercel output and Git-ignored dist/build folders.',
  platforms: ['darwin', 'linux', 'win32'],
  detection:
    'Project traversal; folder names matched together with package.json and framework configuration files.',
  permissions: 'Read access to the scan roots.',
  riskPolicy:
    'Framework caches with matching config are low risk; generic build folders are medium and must be Git-ignored.',
  cleanupStrategy: 'Move to Trash.',
  regeneration: 'Re-run the framework build or dev server.',
  cancellation: 'Abort signal checked per directory.',
  errorHandling: 'Per-item warnings; never fails the whole scan.',
  projectRules: [
    frameworkCache('.next', 'Next.js', /^next\.config\./, 'next build (or next dev)'),
    frameworkCache('.nuxt', 'Nuxt', /^nuxt\.config\./, 'nuxt build'),
    frameworkCache('.svelte-kit', 'SvelteKit', /^svelte\.config\./, 'vite build / svelte-kit sync'),
    frameworkCache(
      '.parcel-cache',
      'Parcel',
      /^\.parcelrc$|^package\.json$/,
      'Rebuilt by the next parcel run',
    ),
    frameworkCache('.angular', 'Angular', /^angular\.json$/, 'Rebuilt by the next ng build'),
    frameworkCache('.vite', 'Vite', /^vite\.config\./, 'Rebuilt by the next vite run'),
    frameworkCache('.astro', 'Astro', /^astro\.config\./, 'Recreated by astro dev / astro build'),
    frameworkCache(
      '.docusaurus',
      'Docusaurus',
      /^docusaurus\.config\./,
      'Recreated by docusaurus start / build',
    ),
    frameworkCache('.output', 'Nuxt/Nitro', /^(nuxt|nitro)\.config\./, 'nuxt build'),
    {
      names: ['.vercel'],
      async match(ctx) {
        if (!has(ctx, 'package.json')) return null;
        if ((await ctx.exists(`${ctx.path}/output`)) !== 'directory') return null;
        return {
          path: `${ctx.path}/output`,
          risk: 'low',
          reason: 'Vercel Build Output (local vercel build)',
          evidence: ['package.json present', '.vercel/output exists'],
          regeneration: 'vercel build',
          safetyNotes: ['Only .vercel/output is proposed; the project link in .vercel stays'],
        };
      },
    },
    buildOutput,
  ],
};

/** Default Windows locations (#66, stage 1: report only, cleanup is off on Windows). */
const WINDOWS_NODE_CACHES: LocationSpec[] = [
  {
    path: path.join('AppData', 'Local', 'npm-cache', '_cacache'),
    displayName: 'npm cache',
    risk: 'low',
    reason: 'npm content-addressable download cache',
    regeneration: 'Re-downloaded by npm on demand',
  },
  {
    path: path.join('AppData', 'Local', 'pnpm', 'store'),
    displayName: 'pnpm store',
    risk: 'medium',
    reason: 'pnpm global content-addressable store shared by all pnpm projects',
    regeneration: 'Re-downloaded by pnpm install',
    method: 'none',
  },
  {
    path: path.join('AppData', 'Local', 'Yarn', 'Cache'),
    displayName: 'Yarn cache',
    risk: 'low',
    reason: 'Yarn classic global cache',
    regeneration: 'Re-downloaded by yarn install',
  },
  {
    path: path.join('AppData', 'Local', 'Yarn', 'Berry', 'cache'),
    displayName: 'Yarn Berry global cache',
    risk: 'low',
    reason: 'Yarn 2+ global cache',
    regeneration: 'Re-downloaded by yarn install',
  },
  {
    path: path.join('.bun', 'install', 'cache'),
    displayName: 'Bun install cache',
    risk: 'low',
    reason: 'Bun package download cache',
    regeneration: 'Re-downloaded by bun install',
  },
  {
    path: path.join('AppData', 'Local', 'node', 'corepack'),
    displayName: 'Corepack cache',
    risk: 'low',
    reason: 'Package manager binaries downloaded by Corepack',
    regeneration: 'Downloaded again by Corepack when needed',
  },
];

export const nodeCachesScanner: ScannerDefinition = {
  id: 'node-caches',
  name: 'JavaScript package manager caches',
  category: 'package-cache',
  description: 'npm, pnpm, Yarn, Bun and Corepack global caches/stores.',
  platforms: ['darwin', 'linux', 'win32'],
  detection: 'Known default locations in the home directory.',
  permissions: 'Read access to the home directory.',
  riskPolicy: 'Caches are low risk; the pnpm store is medium because projects hard-link into it.',
  cleanupStrategy:
    'Prefer the package manager’s own command (npm cache clean, pnpm store prune, yarn cache clean); otherwise move to Trash.',
  regeneration: 'Packages are downloaded again on the next install (requires network).',
  cancellation: 'Short, bounded probe; abort checked between locations.',
  errorHandling: 'Missing locations are skipped silently; permission errors reported.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    if (ctx.platform.platform === 'win32') return probeLocations(ctx, WINDOWS_NODE_CACHES);
    return probeLocations(ctx, [
      {
        path: '.npm/_cacache',
        displayName: 'npm cache',
        risk: 'low',
        reason: 'npm content-addressable download cache',
        regeneration: 'Re-downloaded by npm on demand',
        native: {
          tool: 'npm',
          command: {
            adapterId: 'npm-cache-clean',
            preview: 'npm cache clean --force',
            description: 'Clear the npm cache using npm itself',
          },
        },
      },
      {
        path: darwin ? 'Library/pnpm/store' : '.local/share/pnpm/store',
        displayName: 'pnpm store',
        risk: 'medium',
        reason: 'pnpm global content-addressable store shared by all pnpm projects',
        regeneration: 'Re-downloaded by pnpm install',
        safetyNotes: ['`pnpm store prune` removes only packages not referenced by any project'],
        native: {
          tool: 'pnpm',
          command: {
            adapterId: 'pnpm-store-prune',
            preview: 'pnpm store prune',
            description: 'Remove unreferenced packages from the pnpm store',
          },
        },
        method: 'none',
      },
      {
        path: '.pnpm-store',
        displayName: 'pnpm store (legacy location)',
        risk: 'medium',
        reason: 'pnpm content-addressable store in the legacy home location',
        regeneration: 'Re-downloaded by pnpm install',
        native: {
          tool: 'pnpm',
          command: {
            adapterId: 'pnpm-store-prune',
            preview: 'pnpm store prune',
            description: 'Remove unreferenced packages from the pnpm store',
          },
        },
        method: 'none',
      },
      {
        path: darwin ? 'Library/Caches/Yarn' : '.cache/yarn',
        displayName: 'Yarn cache',
        risk: 'low',
        reason: 'Yarn classic global cache',
        regeneration: 'Re-downloaded by yarn install',
        native: {
          tool: 'yarn',
          command: {
            adapterId: 'yarn-cache-clean',
            preview: 'yarn cache clean',
            description: 'Clear the Yarn cache using Yarn',
          },
        },
      },
      {
        path: '.yarn/berry/cache',
        displayName: 'Yarn Berry global cache',
        risk: 'low',
        reason: 'Yarn 2+ global cache',
        regeneration: 'Re-downloaded by yarn install',
      },
      {
        path: '.bun/install/cache',
        displayName: 'Bun install cache',
        risk: 'low',
        reason: 'Bun package download cache',
        regeneration: 'Re-downloaded by bun install',
      },
      {
        path: darwin ? 'Library/Caches/node/corepack' : '.cache/node/corepack',
        displayName: 'Corepack cache',
        risk: 'low',
        reason: 'Package manager binaries downloaded by Corepack',
        regeneration: 'Downloaded again by Corepack when needed',
      },
      {
        path: '.cache/node/corepack',
        displayName: 'Corepack cache',
        risk: 'low',
        reason: 'Package manager binaries downloaded by Corepack',
        regeneration: 'Downloaded again by Corepack when needed',
      },
    ]);
  },
};
