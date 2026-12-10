import type { Candidate } from '@dsa/contracts';
import { selectionEstimate } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { bytes } from '../format';

/** Small label telling recommended selections apart from the user's own picks. */
export function OriginBadge({ id }: { id: string }) {
  const { originOf, recommended, excluded } = useStore();
  const o = originOf(id);
  if (o === 'recommended')
    return (
      <span className="chip chip-rec" title="Selected by the recommendation (low risk)">
        ★ Recommended
      </span>
    );
  if (o === 'user')
    return (
      <span className="chip chip-user" title="You selected this yourself">
        ✓ Added by you
      </span>
    );
  if (recommended.has(id) && excluded.has(id))
    return (
      <span className="chip" title="Recommended, but you deselected it; it stays deselected">
        Excluded by you
      </span>
    );
  if (recommended.has(id))
    return (
      <span className="chip" title="Recommended, not selected">
        ☆ Recommended
      </span>
    );
  return null;
}

/** Select recommended / Select none, with the de-duplicated estimate of the selection. */
export function SelectionControls({ candidates }: { candidates: readonly Candidate[] }) {
  const { selection, recommended, selectRecommended, selectNone, settings } = useStore();
  const selected = candidates.filter((c) => selection.has(c.id));
  const est = selectionEstimate(selected);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="selection-controls">
      <button
        className="btn"
        onClick={selectRecommended}
        disabled={recommended.size === 0}
        title="Select every recommended (verified low-risk) item"
      >
        Select recommended ({recommended.size})
      </button>
      <button className="btn" onClick={selectNone} disabled={selection.size === 0}>
        Select none
      </button>
      <span className="muted" data-testid="selection-summary">
        {selection.size} selected for review · est. {bytes(est.bytes)}
        {est.covered ? ` (${est.covered} inside another selected item, counted once)` : ''}
        {est.unknown ? ` · ${est.unknown} of unknown size` : ''}
        {settings && !settings.recommendSelection ? ' · recommendations off' : ''}
      </span>
    </div>
  );
}
