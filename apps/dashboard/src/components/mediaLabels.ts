import type { MediaKind } from '@dsa/contracts/media';
import { t, type MessageKey } from '../i18n/core.ts';

const KEYS: Record<MediaKind, MessageKey> = {
  video: 'media.kind.video',
  'screen-recording': 'media.kind.screenRecording',
  image: 'media.kind.image',
  screenshot: 'media.kind.screenshot',
  audio: 'media.kind.audio',
  document: 'media.kind.document',
  archive: 'media.kind.archive',
  installer: 'media.kind.installer',
  other: 'media.kind.other',
};

/** Media kind name in the active language. */
export const mediaKindLabel = (k: MediaKind) => t(KEYS[k]);

/** Small glyph per kind for rows and cards without a thumbnail (decorative). */
export const MEDIA_ICON: Record<MediaKind, string> = {
  video: '▶',
  'screen-recording': '⏺',
  image: '▣',
  screenshot: '⛶',
  audio: '♪',
  document: '▤',
  archive: '▦',
  installer: '⬇',
  other: '◇',
};

/** Line icon per kind (see Icon.tsx) for the kind rail and empty thumbnails. */
export const MEDIA_SVG = {
  video: 'video',
  'screen-recording': 'monitor',
  image: 'image',
  screenshot: 'media',
  audio: 'music',
  document: 'doc',
  archive: 'archive',
  installer: 'package',
  other: 'file',
} as const satisfies Record<MediaKind, string>;
