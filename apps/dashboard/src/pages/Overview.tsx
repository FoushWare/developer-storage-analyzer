import { RevealButton } from '../components/RevealButton';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { RiskLevel } from '@dsa/contracts';
import { selectionEstimate } from '@dsa/contracts/selection';
import { measuredLabel, RecoveryBreakdown } from '../components/Recovery';
import { LiveScanPanel } from '../components/LiveScan';
import { OriginBadge, SelectionControls } from '../components/Recommended';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { ago, bytes, CATEGORY_LABELS, duration, RISKS, sizeLabel, when } from '../format';
import { Empty, Notice, RiskBadge, riskColor, Section, Stat, Tip } from '../components/ui';
import { useI18n, useT } from '../i18n';
import { recommendationReason, scanStatusLabel } from '../serverText';
import { useState } from 'react';

/** What the launch scan covers, said plainly before and while it runs. */
function LaunchScope() {
  const { launch, settings } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  if (!launch) return null;
  const roots = launch.roots.map((r) => dp(r));
  return (
    <p className="muted text-xs" data-testid="launch-scope">
      {launch.state === 'disabled' ? t('launch.off') : t('launch.auto')}{' '}
      {roots.length
        ? t('launch.projectFolders', { list: roots.join(t('common.listSep')) })
        : t('launch.noProjectFolders')}
      {t('launch.plusCaches')}{' '}
      {settings?.exclusions.length
        ? t('launch.excludedCount', { count: settings.exclusions.length })
        : t('launch.excluded')}{' '}
      {t('launch.readOnly')}{' '}
      <a href="#/settings" className="underline">
        {t('launch.change')}
      </a>
    </p>
  );
}

