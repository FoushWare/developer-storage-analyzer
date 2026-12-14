import type { Category, ScanResult } from '@dsa/contracts';
import { FAMILIES, type FamilyId } from './format.ts';

/**
 * What a scan covered (#110, #111): for each storage group, whether it was scanned and
 * found something, scanned and found nothing, or not scanned at all (and why), and
 * whether media and personal files were part of the scan.
 */
export type CoverageState = 'found' | 'empty' | 'not-scanned';
/** Why a group was not scanned: turned off in Settings, not available here, or not part of this scan. */
export type NotScannedReason = 'off' | 'unavailable' | 'not-in-scan';

export interface FamilyCoverage {
  id: FamilyId;
  state: CoverageState;
  count: number;
  bytes: number;
  reason: NotScannedReason | null;
}

export interface ScanCoverage {
  families: FamilyCoverage[];
  /** The media scanner ran in this scan (media or full scan). */
  mediaScanned: boolean;
  mediaCount: number;
  mediaBytes: number;
  projects: number;
  /** Projects per main technology, most first. */
  projectTech: Array<{ tech: string; count: number }>;
}

const PERSONAL: readonly Category[] = ['large-files', 'backups'];
const RAN = new Set(['ok', 'cancelled']);

/** The technology a project is listed under (the most specific marker it has). */
const TECH_PRIORITY = [
  'next.js',
  'nuxt',
  'angular',
  'svelte',
  'vite',
  'dart',
  'swift',
  'xcode',
  'gradle',
  'maven',
  'python',
  'rust',
  'go',
  'ruby',
  'php',
  'dotnet',
  'elixir',
  'scala',
  'haskell',
  'zig',
  'cmake',
  'terraform',
  'vagrant',
  'typescript',
  'javascript',
];
export function mainTech(technologies: readonly string[]): string {
  return TECH_PRIORITY.find((t) => technologies.includes(t)) ?? technologies[0] ?? 'other';
}

export function scanCoverage(scan: ScanResult): ScanCoverage {
  const families: FamilyCoverage[] = [];
  for (const f of FAMILIES) {
    const cats = (f.categories as readonly Category[]).filter((c) => !PERSONAL.includes(c));
    const items = scan.candidates.filter((c) => cats.includes(c.category) && !c.personalData);
    const count = items.length;
    const bytes = items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
    const scanners = scan.scanners.filter((s) => cats.includes(s.category));
    const ran = scanners.some((s) => RAN.has(s.status));
    let state: CoverageState;
    let reason: NotScannedReason | null = null;
    if (count > 0) state = 'found';
    else if (ran) state = 'empty';
    else {
      state = 'not-scanned';
      reason = !scanners.length
        ? 'not-in-scan'
        : scanners.every((s) => s.status === 'disabled')
          ? 'off'
          : 'unavailable';
    }
    // The catch-all group only appears when it holds something.
    if (f.id === 'other' && state !== 'found') continue;
    families.push({ id: f.id, state, count, bytes, reason });
  }
  const media = scan.candidates.filter((c) => c.personalData);
  const mediaScanned =
    scan.mode === 'media' ||
    scan.mode === 'full' ||
    scan.scanners.some((s) => s.id === 'large-files' && RAN.has(s.status));
  const tally = new Map<string, number>();
  for (const p of scan.projects) {
    const tech = mainTech(p.technologies);
    tally.set(tech, (tally.get(tech) ?? 0) + 1);
  }
  return {
    families,
    mediaScanned,
    mediaCount: media.length,
    mediaBytes: media.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0),
    projects: scan.projects.length,
    projectTech: [...tally]
      .map(([tech, count]) => ({ tech, count }))
      .sort((a, b) => b.count - a.count || a.tech.localeCompare(b.tech)),
  };
}

/** Display names for project technologies (the same in every language). */
const TECH_LABELS: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  'next.js': 'Next.js',
  nuxt: 'Nuxt',
  angular: 'Angular',
  svelte: 'Svelte',
  vite: 'Vite',
  dart: 'Flutter/Dart',
  swift: 'Swift',
  xcode: 'Xcode',
  gradle: 'Gradle',
  maven: 'Maven',
  python: 'Python',
  rust: 'Rust',
  go: 'Go',
  ruby: 'Ruby',
  php: 'PHP',
  dotnet: '.NET',
  elixir: 'Elixir',
  scala: 'Scala',
  haskell: 'Haskell',
  zig: 'Zig',
  cmake: 'CMake',
  terraform: 'Terraform',
  vagrant: 'Vagrant',
};
export const techLabel = (t: string) => TECH_LABELS[t] ?? t;
