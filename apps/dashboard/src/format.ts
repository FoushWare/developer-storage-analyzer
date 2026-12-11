import type { Candidate, Category, RiskLevel } from '@dsa/contracts';

export const CATEGORY_LABELS: Record<Category, string> = {
  node: 'Node.js dependencies',
  'package-cache': 'Package manager caches',
  'build-artifacts': 'Build artifacts',
  docker: 'Docker',
  xcode: 'Xcode & simulators',
  homebrew: 'Homebrew',
  ide: 'IDE & editor caches',
  android: 'Android tooling',
  python: 'Python',
  jvm: 'Gradle & Maven',
  rust: 'Rust & Cargo',
  go: 'Go',
  ruby: 'Ruby',
  mobile: 'Mobile tooling',
  languages: 'More languages',
  'test-tools': 'Browser & test tools',
  devops: 'DevOps & VMs',
  design: 'Design & creative tools',
  ai: 'AI tools & models',
  runtimes: 'SDKs & runtimes',
  'app-leftovers': 'App leftovers',
  'large-files': 'Large files & archives',
  backups: 'Device backups',
  other: 'Other',
};
export const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
export const PERSONAL_CATEGORIES: Category[] = ['large-files', 'backups'];
/** Developer storage categories (personal files are reviewed on their own page). */
export const DEVELOPER_CATEGORIES = ALL_CATEGORIES.filter((c) => !PERSONAL_CATEGORIES.includes(c));
export const RISKS: RiskLevel[] = ['low', 'medium', 'high', 'protected'];

export function bytes(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (Math.abs(v) >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 ? v.toFixed(0) : v.toFixed(digits)} ${units[i]}`;
}

export function sizeLabel(c: Candidate): string {
  const b = bytes(c.sizes.allocatedBytes);
  if (c.sizes.accuracy === 'unknown') return 'unknown';
  return c.sizes.accuracy === 'partial'
    ? `≥ ${b}`
    : c.sizes.accuracy === 'estimated'
      ? `~ ${b}`
      : b;
}

export function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function duration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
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
  { id: 'js', label: 'JavaScript', color: 'var(--cat-1)', categories: ['node'] },
  {
    id: 'caches',
    label: 'Package caches',
    color: 'var(--cat-2)',
    categories: ['package-cache', 'homebrew'],
  },
  { id: 'build', label: 'Build output', color: 'var(--cat-3)', categories: ['build-artifacts'] },
  {
    id: 'mobile',
    label: 'Apple & Android',
    color: 'var(--cat-4)',
    categories: ['xcode', 'android', 'mobile'],
  },
  {
    id: 'ai',
    label: 'AI & containers',
    color: 'var(--cat-5)',
    categories: ['ai', 'docker', 'devops'],
  },
  {
    id: 'lang',
    label: 'Language toolchains',
    color: 'var(--cat-6)',
    categories: ['python', 'jvm', 'rust', 'go', 'ruby', 'languages', 'runtimes'],
  },
  {
    id: 'tools',
    label: 'Editors & tools',
    color: 'var(--cat-7)',
    categories: ['ide', 'test-tools', 'design'],
  },
  {
    id: 'other',
    label: 'Other',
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
