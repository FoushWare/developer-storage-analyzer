import path from 'node:path';
import type { ProductionRole, StorageCategory } from '@dsa/contracts';

/**
 * Storage classification for the inventory (deep and full disk scans).
 *
 * Each file gets exactly one category, decided in this order:
 *  1. where it lives: a structural folder category inherited from the nearest folder that
 *     has one (Trash, app bundle, node_modules, package cache, build output, .git, AI
 *     models, containers, VMs, device backups, developer tools, logs, temporary, app data);
 *  2. its file type (videos, audio, images, screenshots, archives, disk images,
 *     installers, documents, logs); media inside a developer project become
 *     production media;
 *  3. its location: Downloads, a developer project, otherwise "other".
 *
 * Names and metadata only: file contents are never read.
 */

export interface FolderContext {
  /** Structural category inherited by everything inside (null: decided per file). */
  category: StorageCategory | null;
  /** Inside a developer project (a folder with a project marker). */
  project: boolean;
  /** Role of media files here when inside a project. */
  role: ProductionRole | null;
  /** Inside ~/Downloads. */
  downloads: boolean;
}

export const ROOT_CONTEXT: FolderContext = {
  category: null,
  project: false,
  role: null,
  downloads: false,
};

const PROJECT_MARKERS = new Set([
  'package.json',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'requirements.txt',
  'Gemfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'pubspec.yaml',
  'composer.json',
  'Package.swift',
  'remotion.config.ts',
  'remotion.config.js',
  'deno.json',
  'mix.exs',
  'CMakeLists.txt',
]);

/** Folder names that are dependency installs wherever they appear. */
const DEPENDENCY_DIRS = new Set(['node_modules', 'bower_components', 'Pods', '.venv', 'venv']);
/** Folder names that are generated build output wherever they appear. */
const BUILD_DIRS = new Set([
  'DerivedData',
  '.next',
  '.nuxt',
  '.turbo',
  '.parcel-cache',
  '.angular',
  '.svelte-kit',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.dart_tool',
]);
/** Generated only when the parent folder is a project of the matching kind. */
const PROJECT_BUILD: Array<[string, string[]]> = [
  ['target', ['Cargo.toml', 'pom.xml']],
  ['build', ['package.json', 'build.gradle', 'build.gradle.kts', 'pubspec.yaml', 'CMakeLists.txt']],
  ['.gradle', ['build.gradle', 'build.gradle.kts', 'settings.gradle']],
];

/** Home-relative folders with a fixed category (first match on the longest prefix). */
const HOME_RULES: Array<[string, StorageCategory]> = [
  ['.Trash', 'trash'],
  ['.local/share/Trash', 'trash'],
  ['Applications', 'applications'],
  // package caches
  ['.npm', 'package-caches'],
  ['.pnpm-store', 'package-caches'],
  ['Library/pnpm', 'package-caches'],
  ['.yarn/berry/cache', 'package-caches'],
  ['Library/Caches/Yarn', 'package-caches'],
  ['.cache/yarn', 'package-caches'],
  ['.bun/install/cache', 'package-caches'],
  ['.cache/pip', 'package-caches'],
  ['Library/Caches/pip', 'package-caches'],
  ['.cache/uv', 'package-caches'],
  ['Library/Caches/uv', 'package-caches'],
  ['.gradle/caches', 'package-caches'],
  ['.gradle/wrapper', 'package-caches'],
  ['.m2/repository', 'package-caches'],
  ['.cargo/registry', 'package-caches'],
  ['.cargo/git', 'package-caches'],
  ['go/pkg/mod', 'package-caches'],
  ['Library/Caches/go-build', 'package-caches'],
  ['Library/Caches/Homebrew', 'package-caches'],
  ['Library/Caches/CocoaPods', 'package-caches'],
  ['.cocoapods', 'package-caches'],
  ['.pub-cache', 'package-caches'],
  ['.nuget/packages', 'package-caches'],
  ['.composer/cache', 'package-caches'],
  ['Library/Caches/ms-playwright', 'package-caches'],
  ['.cache/ms-playwright', 'package-caches'],
  ['.cache/puppeteer', 'package-caches'],
  // AI models
  ['.ollama', 'ai-models'],
  ['.cache/huggingface', 'ai-models'],
  ['.lmstudio', 'ai-models'],
  ['Library/Application Support/LM Studio', 'ai-models'],
  ['.cache/whisper', 'ai-models'],
  ['.cache/torch', 'ai-models'],
  // containers and virtual machines
  ['Library/Containers/com.docker.docker', 'containers'],
  ['.orbstack', 'containers'],
  ['Library/Group Containers/HUAQ24HBR6.dev.orbstack', 'containers'],
  ['.colima', 'containers'],
  ['.lima', 'containers'],
  ['.local/share/containers', 'containers'],
  ['.docker', 'containers'],
  ['Library/Containers/com.utmapp.UTM', 'virtual-machines'],
  ['Parallels', 'virtual-machines'],
  ['Virtual Machines.localized', 'virtual-machines'],
  ['VirtualBox VMs', 'virtual-machines'],
  ['.vagrant.d', 'virtual-machines'],
  ['Library/Application Support/MobileSync/Backup', 'device-backups'],
  // developer tools, SDKs, simulators
  ['Library/Developer', 'developer-tools'],
  ['Library/Android', 'developer-tools'],
  ['.android', 'developer-tools'],
  ['.rustup', 'developer-tools'],
  ['.cargo', 'developer-tools'],
  ['.nvm', 'developer-tools'],
  ['.pyenv', 'developer-tools'],
  ['.rbenv', 'developer-tools'],
  ['.sdkman', 'developer-tools'],
  ['.volta', 'developer-tools'],
  ['.bun', 'developer-tools'],
  ['.deno', 'developer-tools'],
  ['.local/share/mise', 'developer-tools'],
  ['.asdf', 'developer-tools'],
  ['.gradle', 'developer-tools'],
  ['flutter', 'developer-tools'],
  ['go', 'developer-tools'],
  // logs, temporary files and caches, app data
  ['Library/Logs', 'logs'],
  ['Library/Caches', 'temporary'],
  ['.cache', 'temporary'],
  ['.Trash', 'trash'],
  ['Library', 'app-support'],
];
/** Absolute folders with a fixed category (full disk analysis). */
const SYSTEM_RULES: Array<[string, StorageCategory]> = [
  ['/Applications', 'applications'],
  ['/Library/Developer', 'developer-tools'],
  ['/Library/Logs', 'logs'],
  ['/Library/Caches', 'temporary'],
  ['/Library', 'app-support'],
  ['/opt/homebrew', 'developer-tools'],
  ['/usr/local', 'developer-tools'],
  ['/private/var/folders', 'temporary'],
  ['/private/tmp', 'temporary'],
  ['/private/var/tmp', 'temporary'],
  ['/private/var/log', 'logs'],
  ['/private/var', 'system-data'],
  ['/usr', 'system-data'],
  ['/System', 'system-data'],
  ['/Users/Shared', 'other'],
  ['/var/log', 'logs'],
  ['/var/tmp', 'temporary'],
  ['/tmp', 'temporary'],
  ['/var', 'system-data'],
];

