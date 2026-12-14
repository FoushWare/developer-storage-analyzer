/**
 * In-app navigation guard. A page with unsaved changes (Settings) registers a function
 * that is asked before the dashboard switches page; returning false keeps the page and
 * restores the address. Only one guard is active at a time.
 */
type Guard = (nextPage: string) => boolean;
let guard: Guard | null = null;

export function setNavGuard(g: Guard | null) {
  guard = g;
}

export function allowNavigation(nextPage: string): boolean {
  return guard ? guard(nextPage) : true;
}
