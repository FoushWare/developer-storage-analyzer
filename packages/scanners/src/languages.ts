import type { ScannerDefinition } from '@dsa/core';
import { besideMarker, isGitIgnored, probeLocations, userCache } from './helpers.ts';

/** PHP, .NET, conda, Deno, Elixir, Haskell, Scala, Zig and C/C++ (#80). */
export const languagesScanner: ScannerDefinition = {
  id: 'more-languages',
  name: 'More languages',
  category: 'languages',
  description:
    'Package caches and build folders for PHP (Composer), .NET (NuGet), conda, Deno, Elixir, Haskell, Scala, Zig and C/C++ (ccache, sccache, Bazel, CMake).',
  platforms: ['darwin', 'linux'],
  detection:
    'Known cache locations; project traversal for build folders beside composer.lock, *.csproj, mix.exs, *.cabal, stack.yaml, build.sbt, build.zig or CMakeLists.txt.',
  permissions: 'Read access to the home directory and scan roots.',
  riskPolicy:
    'Download and compiler caches are low. NuGet global packages, conda package cache, Haskell Stack snapshots and Bazel output are medium. vendor/ is low only when Git-ignored.',
  cleanupStrategy: 'Move to Trash.',
  regeneration:
    'Restored by the ecosystem’s install/restore/build command (composer install, dotnet restore, mix deps.get, cabal build, sbt compile, zig build, cmake --build).',
  cancellation: 'Abort checked between locations and per directory.',
  errorHandling: 'Missing tools are skipped; permission errors become warnings.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    const condas = ['miniconda3', 'anaconda3', 'miniforge3', 'mambaforge', 'opt/miniconda3'];
    return probeLocations(ctx, [
      {
        path: userCache(ctx, 'composer'),
        displayName: 'Composer cache',
        risk: 'low',
        reason: 'Downloaded PHP packages',
        regeneration: 'Re-downloaded by composer install',
      },
      {
        path: '.composer/cache',
        displayName: 'Composer cache (legacy location)',
        risk: 'low',
        reason: 'Downloaded PHP packages',
        regeneration: 'Re-downloaded by composer install',
      },
      {
        path: '.nuget/packages',
        displayName: 'NuGet global packages',
        risk: 'medium',
        reason: '.NET packages restored for all projects',
        regeneration: 'dotnet restore (network needed)',
        safetyNotes: ['Offline builds fail until packages are restored again'],
      },
      {
        path: '.local/share/NuGet/http-cache',
        displayName: 'NuGet HTTP cache',
        risk: 'low',
        reason: 'Cached NuGet feed responses and downloads',
        regeneration: 'Re-downloaded on the next restore',
      },
      ...condas.map((d) => ({
        path: `${d}/pkgs`,
        displayName: `conda package cache (${d.split('/').pop()})`,
        risk: 'medium' as const,
        reason: 'Downloaded conda packages',
        regeneration: 'Re-downloaded by conda/mamba install',
        safetyNotes: [
          'Environments may hard-link files from here; prefer `conda clean --all`, which keeps packages still in use',
        ],
      })),
      {
        path: '.conda/pkgs',
        displayName: 'conda package cache',
        risk: 'medium',
        reason: 'Downloaded conda packages',
        regeneration: 'Re-downloaded by conda install',
        safetyNotes: ['Prefer `conda clean --all`, which keeps packages still in use'],
      },
      {
        path: userCache(ctx, 'deno'),
        displayName: 'Deno cache',
        risk: 'low',
        reason: 'Downloaded remote modules and compiled code',
        regeneration: 'Re-downloaded on the next deno run',
      },
      {
        path: '.hex/packages',
        displayName: 'Hex package cache',
        risk: 'low',
        reason: 'Downloaded Elixir/Erlang packages',
        regeneration: 'mix deps.get',
      },
      {
        path: '.cabal/packages',
        displayName: 'Cabal package cache',
        risk: 'low',
        reason: 'Downloaded Haskell package tarballs',
        regeneration: 'cabal update && cabal build',
      },
      {
        path: '.stack/snapshots',
        displayName: 'Haskell Stack snapshots',
        risk: 'medium',
        reason: 'Compiled snapshot packages',
        regeneration: 'stack build (slow: packages are compiled again)',
      },
      {
        path: '.ghcup/cache',
        displayName: 'GHCup download cache',
        risk: 'low',
        reason: 'Downloaded GHC/cabal/stack archives',
        regeneration: 'Re-downloaded by ghcup install',
      },
      {
        path: darwin ? 'Library/Caches/Coursier' : '.cache/coursier',
        displayName: 'Coursier cache',
        risk: 'low',
        reason: 'Scala/JVM artifacts downloaded by Coursier (sbt, Mill, Metals)',
        regeneration: 'Re-downloaded on the next build',
      },
      {
        path: '.ivy2/cache',
        displayName: 'Ivy cache',
        risk: 'low',
        reason: 'Artifacts downloaded by Ivy/older sbt',
        regeneration: 'Re-downloaded on the next build',
      },
      {
        path: '.sbt/boot',
        displayName: 'sbt boot cache',
        risk: 'low',
        reason: 'Downloaded sbt launchers and Scala compilers',
        regeneration: 'Re-downloaded by sbt',
      },
      {
        path: '.cache/zig',
        displayName: 'Zig global cache',
        risk: 'low',
        reason: 'Zig compiler cache',
        regeneration: 'Rebuilt by zig build',
      },
      {
        path: userCache(ctx, 'ccache'),
        displayName: 'ccache',
        risk: 'low',
        reason: 'C/C++ compiler output cache',
        regeneration: 'Filled again by the next builds (first builds slower)',
      },
      {
        path: '.ccache',
        displayName: 'ccache (legacy location)',
        risk: 'low',
        reason: 'C/C++ compiler output cache',
        regeneration: 'Filled again by the next builds',
      },
      {
        path: darwin ? 'Library/Caches/Mozilla.sccache' : '.cache/sccache',
        displayName: 'sccache',
        risk: 'low',
        reason: 'Shared compiler cache (Rust, C/C++)',
        regeneration: 'Filled again by the next builds',
      },
      ...(darwin
        ? []
        : [
            {
              path: '.cache/bazel',
              displayName: 'Bazel output base',
              risk: 'medium' as const,
              reason: 'Bazel build outputs, external repositories and disk cache',
              regeneration: 'bazel build (full rebuild and re-fetch)',
              safetyNotes: ['Prefer `bazel clean --expunge` inside each workspace'],
            },
          ]),
      {
        path: '.cache/pre-commit',
        displayName: 'pre-commit hook environments',
        risk: 'low',
        reason: 'Hook repositories and environments installed by pre-commit',
        regeneration: 'Re-installed on the next commit (or pre-commit install-hooks)',
      },
    ]);
  },
  projectRules: [
    {
      names: ['vendor'],
      technologies: ['php'],
      async match(ctx) {
        if (!ctx.rootEntries.has('composer.lock')) return null;
        const ignored = await isGitIgnored(ctx, 'vendor');
        return {
          risk: ignored ? 'low' : 'medium',
          artifactKind: 'dependencies',
          reason: 'Composer vendor folder',
          evidence: [
            'composer.lock beside vendor/',
            ignored ? 'vendor/ is Git-ignored' : 'vendor/ is not Git-ignored (may be committed)',
          ],
          regeneration: 'composer install',
        };
      },
    },
    besideMarker({
      names: ['bin', 'obj'],
      technologies: ['dotnet'],
      marker: /\.(cs|fs|vb)proj$/,
      markerLabel: '.NET project file',
      label: '.NET build output',
      regeneration: 'dotnet build',
    }),
    besideMarker({
      names: ['_build'],
      technologies: ['elixir'],
      marker: /^mix\.exs$/,
      markerLabel: 'mix.exs',
      label: 'Elixir build output',
      regeneration: 'mix compile',
    }),
    besideMarker({
      names: ['deps'],
      technologies: ['elixir'],
      marker: /^mix\.lock$/,
      markerLabel: 'mix.lock',
      label: 'Elixir dependencies',
      artifactKind: 'dependencies',
      regeneration: 'mix deps.get',
    }),
    besideMarker({
      names: ['dist-newstyle'],
      technologies: ['haskell'],
      marker: /\.cabal$|^cabal\.project$/,
      markerLabel: 'Cabal project file',
      label: 'Cabal build output',
      regeneration: 'cabal build',
    }),
    besideMarker({
      names: ['.stack-work'],
      technologies: ['haskell'],
      marker: /^stack\.yaml$/,
      markerLabel: 'stack.yaml',
      label: 'Stack build output',
      regeneration: 'stack build',
    }),
    besideMarker({
      names: ['target'],
      technologies: ['scala'],
      marker: /^build\.sbt$/,
      markerLabel: 'build.sbt',
      label: 'sbt build output',
      regeneration: 'sbt compile',
    }),
    besideMarker({
      names: ['.zig-cache', 'zig-cache', 'zig-out'],
      technologies: ['zig'],
      marker: /^build\.zig$/,
      markerLabel: 'build.zig',
      label: 'Zig build cache/output',
      regeneration: 'zig build',
    }),
    besideMarker({
      names: [
        'cmake-build-debug',
        'cmake-build-release',
        'cmake-build-relwithdebinfo',
        'cmake-build-minsizerel',
      ],
      technologies: ['cmake'],
      marker: /^CMakeLists\.txt$/,
      markerLabel: 'CMakeLists.txt',
      label: 'CMake build folder (CLion)',
      regeneration: 'Reconfigure and rebuild with CMake',
    }),
    {
      names: ['build'],
      technologies: ['cmake'],
      async match(ctx) {
        if (!ctx.rootEntries.has('CMakeLists.txt')) return null;
        if ((await ctx.exists(`${ctx.path}/CMakeCache.txt`)) !== 'file') return null;
        return {
          risk: 'low',
          reason: 'CMake build folder',
          evidence: ['CMakeLists.txt beside build/', 'build/CMakeCache.txt present'],
          regeneration: 'cmake -B build && cmake --build build',
        };
      },
    },
  ],
};
