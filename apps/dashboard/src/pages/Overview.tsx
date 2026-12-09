import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { RiskLevel } from '@dsa/contracts';
import { RecoveryBreakdown } from '../components/Recovery';
import { useStore } from '../store';
import { ago, bytes, CATEGORY_LABELS, duration, RISKS, sizeLabel, when } from '../format';
import { Empty, Notice, RiskBadge, riskColor, Section, Stat, Tip } from '../components/ui';
import { useState } from 'react';

export function Overview({ go }: { go: (page: string) => void }) {
  const { scan, disk, history, live } = useStore();
  const [showTable, setShowTable] = useState(false);
  if (!scan && !live)
    return (
      <Empty
        title="No scan yet"
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            Start a scan
          </button>
        }
      >
        Scans are read-only. Nothing is deleted until you review and approve a cleanup plan.
      </Empty>
    );
  if (!scan)
    return <Empty title="Scan in progress">Results will appear here when the scan finishes.</Empty>;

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
      {scan.partial && (
        <Notice tone="warning">
          This scan is {scan.status === 'cancelled' ? 'incomplete (cancelled)' : 'partial'}:{' '}
          {scan.warningCount} warning(s), e.g. folders that could not be read. Totals only include
          what was measured.
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Disk capacity"
          value={bytes(disk?.totalBytes)}
          hint={disk ? `${bytes(disk.usedBytes)} used` : 'unavailable'}
        />
        <Stat
          label="Available"
          value={bytes(disk?.freeBytes)}
          hint="Free space reported by the volume"
        />
        <Stat
          label="Estimated reclaimable"
          value={bytes(scan.totals.reclaimableBytes)}
          emphasis
          hint="Eligible items, hard links excluded — an estimate"
        />
        <Stat
          label="Developer storage found"
          value={bytes(scan.totals.allocatedBytes)}
          hint={`${scan.totals.candidateCount} items · logical ${bytes(scan.totals.logicalBytes)}`}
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
            High-risk items are never preselected. Protected items cannot be selected.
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