export function Overview({ go }: { go: (page: string) => void }) {
  const { scan, lateCancel, disk, history, live, launch, rescan, selection, recommended, session } =
    useStore();
  const { t, dir } = useI18n();
  const rtl = dir === 'rtl';
  // Presentation preset: the disk tiles would show the real volume next to fixture data.
  const hideDisk = Boolean(session?.presentation);
  const [showTable, setShowTable] = useState(false);

  if (live)
    return (
      <div className="flex flex-col gap-4">
        <Section
          title={scan ? t('overview.rescanning') : t('overview.scanning')}
          description={t('overview.resultsSoon')}
        >
          <LiveScanPanel />
          <div className="mt-3">
            <LaunchScope />
          </div>
        </Section>
        {scan && (
          <p className="muted text-sm">
            {t('overview.previousResults', { ago: ago(scan.finishedAt) })}
          </p>
        )}
      </div>
    );

  if (!scan)
    return (
      <Empty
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
    );

  const recItems = scan.candidates.filter((c) => recommended.has(c.id));
  const recEst = selectionEstimate(recItems);
  const selItems = scan.candidates.filter((c) => selection.has(c.id));
  const selEst = selectionEstimate(selItems);
  const lastCleanupReal = history?.cleanups.filter((c) => !c.dryRun).at(-1);
  const cats = Object.entries(scan.totals.byCategory)
    .map(([k, v]) => ({
      name: CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k,
      value: v.allocatedBytes,
      reclaimable: v.reclaimableBytes,
      count: v.count,
    }))
    .sort((a, b) => b.value - a.value);
  const risks = RISKS.map((r) => ({
    risk: r,
    ...(scan.totals.byRisk[r] ?? { count: 0, allocatedBytes: 0, reclaimableBytes: 0 }),
  }));
  const lastCleanup = history?.cleanups.at(-1);
  const hidden = t('overview.hidden');
  const notInPresentation = t('overview.notInPresentation');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="muted text-sm">
          {t('overview.lastScan', { ago: ago(scan.finishedAt) })} · {duration(scan.durationMs)} ·{' '}
          {scanStatusLabel(scan.status)}
        </p>
        <button className="btn" onClick={() => rescan()}>
          {t('overview.rescan')}
        </button>
      </div>
      <LaunchScope />
      {(lateCancel === scan.scanId ||
        scan.warnings.some((w) => w.message.startsWith('Cancel arrived after'))) && (
        <Notice tone="info">{t('overview.lateCancel')}</Notice>
      )}
      {scan.partial && (
        <Notice tone="warning">
          {scan.status === 'cancelled'
            ? t('overview.partialCancelled', { count: scan.warningCount })
            : t('overview.partial', { count: scan.warningCount })}
        </Notice>
      )}
      <section aria-labelledby="figures-h" data-testid="storage-figures">
        <h2 id="figures-h" className="sr-only">
          {t('overview.figures')}
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat
            label={t('overview.discovered')}
            value={bytes(scan.totals.allocatedBytes)}
            hint={t('overview.discoveredHint', { count: scan.totals.candidateCount })}
          />
          <Stat
            label={t('overview.reclaimable')}
            value={bytes(scan.totals.reclaimableBytes)}
            emphasis
            hint={t('overview.reclaimableHint')}
          />
          <Stat
            label={t('overview.selected')}
            value={bytes(selEst.bytes)}
            hint={
              selEst.covered
                ? t('overview.selectedHintNested', { count: selection.size })
                : t('overview.selectedHint', { count: selection.size })
            }
          />
          <Stat
            label={t('overview.movedToTrash')}
            value={bytes(lastCleanupReal?.breakdown.movedToTrashBytes ?? 0)}
            hint={
              lastCleanupReal
                ? t('overview.movedToTrashHint', { ago: ago(lastCleanupReal.finishedAt) })
                : t('overview.noCleanupYet')
            }
          />
          <Stat
            label={t('overview.recovered')}
            value={lastCleanupReal ? measuredLabel(lastCleanupReal.measuredRecoveredBytes) : '—'}
            hint={t('overview.recoveredHint')}
          />
        </div>
      </section>

      <Section
        title={t('overview.recommendedTitle')}
        description={t('overview.recommendedDesc')}
        actions={
          <button
            className="btn btn-primary"
            onClick={() => go('cleanup')}
            disabled={selection.size === 0}
          >
            {t('overview.reviewSelected', { n: selection.size })}
          </button>
        }
      >
        <div data-testid="recommended-summary" className="flex flex-col gap-3">
          <p className="text-sm">
            {recItems.length > 0 ? (
              <>
                {t('overview.recommendedCount', {
                  count: recItems.length,
                  size: bytes(recEst.bytes),
                })}
                {recEst.covered ? ` ${t('overview.nestedOnce', { count: recEst.covered })}` : ''}
                {t('overview.neverOnItsOwn')}
              </>
            ) : (
              t('overview.nothingRecommended')
            )}
          </p>
          <SelectionControls candidates={scan.candidates} />
          {recItems.length > 0 && (
            <table className="data tabular">
              <caption className="sr-only">{t('overview.recommendedItems')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('col.item')}</th>
                  <th scope="col">{t('col.estReclaimable')}</th>
                  <th scope="col">{t('col.whyRecommended')}</th>
                  <th scope="col">{t('col.selection')}</th>
                  <th scope="col">
                    <span className="sr-only">{t('files.reveal')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {recItems.slice(0, 6).map((c) => (
                  <tr key={c.id}>
                    <td className="max-w-[220px] truncate" title={c.displayName}>
                      {c.displayName}
                    </td>
                    <td className="whitespace-nowrap">{bytes(c.sizes.reclaimableBytes)}</td>
                    <td className="muted max-w-[360px] text-xs">
                      {recommendationReason(c.recommendation.reason)}
                    </td>
                    <td>
                      <OriginBadge id={c.id} />
                    </td>
                    <td>
                      <RevealButton path={c.path} name={c.displayName} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {recItems.length > 6 && (
            <button className="linklike text-sm" onClick={() => go('explorer')}>
              {t('overview.seeAll', { n: recItems.length })}
            </button>
          )}
        </div>
      </Section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label={t('overview.diskCapacity')}
          value={hideDisk ? hidden : bytes(disk?.totalBytes)}
          hint={
            hideDisk
              ? notInPresentation
              : disk
                ? t('overview.used', { size: bytes(disk.usedBytes) })
                : t('overview.unavailable')
          }
        />
        <Stat
          label={t('overview.available')}
          value={hideDisk ? hidden : bytes(disk?.freeBytes)}
          hint={hideDisk ? notInPresentation : t('overview.availableHint')}
        />
        <Stat
          label={t('nav.projects')}
          value={scan.projects.length}
          hint={t('overview.projectsHint')}
        />
        <Stat
          label={t('overview.candidates')}
          value={scan.candidates.filter((c) => c.eligible && !c.personalData).length}
          hint={t('overview.reportOnlyCount', {
            n: scan.candidates.filter((c) => !c.eligible && !c.personalData).length,
          })}
        />
        <Stat
          label={t('overview.lastScanLabel')}
          value={ago(scan.finishedAt)}
          hint={when(scan.finishedAt)}
        />
        <Stat
          label={t('overview.duration')}
          value={duration(scan.durationMs)}
          hint={t('overview.foldersVisited', {
            n: scan.stats.directoriesVisited.toLocaleString('en'),
          })}
        />
      </div>

      {scan.totals.personal.count > 0 && (
        <Notice tone="info">
          {t('overview.personalFound', {
            count: scan.totals.personal.count,
            size: bytes(scan.totals.personal.allocatedBytes),
          })}{' '}
          <a href="#/personal" className="underline">
            {t('nav.personal')}
          </a>
          {t('overview.personalPage')}
        </Notice>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Section
          title={t('overview.byCategory')}
          description={t('overview.byCategoryDesc')}
          actions={
            <button
              className="btn"
              onClick={() => setShowTable((v) => !v)}
              aria-pressed={showTable}
            >
              {showTable ? t('overview.showChart') : t('overview.showTable')}
            </button>
          }
        >
          {showTable || cats.length === 0 ? (
            <table className="data tabular">
              <caption className="sr-only">{t('overview.byCategory')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('col.category')}</th>
                  <th scope="col">{t('col.items')}</th>
                  <th scope="col">{t('col.onDisk')}</th>
                  <th scope="col">{t('col.estReclaimable')}</th>
                </tr>
              </thead>
              <tbody>
                {cats.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{c.count}</td>
                    <td>{bytes(c.value)}</td>
                    <td>{bytes(c.reclaimable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div
              style={{ height: Math.max(160, cats.length * 34) }}
              role="img"
              aria-label={t('overview.chartAria', {
                name: cats[0]?.name ?? '',
                size: bytes(cats[0]?.value),
              })}
            >
              <ResponsiveContainer>
                {/* In Arabic the bars grow from the right and the labels sit on the right. */}
                <BarChart
                  data={cats}
                  layout="vertical"
                  margin={
                    rtl
                      ? { left: 56, right: 8, top: 4, bottom: 4 }
                      : { left: 8, right: 56, top: 4, bottom: 4 }
                  }
                  barCategoryGap={2}
                >
                  <CartesianGrid horizontal={false} stroke="var(--hair)" />
                  <XAxis
                    type="number"
                    reversed={rtl}
                    tickFormatter={(v) => bytes(v, 0)}
                    stroke="var(--axis)"
                    tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={150}
                    orientation={rtl ? 'right' : 'left'}
                    stroke="var(--axis)"
                    tick={{ fill: 'var(--ink-2)', fontSize: 12, textAnchor: 'end' }}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-2)' }}
                    contentStyle={{
                      background: 'var(--surface)',
                      border: '1px solid var(--hair)',
                      color: 'var(--ink)',
                      borderRadius: 8,
                    }}
                    formatter={(v, _n, item) => [
                      t('overview.chartTooltip', {
                        size: bytes(Number(v)),
                        reclaimable: bytes((item.payload as { reclaimable: number }).reclaimable),
                      }),
                      '',
                    ]}
                  />
                  <Bar
                    dataKey="value"
                    fill="var(--series-1)"
                    radius={rtl ? [4, 0, 0, 4] : [0, 4, 4, 0]}
                    isAnimationActive={false}
                    label={{
                      position: rtl ? 'left' : 'right',
                      fill: 'var(--ink-2)',
                      fontSize: 11,
                      formatter: (v: unknown) => bytes(Number(v), 0),
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>

        <Section title={t('overview.riskTitle')} description={t('overview.riskDesc')}>
          <ul className="flex flex-col gap-3">
            {risks.map((r) => {
              const max = Math.max(1, ...risks.map((x) => x.allocatedBytes));
              return (
                <li
                  key={r.risk}
                  className="grid grid-cols-[110px_1fr_90px] items-center gap-3 text-sm"
                >
                  <RiskBadge risk={r.risk as RiskLevel} />
                  <div
                    className="h-3 rounded"
                    style={{ background: 'var(--surface-2)' }}
                    aria-hidden="true"
                  >
                    <div
                      className="h-3 rounded"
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
        </Section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Section
          title={t('overview.largest')}
          actions={
            <button className="btn" onClick={() => go('explorer')}>
              {t('overview.openExplorer')}
            </button>
          }
        >
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">{t('col.item')}</th>
                <th scope="col">{t('col.size')}</th>
                <th scope="col">{t('col.risk')}</th>
              </tr>
            </thead>
            <tbody>
              {scan.candidates
                .filter((c) => !c.personalData)
                .slice(0, 8)
                .map((c) => (
                  <tr key={c.id}>
                    <td className="max-w-[260px] truncate" title={c.displayName}>
                      {c.displayName}
                    </td>
                    <td className="whitespace-nowrap">{sizeLabel(c)}</td>
                    <td>
                      <RiskBadge risk={c.risk} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Section>
        <Section
          title={t('overview.recentActivity')}
          actions={
            <button className="btn" onClick={() => go('history')}>
              {t('nav.history')}
            </button>
          }
        >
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
                {lastCleanup.skipped ? t('overview.skippedSuffix', { n: lastCleanup.skipped }) : ''}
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
        </Section>
      </div>

      <Section title={t('overview.howMeasured')}>
        <dl className="grid gap-3 text-sm md:grid-cols-4">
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
      </Section>
    </div>
  );
}
