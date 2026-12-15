import type { RiskLevel } from '@dsa/contracts';
import { outermostOnly, selectionEstimate } from '@dsa/contracts/selection';
import { MEDIA_SVG, mediaKindLabel } from '../components/mediaLabels';
import { RecoveryBreakdown } from '../components/Recovery';
import { LiveScanPanel } from '../components/LiveScan';
import { SelectionControls } from '../components/Recommended';
import { useStore } from '../store';
import { ago, bytes, familyOf, RISKS, sizeLabel } from '../format';
import {
  Disclosure,
  Empty,
  PageActions,
  PageStatus,
  RiskBadge,
  riskColor,
  Section,
  Tip,
  ViewToggle,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { useI18n } from '../i18n';
import { recommendationReason, scanStatusLabel } from '../serverText';
import { useEffect, useState } from 'react';
import { RescanMenu } from '../components/RescanMenu';
import { LaunchScope } from '../components/LaunchScope';
import { ScanStatus } from '../components/ScanStatus';
import { MediaOverview } from '../components/MediaOverview';
import type { Candidate } from '@dsa/contracts';
import { StorageFigures, StorageKpis } from '../components/StorageFigures';
import { StorageCoverage } from '../components/StorageCoverage';
import { StorageSunburst } from '../components/StorageSunburst';
import { InventoryMap } from '../components/InventoryMap';
import { CandidateDetails } from '../components/CandidateDetails';

export function Overview({ go }: { go: (page: string) => void }) {
  const { scan, history, live, launch, rescan, selection, recommended } = useStore();
  const { t } = useI18n();
  const [detail, setDetail] = useState<Candidate | null>(null);
  // Storage map: everything measured (default for deep scans) or cleanup items only.
  const [mapView, setMapView] = useState<'all' | 'cleanup'>(() =>
    localStorage.getItem('dsa-map-view') === 'cleanup' ? 'cleanup' : 'all',
  );

  // A new scan closes the details of an item from the previous one (#112).
  const liveId = live?.scanId ?? null;
  useEffect(() => {
    if (liveId) setDetail(null);
  }, [liveId]);

  const progress = live && (
    <section className="card p-4" aria-label={t('live.steps')}>
      <LiveScanPanel />
      {!scan && (
        <div className="mt-3">
          <LaunchScope />
        </div>
      )}
    </section>
  );

  const status = (
    <PageStatus>
      <ScanStatus go={go} />
    </PageStatus>
  );

  if (!scan && progress)
    return (
      <div className="flex flex-col gap-4">
        {status}
        {progress}
      </div>
    );
  // (No scan yet: the empty state below offers the first scan.)
  if (!scan)
    return (
      <>
        {status}
        <Empty
          icon="scan"
          title={launch?.state === 'disabled' ? t('overview.autoOff') : t('overview.noScan')}
          action={
            <button className="btn btn-primary mt-2" onClick={() => rescan()}>
              {t('overview.scanNow')}
            </button>
          }
        >
          {t('overview.scansReadOnly')}
          <div className="mt-2">
            <LaunchScope />
          </div>
        </Empty>
      </>
    );

  const recItems = scan.candidates.filter((c) => recommended.has(c.id));
  const recEst = selectionEstimate(recItems);
  const risks = RISKS.map((r) => ({
    risk: r,
    ...(scan.totals.byRisk[r] ?? { count: 0, allocatedBytes: 0, reclaimableBytes: 0 }),
  }));
  const lastCleanup = history?.cleanups.at(-1);
  // Developer storage and personal files together, largest first, each counted once.
  const largest = outermostOnly(scan.candidates)
    .sort((a, b) => (b.sizes.allocatedBytes ?? 0) - (a.sizes.allocatedBytes ?? 0))
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-4">
      {status}
      <PageActions>
        <RescanMenu go={go} />
      </PageActions>
      {progress}
      {live && (
        <p className="muted text-sm" data-testid="previous-results">
          {t('live.previous', { ago: ago(scan.finishedAt) })}
        </p>
      )}
      {/* The previous results stay visible, but read-only, until the new ones replace them. */}
      <div
        className={`flex flex-col gap-4 ${live ? 'stale-results' : ''}`}
        inert={Boolean(live)}
        aria-busy={Boolean(live)}
      >
        <StorageFigures scan={scan} />
        <StorageCoverage scan={scan} go={go} />
        <StorageKpis scan={scan} />

        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Section
            title={t('map.title')}
            description={
              scan.inventory && mapView === 'all' ? t('imap.desc') : t('map.descCleanup')
            }
            actions={
              scan.inventory ? (
                <ViewToggle<'all' | 'cleanup'>
                  label={t('imap.viewLabel')}
                  value={mapView}
                  onChange={(v) => {
                    setMapView(v);
                    localStorage.setItem('dsa-map-view', v);
                  }}
                  options={[
                    { id: 'all', icon: 'layers', label: t('imap.viewAll') },
                    { id: 'cleanup', icon: 'trash', label: t('imap.viewCleanup') },
                  ]}
                />
              ) : undefined
            }
          >
            {scan.inventory && mapView === 'all' ? (
              <InventoryMap scan={scan} go={go} />
            ) : (
              <StorageSunburst candidates={scan.candidates} onDetails={setDetail} />
            )}
          </Section>
          <section
            className="card flex flex-col gap-3 p-4 md:p-5"
            aria-labelledby="rec-h"
            data-testid="recommended-summary"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="kpi-icon h-9 w-9"
                style={{ background: 'var(--good-soft)', color: 'var(--good)' }}
              >
                <Icon name="shield" size={18} />
              </span>
              <h2 id="rec-h" className="t-section">
                {t('overview.recommendedTitle')}
              </h2>
            </div>
            {recItems.length > 0 ? (
              <>
                <div>
                  <div className="t-figure" style={{ color: 'var(--good-ink)' }}>
                    {bytes(recEst.bytes)}
                  </div>
                  <p className="text-sm">
                    {t('overview.recLowRisk', { count: recItems.length })}
                    {recEst.covered
                      ? ` ${t('overview.nestedOnce', { count: recEst.covered })}`
                      : ''}
                  </p>
                  <p className="muted mt-1 text-xs">{t('overview.recSafe')}</p>
                </div>
                <ul className="flex flex-col text-sm" aria-label={t('overview.recommendedItems')}>
                  {recItems.slice(0, 4).map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center gap-2 border-t py-1.5"
                      style={{ borderColor: 'var(--hair)' }}
                      title={recommendationReason(c.recommendation.reason)}
                    >
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: familyOf(c.category).color }}
                      />
                      <button
                        className="min-w-0 flex-1 truncate text-start hover:underline"
                        onClick={() => setDetail(c)}
                        aria-label={t('common.detailsFor', { name: c.displayName })}
                      >
                        {c.displayName}
                      </button>
                      <span className="tabular muted whitespace-nowrap text-xs">
                        {bytes(c.sizes.reclaimableBytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted text-sm">{t('overview.nothingRecommended')}</p>
            )}
            <SelectionControls candidates={scan.candidates} />
            <button
              className="btn btn-primary btn-lg w-full"
              onClick={() => go('cleanup')}
              disabled={selection.size === 0}
            >
              {t('overview.reviewSelected', { n: selection.size })}
              <Icon name="arrowRight" size={15} className="rtl:-scale-x-100" />
            </button>
            {recItems.length > 4 && (
              <button className="linklike text-center text-sm" onClick={() => go('explorer')}>
                {t('overview.seeAll', { n: recItems.length })}
              </button>
            )}
            <p className="subtle text-xs">{t('overview.recNever')}</p>
          </section>
        </div>

        <MediaOverview scan={scan} go={go} onDetails={setDetail} />

        <section
          className="card p-4 md:p-5"
          aria-labelledby="largest-h"
          data-testid="largest-consumers"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="largest-h" className="t-section">
              {t('overview.largest')}
            </h2>
            <button className="btn btn-ghost btn-sm" onClick={() => go('explorer')}>
              {t('overview.viewAll')}
              <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
            </button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {largest.map((c) => {
              const fam = familyOf(c.category);
              const kind = c.personalData && c.media ? c.media.kind : null;
              const color = c.personalData ? 'var(--cat-personal)' : fam.color;
              return (
                <li key={c.id}>
                  <button
                    className="panel-quiet flex w-full items-center gap-3 p-3 text-start hover:brightness-110"
                    onClick={() => setDetail(c)}
                    aria-label={t('common.detailsFor', { name: c.displayName })}
                  >
                    <span
                      className="kpi-icon h-9 w-9"
                      style={{
                        background: `color-mix(in srgb, ${color} 18%, transparent)`,
                        color,
                      }}
                    >
                      <Icon name={kind ? MEDIA_SVG[kind] : 'package'} size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.displayName}</span>
                      <span className="muted block truncate text-xs">
                        {kind
                          ? mediaKindLabel(kind)
                          : c.personalData
                            ? t('map.personal')
                            : fam.label}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="tabular text-sm font-semibold">{sizeLabel(c)}</span>
                      {c.personalData ? (
                        <span className="chip text-[11px]" title={t('overview.personalNever')}>
                          <Icon name="trash" size={11} />
                          {t('overview.trashOnly')}
                        </span>
                      ) : (
                        <RiskBadge risk={c.risk} />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
          <section className="card flex flex-col gap-3 p-4 md:p-5" aria-labelledby="risk-h">
            <h2 id="risk-h" className="t-section">
              {t('overview.riskTitle')}
            </h2>
            <ul className="flex flex-col gap-3">
              {risks.map((r) => {
                const max = Math.max(1, ...risks.map((x) => x.allocatedBytes));
                return (
                  <li
                    key={r.risk}
                    className="grid grid-cols-[110px_1fr_110px] items-center gap-3 text-sm"
                  >
                    <RiskBadge risk={r.risk as RiskLevel} />
                    <div className="meter" style={{ height: 8 }} aria-hidden="true">
                      <span
                        style={{
                          width: `${(r.allocatedBytes / max) * 100}%`,
                          background: riskColor(r.risk as RiskLevel),
                          minWidth: r.allocatedBytes ? 4 : 0,
                        }}
                      />
                    </div>
                    <span className="tabular text-end">
                      {bytes(r.allocatedBytes)} <span className="muted">({r.count})</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="muted mt-3 text-xs">{t('overview.riskNote')}</p>
            <div className="border-t" style={{ borderColor: 'var(--hair)' }} />
            <Disclosure summary={t('overview.howMeasured')}>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-semibold">
                    {t('measure.logical')}
                    <Tip text={t('measure.logicalTip')} />
                  </dt>
                  <dd className="muted">{t('measure.logicalDesc')}</dd>
                </div>
                <div>
                  <dt className="font-semibold">
                    {t('measure.allocated')}
                    <Tip text={t('measure.allocatedTip')} />
                  </dt>
                  <dd className="muted">{t('measure.allocatedDesc')}</dd>
                </div>
                <div>
                  <dt className="font-semibold">
                    {t('measure.reclaimable')}
                    <Tip text={t('measure.reclaimableTip')} />
                  </dt>
                  <dd className="muted">{t('measure.reclaimableDesc')}</dd>
                </div>
                <div>
                  <dt className="font-semibold">
                    {t('measure.recovery')}
                    <Tip text={t('measure.recoveryTip')} />
                  </dt>
                  <dd className="muted">{t('measure.recoveryDesc')}</dd>
                </div>
              </dl>
            </Disclosure>
          </section>
          <section className="card flex flex-col gap-3 p-4 md:p-5" aria-labelledby="act-h">
            <div className="flex items-center justify-between gap-2">
              <h2 id="act-h" className="t-section">
                {t('overview.recentActivity')}
              </h2>
              <button className="btn btn-ghost btn-sm" onClick={() => go('history')}>
                {t('nav.history')}
                <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
              </button>
            </div>
            {lastCleanup ? (
              <div className="flex flex-col gap-2 text-sm">
                <div>
                  <strong>
                    {lastCleanup.dryRun ? t('cleanup.dryRun') : scanStatusLabel(lastCleanup.status)}
                  </strong>{' '}
                  {ago(lastCleanup.finishedAt)} —{' '}
                  {t('overview.actionsSucceeded', {
                    ok: lastCleanup.succeeded,
                    count: lastCleanup.actionCount,
                  })}
                  {lastCleanup.failed ? t('overview.failedSuffix', { n: lastCleanup.failed }) : ''}
                  {lastCleanup.skipped
                    ? t('overview.skippedSuffix', { n: lastCleanup.skipped })
                    : ''}
                  .
                </div>
                {!lastCleanup.dryRun && (
                  <RecoveryBreakdown
                    compact
                    breakdown={lastCleanup.breakdown}
                    measured={lastCleanup.measuredRecoveredBytes}
                  />
                )}
              </div>
            ) : (
              <p className="muted text-sm">{t('overview.noCleanups')}</p>
            )}
          </section>
        </div>
      </div>
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
