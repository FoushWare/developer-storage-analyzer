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