const BUNDLE_CATEGORY: Array<[RegExp, StorageCategory]> = [
  [/\.app$/i, 'applications'],
  [/\.(photoslibrary|migratedphotolibrary|photolibrary|aplibrary|lrlibrary|lrdata)$/i, 'images'],
  [/\.(musiclibrary|logicx|band)$/i, 'audio'],
  [/\.(tvlibrary|fcpbundle|imovielibrary|imovieproject|rcproject)$/i, 'videos'],
  [/\.(utm|vmwarevm|pvm)$/i, 'virtual-machines'],
  [/\.(sparsebundle)$/i, 'disk-images'],
];

const OUTPUT_DIRS = new Set(['out', 'renders', 'render', 'exports', 'export', 'output', 'outputs']);
const SOURCE_DIRS = new Set(['public', 'assets', 'src', 'static', 'media', 'footage', 'raw']);
const INTERMEDIATE_DIRS = new Set([
  'tmp',
  'temp',
  '.cache',
  'cache',
  'frames',
  'preview',
  'previews',
  '.remotion',
  'proxies',
]);

const ext = (name: string) => {
  const d = name.lastIndexOf('.');
  return d > 0 ? name.slice(d + 1).toLowerCase() : '';
};
const set = (s: string) => new Set(s.split(' '));
const VIDEO = set('mov mp4 m4v mkv avi webm wmv flv mpg mpeg 3gp mts m2ts prores mxf');
const IMAGE = set(
  'jpg jpeg png heic heif webp gif tif tiff bmp avif raw dng cr2 cr3 nef arw orf rw2 raf srw pef psd exr',
);
const AUDIO = set('mp3 wav m4a aac flac aif aiff ogg oga opus wma caf');
const DOCUMENT = set(
  'pdf doc docx xls xlsx ppt pptx key pages numbers odt ods odp rtf txt csv epub md',
);
const ARCHIVE = set('zip tar gz tgz bz2 xz 7z rar zst lz4');
const DISK_IMAGE = set('iso img sparseimage vmdk qcow2 vdi vhd vhdx ova');
const INSTALLER = set('dmg pkg mpkg xip ipsw ipa apk aab msi exe');
const SCREENSHOT =
  /^(screenshot|screen shot|bildschirmfoto|capture d.écran|captura de pantalla|لقطة شاشة|cleanshot)/i;

