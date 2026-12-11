import { useEffect, useState } from 'react';
import type { Category } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, duration } from '../format';
import { ProgressBar } from './ui';
import { t, useT, type MessageKey } from '../i18n';

const PHASE_KEYS: Record<string, MessageKey> = {
  preparing: 'phase.preparing',
  'known-locations': 'phase.knownLocations',
  projects: 'phase.projects',
  'native-tools': 'phase.nativeTools',
  sizing: 'phase.sizing',
  classifying: 'phase.classifying',
  done: 'phase.done',
};
/** Scan phase names in the active language (read at access time). */
export const PHASES: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_, k: string) => (PHASE_KEYS[k] ? t(PHASE_KEYS[k]) : undefined),
});

/**
 * Live scan progress: phase, scanner, elapsed time, running totals and the items found
 * so far. There is no percentage because the amount of work is unknown in advance.
 */
export function LiveScanPanel({ compact = false }: { compact?: boolean }) {
  const { live, cancelScan } = useStore();
  const dp = useDisplayPath();
  const [now, setNow] = useState(Date.now());
  const [cancelling, setCancelling] = useState(false);
  useT(); // re-render on language change
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => {
    if (!live) setCancelling(false);
  }, [live]);
  if (!live) return null;
  const elapsed = Math.max(live.elapsedMs, now - live.startedAt);
  const cats = Object.entries(live.byCategory)
    .map(([k, v]) => ({ cat: k as Category, ...v! }))
    .sort((a, b) => b.bytes - a.bytes);
  const max = Math.max(1, ...cats.map((c) => c.bytes));
  return (
    <div className="flex flex-col gap-3" aria-live="polite" data-testid="live-scan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProgressBar indeterminate />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-5">
        <div>
          <dt className="muted text-xs uppercase">{t('live.phase')}</dt>
          <dd>{(live.phase && PHASES[live.phase]) || t('phase.starting')}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">{t('live.currentScanner')}</dt>
          <dd>{live.currentScanner ?? '—'}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">{t('live.elapsed')}</dt>
          <dd className="tabular">{duration(elapsed)}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">{t('live.foldersItems')}</dt>
          <dd className="tabular">
            {live.directoriesVisited.toLocaleString()} · {live.candidatesFound}
          </dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">{t('live.foundSoFar')}</dt>
          <dd className="tabular font-semibold">{bytes(live.bytesFound)}</dd>
        </div>
      </dl>
      <p className="muted text-xs">{t('live.readOnlyNote')}</p>
      {live.currentPath && !compact && (
        <p className="muted truncate text-xs" title={dp(live.currentPath)}>
          {dp(live.currentPath)}
        </p>
      )}
      {cats.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label={t('live.byCategory')}>
          {cats.slice(0, compact ? 5 : 10).map((c) => (
            <li key={c.cat} className="grid grid-cols-[150px_1fr_90px] items-center gap-2 text-sm">
              <span className="truncate">{CATEGORY_LABELS[c.cat] ?? c.cat}</span>
              <span className="h-2 rounded" style={{ background: 'var(--surface-2)' }}>
                <span
                  className="block h-2 rounded"
                  style={{
                    width: `${(c.bytes / max) * 100}%`,
                    minWidth: c.bytes ? 4 : 0,
                    background: 'var(--series-1)',
                  }}
                />
              </span>
              <span className="tabular text-end">
                {bytes(c.bytes)} <span className="muted">({c.count})</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {live.recent.length > 0 && !compact && (
        <div>
          <h3 className="text-sm font-semibold">{t('live.recent')}</h3>
          <ul className="muted text-sm">
            {live.recent.map((r, i) => (
              <li key={i}>
                {r.name} — {bytes(r.size)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {live.warnings.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">
            {t('live.warnings', { count: live.warnings.length })}
          </summary>
          <ul className="muted mt-1 text-xs">
            {live.warnings.slice(0, 50).map((w, i) => (
              <li key={i}>
                [{w.code}] {dp(w.path)} {dp(w.message)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div>
        <button
          className="btn btn-danger"
          disabled={cancelling || live.status === 'finishing'}
          onClick={async () => {
            setCancelling(true);
            await cancelScan();
          }}
        >
          {cancelling ? t('live.cancelling') : t('live.cancel')}
        </button>
        <span className="muted ms-2 text-xs">{t('live.cancelNote')}</span>
      </div>
    </div>
  );
}
