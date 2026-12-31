import { ExploreGrid } from '../components/ExploreGrid';

import { ProjectSavings } from '../components/ProjectSavings';
import { outermostOnly, savingsSummary } from '@dsa/contracts/selection';
import { CATEGORY_GROUP, storageAccounting } from '@dsa/contracts';
import { scatLabel } from '../components/StorageBrowser';
import { openExplorer } from '../storageModel';
import { MEDIA_SVG, mediaKindLabel } from '../components/mediaLabels';
import { LiveScanPanel } from '../components/LiveScan';
import { useStore } from '../store';
import { ago, bytes, familyOf, sizeLabel } from '../format';
import {
  Empty,
  PageActions,
  PageStatus,
  RiskBadge,
  Section,
  Tip,
  ViewToggle,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { useI18n } from '../i18n';
import { recommendationReason } from '../serverText';
import { useEffect, useState } from 'react';
import { RescanMenu } from '../components/RescanMenu';
import { LaunchScope } from '../components/LaunchScope';
import { ScanStatus } from '../components/ScanStatus';
import { MediaOverview } from '../components/MediaOverview';
import type { Candidate } from '@dsa/contracts';
import { CleanupMetricsStrip, StorageFigures } from '../components/StorageFigures';
import { OpportunitiesCard } from '../components/Opportunities';
import { StorageSunburst } from '../components/StorageSunburst';
import { InventoryMap } from '../components/InventoryMap';
import { CandidateDetails } from '../components/CandidateDetails';

export function Overview({ go }: { go: (page: string) => void }) {
  const { scan, live, launch, rescan, selection, recommended, selectRecommended } = useStore();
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

  // Same rule as Potential savings, so the recommended figure is always part of it.
  const savings = savingsSummary(scan.candidates, (c) => recommended.has(c.id));
  const recItems = savings.recommended.items;
  const recEst = savings.recommended;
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
        <CleanupMetricsStrip scan={scan} go={go} />
        <StorageFigures scan={scan} go={go} />

        <ExploreGrid scan={scan} go={go} inspect={setDetail} />

        <div className="flex flex-wrap gap-4 text-sm">
          <button
            data-testid="metric-recommended"
            className="linklike"
            onClick={() => openExplorer(go, { scope: 'candidates', recommendedOnly: true })}
          >
            {t('metric.recommended')} · {bytes(recEst.bytes)}
          </button>
          <button
            data-testid="metric-trash"
            className="linklike"
            onClick={() => openExplorer(go, { scope: 'trash' })}
          >
            {t('capacity.atScan')} ·{' '}
            {storageAccounting(scan).trashBytes == null
              ? '—'
              : bytes(storageAccounting(scan).trashBytes!)}
          </button>
        </div>
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Section
            title={t('map.where')}
            titleTip={scan.inventory && mapView === 'all' ? t('imap.desc') : t('map.descCleanup')}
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
              <Tip text={t('overview.recSafe')} />
            </div>
            {recItems.length > 0 ? (
              <>
                <div>
                  <button
                    type="button"
                    className="linklike t-figure"
                    style={{ color: 'var(--good-ink)' }}
                    onClick={() => openExplorer(go, { scope: 'candidates', recommendedOnly: true })}
                    data-testid="recommended-open"
                  >
                    {bytes(recEst.bytes)}
                  </button>
                  <p className="muted text-sm">
                    {t('overview.recLowRisk', { count: recItems.length })}
                  </p>
                </div>
                <ul className="flex flex-col text-sm" aria-label={t('overview.recommendedItems')}>
                  {recItems.slice(0, 5).map((c) => (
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
                  {recItems.length > 5 && (
                    <li className="border-t pt-1.5" style={{ borderColor: 'var(--hair)' }}>
                      <button
                        className="linklike text-sm"
                        onClick={() =>
                          openExplorer(go, { scope: 'candidates', recommendedOnly: true })
                        }
                      >
                        {t('overview.seeAll', { n: recItems.length })}
                      </button>
                    </li>
                  )}
                </ul>
              </>
            ) : (
              <p className="muted text-sm">{t('overview.nothingRecommended')}</p>
            )}
            <div className="mt-auto flex flex-col gap-2">
              {selection.size > 0 ? (
                <button className="btn btn-primary btn-lg w-full" onClick={() => go('cleanup')}>
                  {t('overview.reviewSelected', { n: selection.size })}
                  <Icon name="arrowRight" size={15} className="rtl:-scale-x-100" />
                </button>
              ) : (
                <button
                  className="btn btn-primary btn-lg w-full"
                  onClick={selectRecommended}
                  disabled={recommended.size === 0}
                >
                  {t('selection.selectRecommended', { n: recommended.size })}
                </button>
              )}
              <p className="subtle text-center text-xs">{t('overview.recNever')}</p>
            </div>
          </section>
        </div>

        {scan.inventory && (
          <section className="card flex flex-col gap-3 p-4" data-testid="storage-review">
            <h2 className="t-section">{t('opp.review')}</h2>
            <ProjectSavings go={go} />
            <p className="muted text-sm">{t('opp.scope')}</p>
            <div className="flex flex-wrap gap-2">
              {storageAccounting(scan)
                .byCategory.filter(
                  (c) => c.allocatedBytes > 0 && CATEGORY_GROUP[c.category] === 'media',
                )
                .map((c) => (
                  <button
                    key={c.category}
                    className="btn btn-sm"
                    type="button"
                    data-testid={'inspect-' + c.category}
                    onClick={() => openExplorer(go, { scope: 'all', category: c.category })}
                  >
                    {scatLabel(t, c.category)} · {bytes(c.allocatedBytes)}{' '}
                    <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
                  </button>
                ))}
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              {(['developer', 'media'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="linklike"
                  data-testid={'configure-' + mode}
                  onClick={() => {
                    sessionStorage.setItem('dsa-scan-mode', mode);
                    go('scan');
                  }}
                >
                  {t(mode === 'developer' ? 'opp.projects' : 'opp.media')}
                </button>
              ))}
            </div>
          </section>
        )}

        <OpportunitiesCard scan={scan} go={go} />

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
      </div>
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
