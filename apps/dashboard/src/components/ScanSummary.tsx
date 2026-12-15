import { useMemo } from 'react';
import type { ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { useT, type MessageKey } from '../i18n';
import { bytes, FAMILIES } from '../format';
import { Icon } from './Icon';
import { scanCoverage, techLabel } from '../scanCoverage';

/**
 * What the last scan covered (#110), shown in the Scan page's report: group by group (found,
 * scanned but empty, or not scanned and why), whether media and personal files were part of
 * it, and a way to scan them too. Whether the automatic scan includes media is set in Settings.
 */
export function ScanCoverage({
  scan,
  go,
  onChooseFolders,
}: {
  scan: ScanResult;
  go: (p: string) => void;
  /** Shows the media folder choice (the Scan page switches to a full scan). */
  onChooseFolders: () => void;
}) {
  const t = useT();
  const { rescan, live } = useStore();
  const dp = useDisplayPath();
  const cov = useMemo(() => scanCoverage(scan), [scan]);
  const kind = scan.mode === 'media' ? 'media' : cov.mediaScanned ? 'full' : 'developer';
  // (Deep and full disk scans add the storage coverage details below this summary.)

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
      className="flex flex-col gap-3"
      aria-labelledby={`coverage-${scan.scanId}`}
      data-testid="scan-summary"
      data-kind={kind}
      data-scan-id={scan.scanId}
    >
      <h3 id={`coverage-${scan.scanId}`} className="text-sm font-semibold">
        {t('scanPage.coverage')}
      </h3>
      <p className="muted text-sm">
        {kind === 'developer'
          ? t('summary.devOnly')
          : kind === 'full'
            ? t('summary.withMedia')
            : t('summary.mediaOnly')}
      </p>
      {scan.inventory && (
        // The list below counts cleanup review items; the measured storage is in the
        // coverage details (same figures as the Overview).
        <p className="muted text-xs" data-testid="summary-scope">
          {t('summary.scopeItems')}
        </p>
      )}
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
              : t('summary.mediaLocations')}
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
          {cov.mediaScanned && scan.mediaRoots.length > 0 && (
            <ul className="flex flex-col gap-0.5 text-sm" data-testid="summary-media-roots">
              {scan.mediaRoots.map((r) => (
                <li key={r} className="flex items-center gap-1.5">
                  <Icon name="folder" size={13} className="subtle shrink-0" />
                  <code className="truncate text-xs" dir="ltr">
                    {dp(r)}
                  </code>
                </li>
              ))}
            </ul>
          )}
          <div>
            <button className="linklike text-sm" onClick={onChooseFolders}>
              {t('summary.chooseFolders')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Num(_: { n: number }) {
  return (
    <span aria-hidden="true" className="shrink-0 self-center" style={{ color: 'var(--good)' }}>
      <Icon name="check" size={14} strokeWidth={2.5} />
    </span>
  );
}
