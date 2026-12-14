import type { MediaKind } from '@dsa/contracts/media';

const FILTER_KEY = 'dsa-media-filters';

/**
 * Opens Media & files showing one kind of file (or all), as the kind rail would. Search,
 * extension and folder filters are cleared so the kind is shown in full; sort and view stay.
 */
export function openMedia(go: (p: string) => void, kind: MediaKind | 'all' = 'all') {
  try {
    const old = JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') as Record<string, unknown>;
    sessionStorage.setItem(
      FILTER_KEY,
      JSON.stringify({ ...old, kind, q: '', ext: '', dir: '', min: 0, modified: 'any' }),
    );
  } catch {
    /* storage unavailable: the page opens with its defaults */
  }
  go('media');
}
