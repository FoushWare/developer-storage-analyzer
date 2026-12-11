import type { Candidate } from '@dsa/contracts';
import { selectionEstimate } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { bytes } from '../format';
import { useT } from '../i18n';

/** Small label telling recommended selections apart from the user's own picks. */
export function OriginBadge({ id }: { id: string }) {
  const { originOf, recommended, excluded } = useStore();
  const o = originOf(id);
  const t = useT();
  if (o === 'recommended')
    return (
      <span className="chip chip-rec" title={t('origin.recommendedTitle')}>
        ★ {t('origin.recommended')}
      </span>
    );
  if (o === 'user')
    return (
      <span className="chip chip-user" title={t('origin.userTitle')}>
        ✓ {t('origin.user')}
      </span>
    );
  if (recommended.has(id) && excluded.has(id))
    return (
      <span className="chip" title={t('origin.excludedTitle')}>
        {t('origin.excluded')}
      </span>
    );
  if (recommended.has(id))
    return (
      <span className="chip" title={t('origin.notSelectedTitle')}>
        ☆ {t('origin.recommended')}
      </span>
    );
  return null;
}

/** Select recommended / Select none, with the de-duplicated estimate of the selection. */
export function SelectionControls({ candidates }: { candidates: readonly Candidate[] }) {
  const { selection, recommended, selectRecommended, selectNone, settings } = useStore();
  const selected = candidates.filter((c) => selection.has(c.id));
  const est = selectionEstimate(selected);
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="selection-controls">
      <button
        className="btn"
        onClick={selectRecommended}
        disabled={recommended.size === 0}
        title={t('selection.selectRecommendedTitle')}
      >
        {t('selection.selectRecommended', { n: recommended.size })}
      </button>
      <button className="btn" onClick={selectNone} disabled={selection.size === 0}>
        {t('selection.selectNone')}
      </button>
      <span className="muted" data-testid="selection-summary">
        {t('selection.summary', { count: selection.size, size: bytes(est.bytes) })}
        {est.covered ? ` ${t('selection.covered', { count: est.covered })}` : ''}
        {est.unknown ? ` · ${t('selection.unknown', { count: est.unknown })}` : ''}
        {settings && !settings.recommendSelection ? ` · ${t('selection.recommendationsOff')}` : ''}
      </span>
    </div>
  );
}
