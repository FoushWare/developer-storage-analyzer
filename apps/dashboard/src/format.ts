import type { Candidate, Category, RiskLevel } from '@dsa/contracts';
import { currentLocale, intlLocale, ltr, t, type MessageKey } from './i18n/core.ts';

const CATEGORIES: Category[] = [
  'node',
  'package-cache',
  'build-artifacts',
  'docker',
  'xcode',
  'homebrew',
  'ide',
  'android',
  'python',
  'jvm',
  'rust',
  'go',
  'ruby',
  'mobile',
  'languages',
  'test-tools',
  'browser-caches',
  'devops',
  'design',
  'ai',
  'runtimes',
  'app-leftovers',
  'large-files',
  'backups',
  'other',
];
/** Category names in the active language (read at access time, so they follow a switch). */
export const CATEGORY_LABELS = Object.defineProperties(
  {} as Record<Category, string>,
  Object.fromEntries(
    CATEGORIES.map((c) => [c, { enumerable: true, get: () => t(`category.${c}` as MessageKey) }]),
  ),
);
export const ALL_CATEGORIES = CATEGORIES;
export const PERSONAL_CATEGORIES: Category[] = ['large-files', 'backups'];
/** Developer storage categories (personal files are reviewed on their own page). */
export const DEVELOPER_CATEGORIES = ALL_CATEGORIES.filter((c) => !PERSONAL_CATEGORIES.includes(c));
export const RISKS: RiskLevel[] = ['low', 'medium', 'high', 'protected'];

export function bytes(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return t('common.unknown');
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (Math.abs(v) >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  // Western digits and English units in every language, like the CLI and Finder.
  return ltr(`${i === 0 ? v.toFixed(0) : v.toFixed(digits)} ${units[i]}`);
}

export function sizeLabel(c: Candidate): string {
  const b = bytes(c.sizes.allocatedBytes);
  if (c.sizes.accuracy === 'unknown') return t('common.unknown');
  return c.sizes.accuracy === 'partial'
    ? ltr(`≥ ${b}`)
    : c.sizes.accuracy === 'estimated'
      ? ltr(`~ ${b}`)
      : b;
}

export function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(intlLocale(currentLocale()), { dateStyle: 'medium', timeStyle: 'short' });
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return t('time.justNow');
  if (s < 3600) return t('time.minAgo', { count: Math.round(s / 60) });
  if (s < 86400) return t('time.hoursAgo', { count: Math.round(s / 3600) });
  return t('time.daysAgo', { count: Math.round(s / 86400) });
}

export function duration(ms: number): string {
  if (ms < 1000) return t('time.ms', { n: ms });
  const s = ms / 1000;
  return s < 60
    ? t('time.seconds', { n: s.toFixed(1) })
    : t('time.minSeconds', { m: Math.floor(s / 60), s: Math.round(s % 60) });
}

export const tildify = (p: string | null, home: string) =>
  p && home && (p === home || p.startsWith(home + '/')) ? '~' + p.slice(home.length) : (p ?? '');

/**
 * Storage families for colour: eight fixed slots (seven hues + neutral "other"),
 * assigned by meaning and never by rank, so a category keeps its colour whatever
 * the filter. The hue order is the validated categorical order (CVD-checked in both
 * themes); labels and the table view carry identity, never colour alone.
 */
export const FAMILIES = [
  {
    id: 'js',
    get label() {
      return t('family.js');
    },
    color: 'var(--cat-1)',
    categories: ['node'],
  },
  {
    id: 'caches',
    get label() {
      return t('family.caches');
    },
    color: 'var(--cat-2)',
    categories: ['package-cache', 'homebrew'],
  },
  {
    id: 'build',
    get label() {
      return t('family.build');
    },
    color: 'var(--cat-3)',
    categories: ['build-artifacts'],
  },
  {
    id: 'mobile',
    get label() {
      return t('family.mobile');
    },
    color: 'var(--cat-4)',
    categories: ['xcode', 'android', 'mobile'],
  },
  {
    id: 'ai',
    get label() {
      return t('family.ai');
    },
    color: 'var(--cat-5)',
    categories: ['ai', 'docker', 'devops'],
  },
  {
    id: 'lang',
    get label() {
      return t('family.lang');
    },
    color: 'var(--cat-6)',
    categories: ['python', 'jvm', 'rust', 'go', 'ruby', 'languages', 'runtimes'],
  },
  {
    id: 'tools',
    get label() {
      return t('family.tools');
    },
    color: 'var(--cat-7)',
    categories: ['ide', 'test-tools', 'browser-caches', 'design'],
  },
  {
    id: 'other',
    get label() {
      return t('family.other');
    },
    color: 'var(--cat-other)',
    categories: ['app-leftovers', 'large-files', 'backups', 'other'],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  color: string;
  categories: readonly Category[];
}>;

export type FamilyId = (typeof FAMILIES)[number]['id'];

export function familyOf(c: Category): (typeof FAMILIES)[number] {
  return FAMILIES.find((f) => (f.categories as readonly Category[]).includes(c)) ?? FAMILIES[7];
}