/** Category from the file name alone (null: no type rule matched). */
export function typeCategory(name: string): StorageCategory | null {
  const e = ext(name);
  if (VIDEO.has(e)) return 'videos';
  if (IMAGE.has(e)) return SCREENSHOT.test(name) ? 'screenshots' : 'images';
  if (AUDIO.has(e)) return 'audio';
  if (INSTALLER.has(e)) return 'installers';
  if (DISK_IMAGE.has(e)) return 'disk-images';
  if (ARCHIVE.has(e)) return 'archives';
  if (DOCUMENT.has(e)) return 'documents';
  if (e === 'log') return 'logs';
  return null;
}

export class Classifier {
  private readonly homeRules: Array<[string, StorageCategory]>;
  private readonly systemRules: Array<[string, StorageCategory]>;
  private readonly downloads: string;
  constructor(
    readonly home: string,
    opts: { trashDir?: string | null; applicationDirs?: string[] } = {},
  ) {
    const abs = (r: string) => path.join(home, r);
    this.homeRules = HOME_RULES.map(([r, c]) => [abs(r), c] as [string, StorageCategory]);
    if (opts.trashDir) this.homeRules.unshift([opts.trashDir, 'trash']);
    for (const a of opts.applicationDirs ?? []) this.homeRules.unshift([a, 'applications']);
    this.systemRules = SYSTEM_RULES;
    this.downloads = abs('Downloads');
  }

  private fixed(p: string): StorageCategory | null {
    for (const [r, c] of this.homeRules) if (p === r) return c;
    if (p.startsWith(this.home + path.sep)) return null;
    for (const [r, c] of this.systemRules) if (p === r) return c;
    return null;
  }

  /**
   * Context of a child folder, given the parent's context, the child's display path,
   * its name and the names of the parent's entries (for project-kind checks).
   */
  child(
    parent: FolderContext,
    p: string,
    name: string,
    parentEntries: ReadonlySet<string>,
    ownEntries: ReadonlySet<string> | null,
  ): FolderContext {
    const ctx: FolderContext = { ...parent };
    if (p === this.downloads) ctx.downloads = true;
    // Structural categories never change once set, except the broad ones (app data,
    // temporary, other), which a more specific rule deeper down can refine.
    const broad =
      ctx.category === null ||
      ctx.category === 'app-support' ||
      ctx.category === 'temporary' ||
      ctx.category === 'developer-tools' ||
      ctx.category === 'other';
    if (broad) {
      const fixed = this.fixed(p);
      if (fixed) ctx.category = fixed;
      else if (name === '.git') ctx.category = 'git';
      else if (DEPENDENCY_DIRS.has(name)) ctx.category = 'dependencies';
      else if (BUILD_DIRS.has(name)) ctx.category = 'build-outputs';
      else if (
        PROJECT_BUILD.some(
          ([n, markers]) => n === name && markers.some((m) => parentEntries.has(m)),
        )
      )
        ctx.category = 'build-outputs';
      else {
        const b = BUNDLE_CATEGORY.find(([re]) => re.test(name));
        if (b) ctx.category = b[1];
      }
    }
    if (ownEntries && !ctx.project && [...PROJECT_MARKERS].some((m) => ownEntries.has(m)))
      ctx.project = true;
    if (ctx.project) {
      const n = name.toLowerCase();
      if (OUTPUT_DIRS.has(n)) ctx.role = 'output';
      else if (INTERMEDIATE_DIRS.has(n)) ctx.role = 'intermediate';
      else if (SOURCE_DIRS.has(n) && ctx.role === null) ctx.role = 'source';
    }
    return ctx;
  }

  /** Context of an inventory root itself (rules on the path, no parent). */
  root(p: string): FolderContext {
    let ctx: FolderContext = { ...ROOT_CONTEXT };
    // Apply the longest fixed rule that contains the root (e.g. a root inside ~/Library).
    // System rules never apply inside the home folder (e.g. a home under /tmp in tests).
    const inHome = p === this.home || p.startsWith(this.home + path.sep);
    const rules = [...this.homeRules, ...(inHome ? [] : this.systemRules)].filter(
      ([r]) => p === r || p.startsWith(r + path.sep),
    );
    rules.sort((a, b) => b[0].length - a[0].length);
    if (rules[0]) ctx = { ...ctx, category: rules[0][1] };
    if (p === this.downloads || p.startsWith(this.downloads + path.sep)) ctx.downloads = true;
    return ctx;
  }

  /** The category of one file in a folder with the given context. */
  file(ctx: FolderContext, name: string): StorageCategory {
    if (ctx.category && ctx.category !== 'other') return ctx.category;
    const type = typeCategory(name);
    if (type) {
      const media = type === 'videos' || type === 'audio' || type === 'images';
      if (media && ctx.project) return 'production-media';
      return type;
    }
    if (ctx.category === 'other') return 'other';
    if (ctx.downloads) return 'downloads';
    if (ctx.project) return 'developer-projects';
    return 'other';
  }
}
