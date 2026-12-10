import { useEffect, useState } from 'react';
import type { Category } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, duration } from '../format';
import { ProgressBar } from './ui';

export const PHASES: Record<string, string> = {
  preparing: 'Preparing',
  'known-locations': 'Checking known cache locations and tools',
  projects: 'Discovering projects',
  'native-tools': 'Querying developer tools',
  sizing: 'Measuring sizes',
  classifying: 'Classifying',
  done: 'Finishing',
};

/**
 * Live scan progress: phase, scanner, elapsed time, running totals and the items found
 * so far. There is no percentage because the amount of work is unknown in advance.
 */
export function LiveScanPanel({ compact = false }: { compact?: boolean }) {
  const { live, cancelScan } = useStore();
  const dp = useDisplayPath();
  const [now, setNow] = useState(Date.now());
  const [cancelling, setCancelling] = useState(false);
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
          <dt className="muted text-xs uppercase">Phase</dt>
          <dd>{live.phase ? PHASES[live.phase] : 'Starting'}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">Current scanner</dt>
          <dd>{live.currentScanner ?? '—'}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">Elapsed</dt>
          <dd className="tabular">{duration(elapsed)}</dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">Folders · items</dt>
          <dd className="tabular">
            {live.directoriesVisited.toLocaleString()} · {live.candidatesFound}
          </dd>
        </div>
        <div>
          <dt className="muted text-xs uppercase">Found so far</dt>
          <dd className="tabular font-semibold">{bytes(live.bytesFound)}</dd>
        </div>
      </dl>
      <p className="muted text-xs">
        Read-only: nothing is changed. Progress is shown as activity, not a percentage, because the
        amount of work is unknown until the scan ends. Figures grow as items are found.
      </p>
      {live.currentPath && !compact && (
        <p className="muted truncate text-xs" title={dp(live.currentPath)}>
          {dp(live.currentPath)}
        </p>
      )}
      {cats.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Found so far by category">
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
              <span className="tabular text-right">
                {bytes(c.bytes)} <span className="muted">({c.count})</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {live.recent.length > 0 && !compact && (
        <div>
          <h3 className="text-sm font-semibold">Recently found</h3>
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
            {live.warnings.length} warning(s) so far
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
          {cancelling ? 'Cancelling…' : 'Cancel scan'}
        </button>
        <span className="muted ml-2 text-xs">
          Cancelling keeps what was found so far as a partial result.
        </span>
      </div>
    </div>
  );
}
