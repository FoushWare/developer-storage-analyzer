import type { StorageCategory } from '@dsa/contracts';
import type { IconName } from './Icon';

/** One icon per storage category, used by the Explorer and the scan results. */
export const CATEGORY_ICON: Record<StorageCategory, IconName> = {
  trash: 'trash',
  applications: 'applications',
  dependencies: 'package',
  'package-caches': 'package',
  'build-outputs': 'cpu',
  git: 'projects',
  'ai-models': 'sparkle',
  containers: 'layers',
  'virtual-machines': 'monitor',
  'device-backups': 'shield',
  'developer-tools': 'sliders',
  'system-data': 'cpu',
  logs: 'doc',
  temporary: 'clock',
  'app-support': 'applications',
  videos: 'video',
  audio: 'music',
  images: 'image',
  screenshots: 'image',
  archives: 'archive',
  'disk-images': 'disk',
  installers: 'download',
  documents: 'doc',
  'production-media': 'media',
  downloads: 'download',
  'developer-projects': 'projects',
  other: 'file',
};

/** One icon per cleanup family (developer categories), next to its colour. */
export const FAMILY_ICON: Record<string, IconName> = {
  js: 'package',
  caches: 'archive',
  build: 'cpu',
  mobile: 'monitor',
  ai: 'sparkle',
  lang: 'projects',
  tools: 'sliders',
  other: 'folder',
};
