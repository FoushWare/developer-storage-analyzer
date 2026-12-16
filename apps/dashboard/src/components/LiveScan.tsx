import { useEffect, useState } from 'react';
import type { Category } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, duration } from '../format';
import { ProgressBar } from './ui';
import { stepStates, type LiveScan } from '../liveScan';
import { t, useT, type MessageKey } from '../i18n';

const PHASE_KEYS: Record<string, MessageKey> = {
  preparing: 'phase.preparing',
  'known-locations': 'phase.knownLocations',
  projects: 'phase.projects',
  'native-tools': 'phase.nativeTools',
  sizing: 'phase.sizing',
  classifying: 'phase.classifying',
  inventory: 'phase.inventory',
  done: 'phase.done',
};
/** Scan phase names in the active language (read at access time). */
export const PHASES: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_, k: string) => (PHASE_KEYS[k] ? t(PHASE_KEYS[k]) : undefined),
});

/**
 * Live scan progress: what this scan covers, its steps, elapsed time, running totals and
 * the items found so far. Every scan starts from an empty panel (#112). There is no
 * percentage because the amount of work is unknown in advance.
 */
export function LiveScanPanel({ compact = false }: { compact?: boolean }) {
  const { live, cancelScan } = useStore();
  const dp = useDisplayPath();
  const [now, setNow] = useState(Date.now());
  const [cancelling, setCancelling] = useState(false);
  useT(); // re-render on language change
  const scanId = live?.scanId ?? null;
  useEffect(() => {
    if (!scanId) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [scanId]);
  // A new scan starts with a usable Cancel button.
  useEffect(() => setCancelling(false), [scanId]);
  if (!live) return null;
  const elapsed = Math.max(live.elapsedMs, now - live.startedAt);
  const cats = Object.entries(live.byCategory)
    .map(([k, v]) => ({ cat: k as Category, ...v! }))
    .sort((a, b) => b.bytes - a.bytes);
  const max = Math.max(1, ...cats.map((c) => c.bytes));
  const steps = stepStates(live);
  const stepLabel = {
    done: t('live.stepDone'),
    current: t('live.stepCurrent'),
    todo: t('live.stepTodo'),
  };
  return (
    <div
      className="flex flex-col gap-3"
      aria-live="polite"
      data-testid="live-scan"
      data-scan-id={live.scanId}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold" data-testid="live-title">
            {t(`live.title.${live.kind}` as MessageKey)}
          </div>
          <div className="muted text-xs">{t('live.readOnlyNote')}</div>
        </div>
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
      </div>
      <ProgressBar indeterminate />
      <div className={`grid min-w-0 gap-4 ${compact ? '' : 'md:grid-cols-2'}`}>
        <ol
          className="flex flex-col gap-1 text-sm"
          aria-label={t('live.steps')}
          data-testid="live-steps"
        >
          {steps.map((s) => (
            <li
              key={s.phase}
              data-state={s.state}
              className={`flex items-center gap-2 ${s.state === 'current' ? 'font-semibold' : ''}`}
              style={s.state === 'todo' ? { opacity: 0.6 } : undefined}
            >
              <span
                aria-hidden="true"
                className="inline-block w-4 text-center"
                style={{
                  color:
                    s.state === 'done'
                      ? 'var(--good)'
                      : s.state === 'current'
                        ? 'var(--accent)'
                        : 'var(--ink-2)',
                }}
              >
                {s.state === 'done' ? '✓' : s.state === 'current' ? '●' : '○'}
              </span>
              <span>{PHASES[s.phase]}</span>
              <span className="sr-only">({stepLabel[s.state]})</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-2">
          <div className="muted text-xs uppercase">
            {t(live.inventory ? 'live.itemsSoFar' : 'live.thisScan')}
          </div>
          <div className="tabular text-2xl font-semibold" data-testid="live-found">
            {bytes(live.bytesFound)}
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="muted text-xs">{t('live.elapsed')}</dt>
              <dd className="tabular">{duration(elapsed)}</dd>
            </div>
            <div>
              <dt className="muted text-xs">{t('live.foldersItems')}</dt>
              <dd className="tabular">
                {live.directoriesVisited.toLocaleString()} · {live.candidatesFound}
              </dd>
            </div>
          </dl>
          {cats.length > 0 && (
            <ul className="flex flex-col gap-1.5" aria-label={t('live.byCategory')}>
              {cats.slice(0, compact ? 5 : 8).map((c) => (
                <li
                  key={c.cat}
                  className="grid min-w-0 grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm"
                >
                  <span className="truncate">{CATEGORY_LABELS[c.cat] ?? c.cat}</span>
                  <span
                    className="block h-2 min-w-0 rounded"
                    style={{ background: 'var(--surface-2)' }}
                  >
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
        </div>
      </div>
      {live.inventory && <LiveInventory live={live} now={now} compact={compact} />}
      {live.currentPath && !compact && (
        <p className="muted truncate text-xs" title={dp(live.currentPath)}>
          {dp(live.currentPath)}
        </p>
      )}
      {live.recent.length > 0 && !compact && (
        <details>
          <summary className="cursor-pointer text-sm">{t('live.recent')}</summary>
          <ul className="muted text-sm">
            {live.recent.map((r, i) => (
              <li key={i}>
                {r.name} — {bytes(r.size)}
              </li>
            ))}
          </ul>
        </details>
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
      <p className="muted text-xs">{t('live.cancelNote')}</p>
    </div>
  );
}

/**
 * Incremental results of the storage inventory (deep scan and full disk analysis): what has
 * been measured so far, how fast, and how many folders could not be read.
 */
function LiveInventory({ live, now, compact }: { live: LiveScan; now: number; compact: boolean }) {
  const inv = live.inventory!;
  const secs = live.inventoryStartedAt ? (now - live.inventoryStartedAt) / 1000 : 0;
  const rate = secs >= 2 ? Math.round(inv.files / secs) : null;
  const cats = Object.entries(inv.byCategory)
    .filter(([, v]) => (v ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, compact ? 4 : 6);
  const max = Math.max(1, ...cats.map(([, v]) => v ?? 0));
  return (
    <section
      className="flex flex-col gap-2 rounded-md border p-3"
      style={{ borderColor: 'var(--hair)' }}
      data-testid="live-inventory"
      aria-label={t('live.inv.title')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="muted text-xs uppercase">{t('live.inv.title')}</span>
        <span className="tabular text-xl font-semibold" data-testid="live-inventory-bytes">
          {bytes(inv.allocatedBytes)}
        </span>
      </div>
      <dl className={`grid grid-cols-2 gap-2 text-sm ${compact ? '' : 'sm:grid-cols-4'}`}>
        <div>
          <dt className="muted text-xs">{t('live.inv.files')}</dt>
          <dd className="tabular">{inv.files.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('live.inv.folders')}</dt>
          <dd className="tabular">{inv.directories.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('live.inv.rate')}</dt>
          <dd className="tabular">
            {rate === null ? '…' : t('live.inv.rateValue', { rate: rate.toLocaleString() })}
          </dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('live.inv.unreadable')}</dt>
          <dd className="tabular" data-testid="live-inventory-unreadable">
            {inv.unscanned.toLocaleString()}
          </dd>
        </div>
      </dl>
      {cats.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {cats.map(([k, v]) => (
            <li
              key={k}
              className="grid min-w-0 grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm"
            >
              <span className="truncate">{t(`scat.${k}` as MessageKey)}</span>
              <span
                className="block h-2 min-w-0 rounded"
                style={{ background: 'var(--surface-2)' }}
              >
                <span
                  className="block h-2 rounded"
                  style={{
                    width: `${((v ?? 0) / max) * 100}%`,
                    minWidth: 4,
                    background: 'var(--accent)',
                  }}
                />
              </span>
              <span className="tabular text-end">{bytes(v ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted text-xs">{t('live.inv.note')}</p>
    </section>
  );
}
