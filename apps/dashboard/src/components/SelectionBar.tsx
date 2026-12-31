import { CleanupExplorer } from './CleanupExplorer';
import { useEffect, useMemo, useState } from 'react';
import { reclaimableTotal } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS } from '../format';
import { Modal, RiskBadge } from './ui';
import { OriginBadge } from './Recommended';
import { useT } from '../i18n';
import { mediaKindLabel } from './mediaLabels';
import { Icon } from './Icon';

/**
 * Persistent cleanup selection bar (#102). Stays at the bottom of every page while
 * something is selected: count, de-duplicated estimate, categories, and the actions
 * Clear, Review selection (inspect and remove single items) and Clean up (opens the
 * confirmation dialog). The selection itself lives in the store, so it is the same on
 * every page, through filters, sorting and details.
 */
export function SelectionBar({ go }: { go: (page: string) => void }) {
  const {
    scan,
    selection,
    toggle,
    selectNone,

    live,
    staleDropped,
    dismissStale,
  } = useStore();
  const [explore, open] = useState(false);
  const [returning, back] = useState(false);
  const openReview = () => {
    back(false);
    open(true);
  };
  const [jump, requestProjects] = useState(0);
  useEffect(() => {
    function show() {
      requestProjects((x) => x + 1);
      open(true);
      back(false);
    }
    window.addEventListener('dsa-review-projects', show);
    return () => window.removeEventListener('dsa-review-projects', show);
  }, []);
  const [listOpen, setListOpen] = useState(false);
  const t = useT();
  const dp = useDisplayPath();
  const selected = useMemo(
    () => scan?.candidates.filter((c) => selection.has(c.id)) ?? [],
    [scan, selection],
  );
  if (!scan) return null;
  const est = reclaimableTotal(selected);
  const cats = [...new Set(selected.map((c) => c.category))];
  const personal = selected.filter((c) => c.personalData).length;

  return (
    <>
      <div
        role="region"
        aria-label={t('bar.label')}
        data-testid="selection-bar"
        className="selection-bar px-4 py-2.5 md:px-6"
      >
        {staleDropped > 0 && (
          <p className="mb-2 flex items-center gap-2 text-xs" role="status">
            <span aria-hidden="true" style={{ color: 'var(--warning)' }}>
              !
            </span>
            {t('bar.stale', { count: staleDropped })}
            <button className="linklike" onClick={dismissStale}>
              {t('bar.dismiss')}
            </button>
          </p>
        )}
        {selected.length === 0 && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>{t('metric.selectedNone')}</span>
            <button
              className="btn btn-primary"
              data-testid="open-cleanup-explorer"
              onClick={openReview}
              disabled={!!live}
            >
              {returning ? t('v2.return') : t('bar.cleanup')} <Icon name="arrowRight" size={16} />
            </button>
          </div>
        )}
        {selected.length > 0 && (
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-2">
            <span
              className="hidden h-9 w-9 shrink-0 place-items-center rounded-full sm:grid"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              aria-hidden="true"
            >
              <Icon name="cleanup" size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold" data-testid="bar-summary">
                {t('bar.summary', {
                  count: selected.length,
                  size: est.unknown && !est.bytes ? t('common.unknown') : bytes(est.bytes),
                })}
              </div>
              <div className="muted flex flex-wrap gap-1 text-xs">
                {cats.slice(0, 4).map((c) => (
                  <span key={c} className="chip">
                    {CATEGORY_LABELS[c]}
                  </span>
                ))}
                {cats.length > 4 && <span className="chip">+{cats.length - 4}</span>}
                {personal > 0 && (
                  <span className="chip" title={t('personal.trashOnly')}>
                    {t('bar.personal', { count: personal })}
                  </span>
                )}
                {est.unknown > 0 && <span>{t('selection.unknown', { count: est.unknown })}</span>}
              </div>
            </div>
            <div className="ms-auto flex flex-wrap gap-2">
              <button className="btn btn-ghost" onClick={selectNone}>
                {t('bar.clear')}
              </button>
              <button className="btn" onClick={() => setListOpen(true)}>
                {t('bar.review')}
              </button>
              <button
                className="btn btn-primary"
                onClick={openReview}
                data-testid="open-cleanup-explorer"
                disabled={Boolean(live)}
                title={live ? t('review.scanRunning') : undefined}
              >
                {returning ? t('v2.return') : t('bar.cleanup')}
                <Icon name="arrowRight" size={14} className="rtl:-scale-x-100" />
              </button>
            </div>
          </div>
        )}
      </div>

      <CleanupExplorer
        jump={jump}
        key={scan.scanId}
        scan={scan}
        open={explore}
        close={() => open(false)}
        go={(p) => {
          back(true);
          go(p);
        }}
      />
      <Modal
        open={listOpen}
        onClose={() => setListOpen(false)}
        title={t('bar.listTitle', { count: selected.length })}
        wide
        testId="selection-list"
        footer={
          <>
            <button className="btn" onClick={() => setListOpen(false)}>
              {t('bar.done')}
            </button>
            <button
              className="btn btn-primary"
              disabled={selected.length === 0 || Boolean(live)}
              onClick={() => {
                setListOpen(false);
                openReview();
              }}
            >
              {returning ? t('v2.return') : t('bar.cleanup')}
            </button>
          </>
        }
      >
        {selected.length === 0 ? (
          <p className="muted">{t('bar.empty')}</p>
        ) : (
          <ul className="flex flex-col">
            {selected.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b py-2"
                style={{ borderColor: 'var(--hair)' }}
              >
                <span className="min-w-0">
                  <span className="font-medium">{c.displayName}</span> <OriginBadge id={c.id} />
                  <span className="muted block truncate text-xs" dir="ltr">
                    {c.path ? dp(c.path) : c.resourceId}
                  </span>
                  <span className="muted text-xs">
                    {c.media ? mediaKindLabel(c.media.kind) : CATEGORY_LABELS[c.category]}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <RiskBadge risk={c.risk} />
                  <span className="tabular text-sm">{bytes(c.sizes.reclaimableBytes)}</span>
                  <button
                    className="btn btn-sm"
                    onClick={() => toggle(c.id, false)}
                    aria-label={t('cleanup.deselectAria', { name: c.displayName })}
                  >
                    {t('common.remove')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
