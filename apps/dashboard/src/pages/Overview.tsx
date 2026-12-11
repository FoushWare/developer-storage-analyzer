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
import { useState } from 'react';

/** What the launch scan covers, said plainly before and while it runs. */
function LaunchScope() {
  const { launch, settings } = useStore();
  const dp = useDisplayPath();
  if (!launch) return null;
  const roots = launch.roots.map((r) => dp(r));
  return (
    <p className="muted text-xs" data-testid="launch-scope">
      {launch.state === 'disabled'
        ? 'Automatic scan on launch is off. '
        : 'Scanned automatically when the dashboard opened: '}
      {roots.length ? `project folders ${roots.join(', ')}` : 'no project folders found'}, plus the
      standard developer cache locations. Excluded folders
      {settings?.exclusions.length ? ` (${settings.exclusions.length})` : ''} and disabled scanners
      are skipped, and personal-file scanners never run automatically. Read-only: nothing is cleaned
      without your review.{' '}
      <a href="#/settings" className="underline">
        Change in Settings
      </a>
    </p>
  );
}

export function Overview({ go }: { go: (page: string) => void }) {
  const { scan, lateCancel, disk, history, live, launch, rescan, selection, recommended, session } =
    useStore();
  // Presentation preset: the disk tiles would show the real volume next to fixture data.
  const hideDisk = Boolean(session?.presentation);
  const [showTable, setShowTable] = useState(false);

  if (live)
    return (
      <div className="flex flex-col gap-4">
        <Section
          title={scan ? 'Rescanning your developer storage…' : 'Scanning your developer storage…'}
          description="Results appear below as soon as the scan finishes."
        >
          <LiveScanPanel />
          <div className="mt-3">
            <LaunchScope />
          </div>
        </Section>
        {scan && (
          <p className="muted text-sm">
            Previous results from {ago(scan.finishedAt)} are still available in Explorer and
            Projects until this scan finishes.
          </p>
        )}
      </div>
    );

  if (!scan)
    return (
      <Empty
        title={launch?.state === 'disabled' ? 'Automatic scan is off' : 'No scan yet'}
        action={
          <button className="btn btn-primary mt-2" onClick={() => rescan()}>
            Scan now
          </button>
        }
      >
        Scans are read-only. Nothing is deleted until you review and approve a cleanup plan.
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="muted text-sm">
          Last scan {ago(scan.finishedAt)} · {duration(scan.durationMs)} ·{' '}
          {scan.status === 'completed' ? 'completed' : scan.status}
        </p>
        <button className="btn" onClick={() => rescan()}>
          Rescan
        </button>
      </div>
      <LaunchScope />
      {(lateCancel === scan.scanId ||
        scan.warnings.some((w) => w.message.startsWith('Cancel arrived after'))) && (
        <Notice tone="info">
          Cancel arrived after the scan had finished, so it was not applied. These results are
          complete.
        </Notice>
      )}
      {scan.partial && (
        <Notice tone="warning">
          This scan is {scan.status === 'cancelled' ? 'incomplete (cancelled)' : 'partial'}:{' '}
          {scan.warningCount} warning(s), e.g. folders that could not be read. Totals only include
          what was measured.
        </Notice>
      )}
      <section aria-labelledby="figures-h" data-testid="storage-figures">
        <h2 id="figures-h" className="sr-only">
          Storage figures
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat
            label="1 · Storage discovered"
            value={bytes(scan.totals.allocatedBytes)}
            hint={`${scan.totals.candidateCount} items found on disk. Not freed space.`}
          />
          <Stat
            label="2 · Estimated reclaimable"
            value={bytes(scan.totals.reclaimableBytes)}
            emphasis
            hint="Eligible items, hard links excluded. An estimate."
          />
          <Stat
            label="3 · Selected for review"
            value={bytes(selEst.bytes)}
            hint={`${selection.size} item(s), estimate${selEst.covered ? '; nested items counted once' : ''}. Nothing runs until you approve.`}
          />
          <Stat
            label="4 · Moved to Trash"
            value={bytes(lastCleanupReal?.breakdown.movedToTrashBytes ?? 0)}
            hint={
              lastCleanupReal
                ? `Last cleanup ${ago(lastCleanupReal.finishedAt)}. Not freed until the Trash is emptied.`
                : 'No cleanup yet.'
            }
          />
          <Stat
            label="5 · Space actually recovered"
            value={lastCleanupReal ? measuredLabel(lastCleanupReal.measuredRecoveredBytes) : '—'}
            hint="Measured free-space change after the last cleanup. Other apps affect it."
          />
        </div>
      </section>

      <Section
        title="Recommended cleanup"
        description="Only verified low-risk items that tools can regenerate and that go to the Trash. Medium, high, protected and personal items and tool clean commands are never recommended."
        actions={
          <button
            className="btn btn-primary"
            onClick={() => go('cleanup')}
            disabled={selection.size === 0}
          >
            Review {selection.size} selected
          </button>
        }
      >
        <div data-testid="recommended-summary" className="flex flex-col gap-3">
          <p className="text-sm">
            {recItems.length > 0 ? (
              <>
                <strong>{recItems.length}</strong> recommended item(s), about{' '}
                <strong>{bytes(recEst.bytes)}</strong> estimated
                {recEst.covered ? ` (${recEst.covered} nested item(s) counted once)` : ''}. Cleanup
                never starts on its own: you review the plan, can dry-run it, and confirm.
              </>
            ) : (
              'Nothing is recommended in this scan. You can still choose items yourself in Explorer.'
            )}
          </p>
          <SelectionControls candidates={scan.candidates} />
          {recItems.length > 0 && (
            <table className="data tabular">
              <caption className="sr-only">Recommended items</caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Est. reclaimable</th>
                  <th scope="col">Why recommended</th>
                  <th scope="col">Selection</th>
                  <th scope="col">
                    <span className="sr-only">Reveal</span>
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
                    <td className="muted max-w-[360px] text-xs">{c.recommendation.reason}</td>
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
              See all {recItems.length} in Explorer
            </button>
          )}
        </div>
      </Section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Disk capacity"
          value={hideDisk ? 'Hidden' : bytes(disk?.totalBytes)}
          hint={
            hideDisk
              ? 'Not shown in presentation mode'
              : disk
                ? `${bytes(disk.usedBytes)} used`
                : 'unavailable'
          }
        />
        <Stat
          label="Available"
          value={hideDisk ? 'Hidden' : bytes(disk?.freeBytes)}
          hint={hideDisk ? 'Not shown in presentation mode' : 'Free space reported by the volume'}
        />
        <Stat label="Projects" value={scan.projects.length} hint="Detected from marker files" />
        <Stat
          label="Cleanup candidates"
          value={scan.candidates.filter((c) => c.eligible && !c.personalData).length}
          hint={`${scan.candidates.filter((c) => !c.eligible && !c.personalData).length} report-only/protected`}
        />
        <Stat label="Last scan" value={ago(scan.finishedAt)} hint={when(scan.finishedAt)} />
        <Stat
          label="Scan duration"
          value={duration(scan.durationMs)}
          hint={`${scan.stats.directoriesVisited.toLocaleString()} folders visited`}
        />
      </div>

      {scan.totals.personal.count > 0 && (
        <Notice tone="info">
          {scan.totals.personal.count} personal item(s) (
          {bytes(scan.totals.personal.allocatedBytes)}) were found by opt-in scanners. They are not
          part of these totals and are reviewed separately on the{' '}
          <a href="#/personal" className="underline">
            Personal files
          </a>{' '}
          page.
        </Notice>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Section
          title="Storage by category"
          description="Allocated size on disk per category"
          actions={
            <button
              className="btn"
              onClick={() => setShowTable((v) => !v)}
              aria-pressed={showTable}
            >
              {showTable ? 'Show chart' : 'Show table'}
            </button>
          }
        >
          {showTable || cats.length === 0 ? (
            <table className="data tabular">
              <caption className="sr-only">Storage by category</caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Items</th>
                  <th scope="col">On disk</th>
                  <th scope="col">Est. reclaimable</th>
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
              aria-label={`Bar chart of storage by category. Largest: ${cats[0]?.name} ${bytes(cats[0]?.value)}. Use "Show table" for all values.`}
            >
              <ResponsiveContainer>
                <BarChart
                  data={cats}
                  layout="vertical"
                  margin={{ left: 8, right: 56, top: 4, bottom: 4 }}
                  barCategoryGap={2}
                >
                  <CartesianGrid horizontal={false} stroke="var(--hair)" />
                  <XAxis
                    type="number"
                    tickFormatter={(v) => bytes(v, 0)}
                    stroke="var(--axis)"
                    tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={150}
                    stroke="var(--axis)"
                    tick={{ fill: 'var(--ink-2)', fontSize: 12 }}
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
                      `${bytes(Number(v))} on disk · ${bytes((item.payload as { reclaimable: number }).reclaimable)} reclaimable`,
                      '',
                    ]}
                  />
                  <Bar
                    dataKey="value"
                    fill="var(--series-1)"
                    radius={[0, 4, 4, 0]}
                    isAnimationActive={false}
                    label={{
                      position: 'right',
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

        <Section
          title="Cleanup risk distribution"
          description="Allocated size by risk level (icon + label, never colour alone)"
        >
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
                  <span className="tabular text-right">
                    {bytes(r.allocatedBytes)} <span className="muted">({r.count})</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="muted mt-3 text-xs">
            Only low-risk items are ever recommended. Protected items cannot be selected.
          </p>
        </Section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Section
          title="Largest storage consumers"
          actions={
            <button className="btn" onClick={() => go('explorer')}>
              Open explorer
            </button>
          }
        >
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Size</th>
                <th scope="col">Risk</th>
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
          title="Recent cleanup activity"
          actions={
            <button className="btn" onClick={() => go('history')}>
              History
            </button>
          }
        >
          {lastCleanup ? (
            <div className="flex flex-col gap-2 text-sm">
              <div>
                <strong>{lastCleanup.dryRun ? 'Dry run' : lastCleanup.status}</strong>{' '}
                {ago(lastCleanup.finishedAt)} — {lastCleanup.succeeded} of {lastCleanup.actionCount}{' '}
                actions succeeded
                {lastCleanup.failed ? `, ${lastCleanup.failed} failed` : ''}
                {lastCleanup.skipped ? `, ${lastCleanup.skipped} skipped` : ''}.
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
            <p className="muted text-sm">No cleanups yet.</p>
          )}
        </Section>
      </div>

      <Section title="How sizes are measured">
        <dl className="grid gap-3 text-sm md:grid-cols-4">
          <div>
            <dt className="font-semibold">
              Logical size
              <Tip text="Sum of file sizes as reported by the filesystem (st_size)." />
            </dt>
            <dd className="muted">Apparent size of the files.</dd>
          </div>
          <div>
            <dt className="font-semibold">
              On disk (allocated)
              <Tip text="Blocks actually allocated; each hard-linked file is counted once per scan." />
            </dt>
            <dd className="muted">Real disk blocks used; sparse files are smaller.</dd>
          </div>
          <div>
            <dt className="font-semibold">
              Estimated reclaimable
              <Tip text="Allocated blocks of files with a single link that this tool could remove." />
            </dt>
            <dd className="muted">What cleanup should free. An estimate.</dd>
          </div>
          <div>
            <dt className="font-semibold">
              Measured recovery
              <Tip text="Change in free disk space before and after a cleanup." />
            </dt>
            <dd className="muted">Affected by Trash, APFS snapshots and other apps.</dd>
          </div>
        </dl>
      </Section>
    </div>
  );
}
