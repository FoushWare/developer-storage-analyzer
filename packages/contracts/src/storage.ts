/**
 * Storage inventory: categories, groups and the accounting vocabulary shared by the
 * scanner, the server and the dashboard (Comprehensive Storage Discovery & Accuracy).
 * Dependency-free so the dashboard bundle does not pull in zod.
 *
 * Every discovered file is counted in exactly ONE storage category (mutually exclusive
 * totals). Categories are assigned by a fixed hierarchy: where the file lives
 * (Trash, an app bundle, a dependency folder, a cache…) first, then its file type,
 * then its location (Downloads, a project), and finally "other".
 */

export const STORAGE_CATEGORIES = [
  // where it lives (structural)
  'trash',
  'applications',
  'dependencies',
  'package-caches',
  'build-outputs',
  'git',
  'ai-models',
  'containers',
  'virtual-machines',
  'device-backups',
  'developer-tools',
  'system-data',
  'logs',
  'temporary',
  'app-support',
  // file type
  'videos',
  'audio',
  'images',
  'screenshots',
  'archives',
  'disk-images',
  'installers',
  'documents',
  // production work inside a project (media files in a developer project)
  'production-media',
  // location fallbacks
  'downloads',
  'developer-projects',
  'other',
] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

/** Views the dashboard offers over the categories (a category belongs to one group). */
export const STORAGE_GROUPS = [
  'developer',
  'personal',
  'applications',
  'media',
  'system',
  'other',
] as const;
export type StorageGroup = (typeof STORAGE_GROUPS)[number];

export const CATEGORY_GROUP: Readonly<Record<StorageCategory, StorageGroup>> = Object.freeze({
  trash: 'other',
  applications: 'applications',
  dependencies: 'developer',
  'package-caches': 'developer',
  'build-outputs': 'developer',
  git: 'developer',
  'ai-models': 'developer',
  containers: 'developer',
  'virtual-machines': 'developer',
  'device-backups': 'personal',
  'developer-tools': 'developer',
  'system-data': 'system',
  logs: 'system',
  temporary: 'system',
  'app-support': 'applications',
  videos: 'media',
  audio: 'media',
  images: 'media',
  screenshots: 'media',
  archives: 'personal',
  'disk-images': 'personal',
  installers: 'personal',
  documents: 'personal',
  'production-media': 'media',
  downloads: 'personal',
  'developer-projects': 'developer',
  other: 'other',
});

/**
 * Cleanup posture of a category. Inventory items are report-only: they are never
 * selectable from the inventory itself. Cleanup still goes through the existing
 * candidates, the safety policy and the review. This is shown as guidance only.
 */
export type CleanupPosture =
  | 'reproducible-cache'
  | 'potential-candidate'
  | 'manual-review'
  | 'protected'
  | 'unknown'
  | 'report-only';

export const CATEGORY_POSTURE: Readonly<Record<StorageCategory, CleanupPosture>> = Object.freeze({
  trash: 'manual-review',
  applications: 'manual-review',
  dependencies: 'reproducible-cache',
  'package-caches': 'reproducible-cache',
  'build-outputs': 'reproducible-cache',
  git: 'protected',
  'ai-models': 'manual-review',
  containers: 'report-only',
  'virtual-machines': 'report-only',
  'device-backups': 'protected',
  'developer-tools': 'manual-review',
  'system-data': 'protected',
  logs: 'potential-candidate',
  temporary: 'potential-candidate',
  'app-support': 'report-only',
  videos: 'manual-review',
  audio: 'manual-review',
  images: 'manual-review',
  screenshots: 'manual-review',
  archives: 'manual-review',
  'disk-images': 'manual-review',
  installers: 'potential-candidate',
  documents: 'protected',
  'production-media': 'protected',
  downloads: 'manual-review',
  'developer-projects': 'protected',
  other: 'unknown',
});

/** Role of a media file found inside a developer project (production workspaces). */
export type ProductionRole = 'source' | 'output' | 'intermediate' | 'unknown';

/** Why a folder was not analysed. */
export type CoverageReason =
  | 'permission-denied'
  | 'excluded'
  | 'app-data-protected'
  | 'other-filesystem'
  | 'system-protected'
  | 'needs-extended-access'
  | 'missing'
  | 'cancelled';

/**
 * Scan modes (user facing):
 * - developer: Quick developer scan (known caches, tools and project artifacts only);
 * - full: Deep user storage scan (developer + every accessible file in your home folder);
 * - disk: Full disk analysis (deep scan + accessible storage outside your home folder);
 * - media: personal files in the media locations only (kept for compatibility).
 */
export const SCAN_MODE_SCOPE = {
  developer: 'targeted',
  media: 'targeted',
  full: 'home',
  disk: 'volume',
} as const;

/**
 * Is the discovered total comparable with the volume's used storage? Only when the
 * inventory measured allocated sizes over the whole volume. A home-folder scan is
 * compared with "used" only as an approximate discovery ratio.
 */
export function coverageBasis(mode: keyof typeof SCAN_MODE_SCOPE | null): 'approximate' | 'none' {
  return mode === 'full' || mode === 'disk' ? 'approximate' : 'none';
}
