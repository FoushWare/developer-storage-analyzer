import { useMemo, useState } from 'react';
import type { ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';
import { bytes, duration, FAMILIES } from '../format';
import { scanCoverage, techLabel } from '../scanCoverage';

const DISMISS_KEY = 'dsa-summary-dismissed';

/**
 * After a scan (#110): what it covered, group by group (found, scanned but empty, or not
 * scanned and why), whether media and personal files were part of it, and a way to scan
 * them too. Media in the automatic scan stays an explicit opt-in.
 */
export function ScanSummary({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const t = useT();
  const { settings, saveSettings, rescan, live } = useStore();
  const cov = useMemo(() => scanCoverage(scan), [scan]);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === scan.scanId;
    } catch {
      return false;
    }
  });
  const [saved, setSaved] = useState(false);
  // Shown at once; the saved value takes over again when the save answers.
  const [pending, setPending] = useState<boolean | null>(null);
  if (dismissed || localStorageDismissed(scan.scanId)) return null;

  const kind = scan.mode === 'media' ? 'media' : cov.mediaScanned ? 'full' : 'developer';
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
      className="card flex flex-col gap-4 p-4"
      aria-label={t(`summary.title.${kind}` as MessageKey)}
      data-testid="scan-summary"
      data-kind={kind}
      data-scan-id={scan.scanId}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-2">
          <span aria-hidden="true" style={{ color: 'var(--good)', fontSize: 18, lineHeight: 1.2 }}>
            ✓
          </span>
          <div>
            <h2 className="font-semibold">
              {t(`summary.title.${kind}` as MessageKey)} ·{' '}
              <span className="tabular">
                {t('summary.stats', {
                  duration: duration(scan.durationMs),
                  // Developer totals plus personal files: everything this scan listed.
                  count: scan.totals.candidateCount + scan.totals.personal.count,
                  size: bytes(scan.totals.allocatedBytes + scan.totals.personal.allocatedBytes),
                })}
              </span>
            </h2>
            <p className="muted text-sm">
              {kind === 'developer'
                ? t('summary.devOnly')
                : kind === 'full'
                  ? t('summary.withMedia')
                  : t('summary.mediaOnly')}
            </p>
          </div>
        </div>
        <button
          className="btn btn-sm"
          aria-label={t('summary.dismiss')}
          title={t('summary.dismiss')}
          onClick={() => {
            try {
              localStorage.setItem(DISMISS_KEY, scan.scanId);
            } catch {
              /* ignore */
            }
            setDismissed(true);
          }}
        >
          ✕
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <h3 className="muted mb-2 text-xs uppercase">✓ {t('summary.scanned')}</h3>
          <ol className="flex flex-col gap-1.5 text-sm" data-testid="summary-scanned">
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
    </section>
  );
}

function localStorageDismissed(scanId: string) {
  try {
    return localStorage.getItem(DISMISS_KEY) === scanId;
  } catch {
    return false;
  }
}

function Num({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold"
      style={{ background: 'var(--accent)', color: '#fff' }}
    >
      {n}
    </span>
  );
}
