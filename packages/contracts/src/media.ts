/**
 * Media & Large Files: file kinds, preview types and size presets. Dependency-free, so
 * the dashboard, the scanner and the server share one definition (no zod in the bundle).
 */

export const MEDIA_KINDS = [
  'video',
  'screen-recording',
  'image',
  'screenshot',
  'audio',
  'document',
  'archive',
  'installer',
  'other',
] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

const VIDEO = [
  'mov',
  'mp4',
  'm4v',
  'mkv',
  'avi',
  'webm',
  'wmv',
  'flv',
  'mpg',
  'mpeg',
  '3gp',
  'mts',
  'm2ts',
];
const IMAGE = [
  'jpg',
  'jpeg',
  'png',
  'heic',
  'heif',
  'webp',
  'gif',
  'tif',
  'tiff',
  'bmp',
  'avif',
  // Camera RAW formats: listed as photos, previewed as metadata only.
  'raw',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'orf',
  'rw2',
  'raf',
  'srw',
  'pef',
  'psd',
];
const AUDIO = [
  'mp3',
  'wav',
  'm4a',
  'aac',
  'flac',
  'aif',
  'aiff',
  'ogg',
  'oga',
  'opus',
  'wma',
  'caf',
];
const DOCUMENT = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'key',
  'pages',
  'numbers',
  'odt',
  'ods',
  'odp',
  'rtf',
  'txt',
  'csv',
  'epub',
  'md',
];
const ARCHIVE = ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'zst', 'lz4'];
const INSTALLER = [
  'dmg',
  'pkg',
  'mpkg',
  'xip',
  'iso',
  'ipsw',
  'img',
  'ipa',
  'apk',
  'aab',
  'msi',
  'exe',
];

const KIND_BY_EXT = new Map<string, MediaKind>();
for (const [kind, list] of [
  ['video', VIDEO],
  ['image', IMAGE],
  ['audio', AUDIO],
  ['document', DOCUMENT],
  ['archive', ARCHIVE],
  ['installer', INSTALLER],
] as const)
  for (const e of list) KIND_BY_EXT.set(e, kind);

/** Lower-case extension without the dot ("" when there is none). */
export function extensionOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

// Default names macOS (and common locales) give screenshots and screen recordings.
const SCREENSHOT =
  /^(screenshot|screen shot|bildschirmfoto|capture d.écran|captura de pantalla|istantanea|schermafbeelding|لقطة شاشة|cleanshot)/i;
const RECORDING =
  /^(screen recording|bildschirmaufnahme|enregistrement de l.écran|grabación de pantalla|registrazione schermo|schermopname|تسجيل الشاشة|cleanshot)/i;

/** Classify a file by its name only (contents are never read). */
export function mediaKindOf(name: string): MediaKind {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const kind = KIND_BY_EXT.get(extensionOf(base)) ?? 'other';
  if (kind === 'image' && SCREENSHOT.test(base)) return 'screenshot';
  if (kind === 'video' && RECORDING.test(base)) return 'screen-recording';
  return kind;
}

/**
 * Formats the dashboard may show inline. Only passive media decoded by the browser:
 * never SVG, HTML, PDF or anything that can run code. Anything else falls back to
 * metadata and "Open with default app".
 */
export const PREVIEW_MIME: Readonly<Record<string, string>> = Object.freeze({
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
});

export type PreviewType = 'image' | 'video' | 'audio';

export function previewTypeOf(ext: string): PreviewType | null {
  const m = PREVIEW_MIME[ext.toLowerCase()];
  return m ? (m.split('/')[0] as PreviewType) : null;
}

/**
 * Kinds that "Open with default app" may hand to the operating system. Installers,
 * archives and unknown files are never opened from the dashboard (opening them can run
 * an installer, mount an image or launch a program); Reveal in Finder still works.
 */
export const OPENABLE_KINDS: readonly MediaKind[] = Object.freeze([
  'video',
  'screen-recording',
  'image',
  'screenshot',
  'audio',
  'document',
]);

/** Extensions never opened even when their kind is openable (scripts, macros, web pages). */
export const NEVER_OPEN_EXTENSIONS: ReadonlySet<string> = new Set([
  'html',
  'htm',
  'svg',
  'xhtml',
  'js',
  'command',
  'sh',
  'app',
  'docm',
  'xlsm',
  'pptm',
  'webloc',
]);

export function canOpenWithDefaultApp(kind: MediaKind | null | undefined, ext: string): boolean {
  return Boolean(
    kind && OPENABLE_KINDS.includes(kind) && !NEVER_OPEN_EXTENSIONS.has(ext.toLowerCase()),
  );
}

/** Size presets for the Media & Large Files filters (bytes, decimal units like Finder). */
export const SIZE_PRESETS = [50e6, 100e6, 500e6, 1e9, 5e9] as const;

/** Largest image the dashboard decodes for a grid thumbnail; bigger ones show an icon. */
export const THUMBNAIL_MAX_BYTES = 40e6;
