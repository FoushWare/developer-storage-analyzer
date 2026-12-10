import {
  NEVER_AUTO_SELECT_CATEGORIES,
  isStrictlyInside,
  type Candidate,
  type Category,
} from '@dsa/contracts';

/**
 * Categories that are never recommended, on top of NEVER_AUTO_SELECT_CATEGORIES
 * (personal files, device backups, app data, AI models, runtimes): Docker data can hold
 * volumes and images that are not reproducible from a lockfile, and "other" has no
 * scanner-specific regeneration story.
 */
export const NEVER_RECOMMENDED_CATEGORIES: readonly Category[] = [
  ...NEVER_AUTO_SELECT_CATEGORIES,
  'docker',
  'other',
];

/** Path segments of application data folders (macOS, Linux, Windows). */
export const APP_DATA_SEGMENTS: readonly string[] = [
  '/Library/Application Support/',
  '/.config/',
  '/AppData/Roaming/',
];

export interface Recommendation {
  recommended: boolean;
  reason: string;
}

/**
 * Why a single candidate can or cannot be recommended, ignoring other candidates.
 * Every rule fails closed: anything uncertain is left for the user to choose.
 */
export function recommendationFor(c: Candidate): Recommendation {
  const no = (reason: string): Recommendation => ({ recommended: false, reason });
  if (!c.eligible) return no('Not eligible for cleanup');
  if (c.risk !== 'low') return no(`Risk is ${c.risk}; only low-risk items are recommended`);
  if (c.personalData) return no('Personal file: always your choice');
  if (NEVER_RECOMMENDED_CATEGORIES.includes(c.category))
    return no('This kind of data may be unique to you, so it is never recommended');
  if (c.cleanup.method === 'none') return no('Report only');
  // Application Support / ~/.config hold app data next to caches; even a cache there is
  // left for the user to choose, never recommended.
  if (c.path && APP_DATA_SEGMENTS.some((s) => c.path!.replace(/\\/g, '/').includes(s)))
    return no('Inside an application data folder; choose it yourself if you want');
  // Only items that can go to the Trash (and come back) are recommended. A tool's own
  // clean command (e.g. `brew cleanup`, `npm cache clean`) cannot be undone and may act
  // beyond the listed folder, so it stays the user's explicit choice.
  if (c.cleanup.method !== 'trash')
    return no(
      c.cleanup.method === 'native'
        ? `Cleaned by \`${c.cleanup.native?.preview ?? 'a tool command'}\`, which cannot be undone from the Trash`
        : 'Can only be deleted permanently',
    );
  if (!c.regeneration.trim()) return no('No known way to regenerate it');
  if (c.confidence && c.confidence.label !== 'high')
    return no(`Detection confidence is ${c.confidence.label}`);
  const s = c.sizes;
  if (s.accuracy !== 'exact' && s.accuracy !== 'estimated')
    return no(`Size is ${s.accuracy}; the saving is uncertain`);
  if (s.unreadableEntries > 0) return no('Some files could not be read');
  if (s.sharedBytes > 0)
    return no('Shares files with other folders (hard links), so the saving is uncertain');
  if (s.reclaimableBytes == null || s.reclaimableBytes <= 0)
    return no('Nothing measurable to reclaim');
  return {
    recommended: true,
    reason: `Low risk and reproducible: ${c.regeneration.trim().replace(/\.$/, '')}`,
  };
}

/**
 * Recommendation verdicts for a whole scan. An item inside another recommended item
 * is not recommended separately: the outer one already covers it, and counting both
 * would double the estimate.
 */
export function recommendCandidates(candidates: readonly Candidate[]): Map<string, Recommendation> {
  const out = new Map<string, Recommendation>();
  for (const c of candidates) out.set(c.id, recommendationFor(c));
  const recPaths = candidates
    .filter((c) => c.path && out.get(c.id)!.recommended)
    .map((c) => ({ path: c.path!, name: c.displayName }));
  for (const c of candidates) {
    if (!c.path || !out.get(c.id)!.recommended) continue;
    const outer = recPaths.find((p) => isStrictlyInside(c.path!, p.path));
    if (outer) out.set(c.id, { recommended: false, reason: `Covered by "${outer.name}"` });
  }
  return out;
}
