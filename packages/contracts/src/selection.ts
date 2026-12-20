/**
 * Dependency-free selection helpers shared by the dashboard, the server and tests.
 * Kept out of `index.ts` so the dashboard bundle does not pull in zod.
 */

interface PathItem {
  id: string;
  path: string | null;
}

function norm(p: string): string {
  const s = p.replace(/\\/g, '/');
  return s.length > 1 && s.endsWith('/') ? s.slice(0, -1) : s;
}

/** True when `child` is strictly inside `parent` (lexical, either separator). */
export function isStrictlyInside(child: string, parent: string): boolean {
  const c = norm(child);
  const p = norm(parent);
  if (c === p) return false;
  return c.startsWith(p.endsWith('/') ? p : `${p}/`);
}

/**
 * The items whose path is not inside another item of the same set. Cleaning the
 * outer folder already removes the inner one, so its bytes must not be counted twice
 * (the cleanup planner rejects the inner item for the same reason).
 */
export function outermostOnly<T extends PathItem>(items: readonly T[]): T[] {
  // O(items × depth): look each item's ancestors up in a set instead of comparing every
  // pair, so large media selections (thousands of files) stay cheap to re-estimate.
  const paths = new Set(items.filter((i) => i.path).map((i) => norm(i.path!)));
  return items.filter((i) => {
    if (!i.path) return true;
    let p = norm(i.path);
    for (;;) {
      const cut = p.lastIndexOf('/');
      if (cut <= 0) return !(cut === 0 && p.length > 1 && paths.has('/'));
      p = p.slice(0, cut);
      if (paths.has(p)) return false;
    }
  });
}

interface SizedItem extends PathItem {
  sizes: { reclaimableBytes: number | null; allocatedBytes: number | null };
}

/**
 * Estimated reclaimable bytes of a selection, counting nested items once.
 * `unknown` counts items whose size could not be measured (never added as 0).
 */
export function selectionEstimate<T extends SizedItem>(
  items: readonly T[],
): { bytes: number; counted: number; covered: number; unknown: number } {
  const outer = outermostOnly(items);
  let bytes = 0;
  let unknown = 0;
  for (const i of outer) {
    const b = i.sizes.reclaimableBytes ?? i.sizes.allocatedBytes;
    if (b == null) unknown++;
    else bytes += b;
  }
  return { bytes, counted: outer.length, covered: items.length - outer.length, unknown };
}

interface OpportunityItem extends SizedItem {
  eligible: boolean;
  personalData: boolean;
  category: string;
}

/** Categories that hold personal files (Trash-only, never counted as savings). */
const PERSONAL = new Set(['large-files', 'backups']);

/**
 * Cleanup opportunities: the eligible items that are not personal files and could free
 * something (an item whose files are all shared, measured at 0 B reclaimable, saves
 * nothing and stays in the inventory and the candidate list only). Unknown sizes stay in,
 * counted as unknown. Potential savings and recommended cleanup are both measured over
 * this one set, so the recommended part can never exceed the whole.
 */
export function isCleanupOpportunity(c: OpportunityItem): boolean {
  return (
    c.eligible && !c.personalData && !PERSONAL.has(c.category) && c.sizes.reclaimableBytes !== 0
  );
}

/**
 * Measured reclaimable bytes of a set of items, nested items counted once. Unknown
 * reclaimable sizes are counted in `unknown`, never estimated or added as 0 silently.
 */
export function reclaimableTotal<T extends SizedItem>(
  items: readonly T[],
): { bytes: number; counted: number; unknown: number } {
  const outer = outermostOnly(items);
  let bytes = 0;
  let unknown = 0;
  for (const i of outer) {
    if (i.sizes.reclaimableBytes == null) unknown++;
    else bytes += i.sizes.reclaimableBytes;
  }
  return { bytes, counted: outer.length, unknown };
}

/**
 * Potential savings and the recommended part of it, from one rule: the reclaimable
 * bytes of cleanup opportunities (outermost only), and of those that are recommended.
 */
export function savingsSummary<T extends OpportunityItem>(
  candidates: readonly T[],
  isRecommended: (c: T) => boolean,
): {
  opportunities: T[];
  potential: { bytes: number; counted: number; unknown: number };
  recommended: { bytes: number; counted: number; unknown: number; items: T[] };
} {
  const opportunities = candidates.filter(isCleanupOpportunity);
  const rec = opportunities.filter(isRecommended);
  return {
    opportunities,
    potential: reclaimableTotal(opportunities),
    recommended: { ...reclaimableTotal(rec), items: rec },
  };
}
