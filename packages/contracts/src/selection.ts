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
  const paths = items.filter((i) => i.path).map((i) => i.path!);
  return items.filter((i) => !i.path || !paths.some((p) => isStrictlyInside(i.path!, p)));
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
