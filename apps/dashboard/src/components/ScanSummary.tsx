import { useMemo, useState, type ReactNode } from 'react';
import type { ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';
import { ago, bytes, duration, FAMILIES } from '../format';
import { Icon } from './Icon';
import { scanCoverage, techLabel } from '../scanCoverage';

const DISMISS_KEY = 'dsa-summary-dismissed';
const OPEN_KEY = 'dsa-summary-opened';

/**
 * After a scan (#110): what it covered, group by group (found, scanned but empty, or not
 * scanned and why), whether media and personal files were part of it, and a way to scan
 * them too. Media in the automatic scan stays an explicit opt-in.
 */
export function ScanSummary({
  scan,
  go,
  extra,
  note,
}: {
  scan: ScanResult;
  go: (p: string) => void;
  /** More details shown when expanded (scan scope, statistics). */
  extra?: ReactNode;
  /** A short note shown under the title line even when folded (e.g. why it is partial). */
  note?: ReactNode;
}) {
  const t = useT();
  const { settings, saveSettings, rescan, live } = useStore();
  const cov = useMemo(() => scanCoverage(scan), [scan]);
  const [saved, setSaved] = useState(false);
  // Shown at once; the saved value takes over again when the save answers.
  const [pending, setPending] = useState<boolean | null>(null);
  const kind = scan.mode === 'media' ? 'media' : cov.mediaScanned ? 'full' : 'developer';
  // Details open by default only when the scan left something out (so the offer to scan it
  // is seen); after a full scan they stay folded. The user's choice is kept per scan.
  const [choice, setChoice] = useState<{ id: string; v: 'open' | 'closed' } | null>(null);
  const c = choice?.id === scan.scanId ? choice.v : storedChoice(scan.scanId);
  const open = c === null ? kind !== 'full' : c === 'open';
  const toggleOpen = () => {
    const next = open ? 'closed' : 'open';
    try {
      localStorage.setItem(next === 'closed' ? DISMISS_KEY : OPEN_KEY, scan.scanId);
      localStorage.removeItem(next === 'closed' ? OPEN_KEY : DISMISS_KEY);
    } catch {
      /* ignore */
    }
    setChoice({ id: scan.scanId, v: next });
  };

  const familyLabel = (id: string) => FAMILIES.find((f) => f.id === id)?.label ?? id;
  const scanned = cov.families.filter((f) => f.state !== 'not-scanned');
  const notScanned = cov.families.filter((f) => f.state === 'not-scanned');
  const techList = cov.projectTech
    .slice(0, 4)
    .map((p) => `${techLabel(p.tech)} ${p.count}`)
    .join(t('common.listSep'));
  const showProjects = kind !== 'media';

  return (
    <section
      className="strip flex-col items-stretch gap-0 p-0"
      data-tone={scan.partial ? 'warning' : 'success'}
      aria-label={t(`summary.title.${kind}` as MessageKey)}
      data-testid="scan-summary"
      data-kind={kind}
      data-scan-id={scan.scanId}
      data-open={open}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2">
        <span style={{ color: scan.partial ? 'var(--warning)' : 'var(--good)' }}>
          <Icon name={scan.partial ? 'warning' : 'checkCircle'} size={17} />
        </span>
        <h2 className="min-w-0 flex-1 text-sm font-semibold">
          {t(`summary.title.${kind}` as MessageKey)}{' '}
          <span className="muted tabular font-normal">
            ·{' '}
            {t('summary.stats', {
              duration: duration(scan.durationMs),
              // Developer totals plus personal files: everything this scan listed.
              count: scan.totals.candidateCount + scan.totals.personal.count,
              size: bytes(scan.totals.allocatedBytes + scan.totals.personal.allocatedBytes),
            })}{' '}
            · {ago(scan.finishedAt)}
          </span>
        </h2>
        <button
          className="btn btn-ghost btn-sm"
          aria-expanded={open}
          aria-controls={`summary-${scan.scanId}`}
          onClick={toggleOpen}
        >
          {open ? t('summary.hideDetails') : t('summary.showDetails')}
          <Icon name="chevronDown" size={14} className={open ? 'rotate-180' : ''} />
        </button>
        {note && (
          <p className="w-full ps-7 text-xs" style={{ color: 'var(--warning-ink)' }} role="status">
            {note}
          </p>
        )}
      </div>
      {open && (
        <div
          id={`summary-${scan.scanId}`}
          className="flex flex-col gap-3 border-t px-3.5 py-3"
          style={{ borderColor: 'var(--hair)' }}
        >
          <p className="muted text-sm">
            {kind === 'developer'
              ? t('summary.devOnly')
              : kind === 'full'
                ? t('summary.withMedia')
                : t('summary.mediaOnly')}
          </p>
          <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div>
              <h3 className="muted mb-2 text-xs uppercase">✓ {t('summary.scanned')}</h3>
              <ol
                className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2"
                data-testid="summary-scanned"
              >
                {showProjects && (
                  <li className="flex flex-wrap items-baseline gap-x-2" data-state="projects">
                    <Num n={1} />
                    <span className="font-medium">{t('nav.projects')}</span>
                    <span className="muted">
                      {cov.projects
                        ? t('summary.projects', { count: cov.projects, list: techList })
                        : t('summary.noProjects')}
                    </span>
                  </li>
                )}
                {scanned.map((f, i) => (
                  <li
                    key={f.id}
                    className="flex flex-wrap items-baseline gap-x-2"
                    data-state={f.state}
                    data-family={f.id}
                  >
                    <Num n={i + (showProjects ? 2 : 1)} />
                    <span className="font-medium">{familyLabel(f.id)}</span>
                    <span className="muted tabular">
                      {f.state === 'found'
                        ? t('summary.found', { count: f.count, size: bytes(f.bytes) })
                        : t('summary.empty')}
                    </span>
                  </li>
                ))}
                {cov.mediaScanned && (
                  <li className="flex flex-wrap items-baseline gap-x-2" data-state="media">
                    <Num n={scanned.length + (showProjects ? 2 : 1)} />
                    <span className="font-medium">{t('summary.media')}</span>
                    <span className="muted tabular">
                      {cov.mediaCount
                        ? t('summary.mediaFound', {
                            count: cov.mediaCount,
                            size: bytes(cov.mediaBytes),
                          })
                        : t('summary.mediaNone')}
                    </span>
                    {cov.mediaCount > 0 && (
                      <button className="linklike text-sm" onClick={() => go('media')}>
                        {t('summary.openMedia')}
                      </button>
                    )}
                  </li>
                )}
              </ol>
            </div>

            <div
              className="flex flex-col gap-2 md:border-s md:ps-4"
              style={{ borderColor: 'var(--hair)' }}
            >
              <h3 className="muted text-xs uppercase">
                {!cov.mediaScanned || notScanned.length
                  ? `○ ${t('summary.notScanned')}`
                  : t('summary.autoHeading')}
              </h3>
              <ul className="flex flex-col gap-1 text-sm" data-testid="summary-not-scanned">
                {!cov.mediaScanned && (
                  <li data-state="media">
                    <span className="font-medium">{t('summary.media')}</span>
                    <span className="muted block text-xs">{t('summary.mediaWhat')}</span>
                  </li>
                )}
                {notScanned.map((f) => (
                  <li key={f.id} data-family={f.id}>
                    <span className="font-medium">{familyLabel(f.id)}</span>{' '}
                    <span className="muted text-xs">
                      ({t(`summary.reason.${f.reason ?? 'not-in-scan'}` as MessageKey)})
                    </span>
                  </li>
                ))}
              </ul>
              {!cov.mediaScanned && (
                <>
                  <div>
                    <button
                      className="btn btn-primary"
                      disabled={Boolean(live)}
                      onClick={() => rescan('full')}
                    >
                      {t('summary.scanMedia')}
                    </button>
                  </div>
                  <p className="muted text-xs">{t('summary.scanMediaHint')}</p>
                </>
              )}
              {settings && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={pending ?? settings.autoScanIncludeMedia}
                    onChange={async (e) => {
                      const on = e.target.checked;
                      setSaved(false);
                      setPending(on);
                      try {
                        await saveSettings({ autoScanIncludeMedia: on });
                        setSaved(on);
                      } finally {
                        setPending(null);
                      }
                    }}
                  />
                  <span>{t('summary.autoMedia')}</span>
                </label>
              )}
              {saved && (
                <p className="text-xs" role="status" style={{ color: 'var(--good)' }}>
                  {t('summary.autoMediaSaved')}
                </p>
              )}
              <div>
                <button
                  className="linklike text-sm"
                  onClick={() => {
                    sessionStorage.setItem('dsa-scan-mode', 'full');
                    go('scan');
                  }}
                >
                  {t('summary.chooseFolders')}
                </button>
              </div>
            </div>
          </div>
          {extra}
        </div>
      )}
    </section>
  );
}

function storedChoice(scanId: string): 'open' | 'closed' | null {
  try {
    if (localStorage.getItem(DISMISS_KEY) === scanId) return 'closed';
    if (localStorage.getItem(OPEN_KEY) === scanId) return 'open';
  } catch {
    /* ignore */
  }
  return null;
}

function Num(_: { n: number }) {
  return (
    <span aria-hidden="true" className="shrink-0 self-center" style={{ color: 'var(--good)' }}>
      <Icon name="check" size={14} strokeWidth={2.5} />
    </span>
  );
}
