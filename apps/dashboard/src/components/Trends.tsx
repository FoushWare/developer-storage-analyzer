import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ScanHistoryEntry } from '@dsa/contracts';
import { scanTrends } from '@dsa/contracts/trends';
import { bytes, CATEGORY_LABELS, when } from '../format';
import { signedBytes } from './ScanCompare';

const RANGES = [
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
  { label: 'All', days: null },
] as const;

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function TrendsPanel({
  scans,
  retentionDays,
}: {
  scans: readonly ScanHistoryEntry[];
  retentionDays: number | null;
}) {
  const [range, setRange] = useState<number | null>(30);
  const [table, setTable] = useState(false);
  const t = useMemo(() => scanTrends(scans, { now: Date.now(), days: range }), [scans, range]);
  const label = (k: string) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k;
  const data = t.points.map((p) => ({ ...p, date: shortDate(p.startedAt) }));
  const s = t.summary;

  return (
    <div className="flex flex-col gap-3" data-testid="trends">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Time range" className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.label}
              className={`btn ${range === r.days ? 'btn-primary' : ''}`}
              aria-pressed={range === r.days}
              onClick={() => setRange(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
        {t.points.length > 0 && (
          <button className="btn ms-auto" onClick={() => setTable((v) => !v)}>
            {table ? 'Show chart' : 'Show table'}
          </button>
        )}
      </div>

      {t.points.length < 2 ? (
        <p className="muted text-sm">
          Not enough scans in this range yet. Trends appear after two completed scans; each scan you
          run adds a point.
        </p>
      ) : table ? (
        <table className="data tabular" aria-label="Scan sizes over time">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">On disk</th>
              <th scope="col">Est. reclaimable</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {[...t.points].reverse().map((p) => (
              <tr key={p.scanId}>
                <td className="whitespace-nowrap">{when(p.startedAt)}</td>
                <td>{bytes(p.allocatedBytes)}</td>
                <td>{bytes(p.reclaimableBytes)}</td>
                <td className="muted text-xs">
                  {[p.partial && 'partial', p.scopeChanged && 'different folders']
                    .filter(Boolean)
                    .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div
          style={{ height: 220 }}
          role="img"
          aria-label={`Line chart of on-disk and reclaimable size over ${t.points.length} scans. Latest: ${bytes(t.points.at(-1)!.allocatedBytes)} on disk. Use "Show table" for all values.`}
        >
          <ResponsiveContainer>
            <LineChart data={data} margin={{ left: 8, right: 16, top: 8, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--hair)" />
              <XAxis
                dataKey="date"
                stroke="var(--axis)"
                tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                minTickGap={16}
              />
              <YAxis
                tickFormatter={(v) => bytes(v, 0)}
                stroke="var(--axis)"
                tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                width={64}
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--surface)',
                  border: '1px solid var(--hair)',
                  color: 'var(--ink)',
                  borderRadius: 8,
                }}
                labelFormatter={(_l, items) =>
                  items?.[0] ? when((items[0].payload as { startedAt: string }).startedAt) : ''
                }
                formatter={(v, name) => [bytes(Number(v)), name]}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: 'var(--ink-2)' }} />
              <Line
                type="monotone"
                dataKey="allocatedBytes"
                name="On disk"
                stroke="var(--series-1)"
                strokeWidth={2}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="reclaimableBytes"
                name="Est. reclaimable"
                stroke="var(--cat-2)"
                strokeWidth={2}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {s && (
        <div className="text-sm" data-testid="trend-summary">
          <p>
            Over {s.days < 1 ? 'less than a day' : `${Math.round(s.days)} days`}: on disk{' '}
            <strong>{signedBytes(s.allocatedDelta)}</strong>, est. reclaimable{' '}
            <strong>{signedBytes(s.reclaimableDelta)}</strong>
            {s.allocatedPerDay !== null && (
              <> (about {signedBytes(Math.round(s.allocatedPerDay))} a day)</>
            )}
            .
          </p>
          {s.categories.some((c) => c.deltaBytes > 0) && (
            <p className="mt-1">
              Growing most:{' '}
              {s.categories
                .filter((c) => c.deltaBytes > 0)
                .slice(0, 3)
                .map((c) => `${label(c.category)} ${signedBytes(c.deltaBytes)}`)
                .join(' · ')}
            </p>
          )}
        </div>
      )}
      <p className="muted text-xs">
        Sizes are scan-time estimates. The summary uses complete scans of the same folders as the
        latest scan
        {t.excluded.partial + t.excluded.otherFolders > 0 &&
          ` (${[
            t.excluded.partial && `${t.excluded.partial} partial`,
            t.excluded.otherFolders && `${t.excluded.otherFolders} of other folders`,
          ]
            .filter(Boolean)
            .join(', ')} left out)`}
        . History stays on this computer
        {retentionDays !== null && ` for ${retentionDays} days`};{' '}
        <a href="#/settings" className="underline">
          change in Settings
        </a>
        .
      </p>
    </div>
  );
}
