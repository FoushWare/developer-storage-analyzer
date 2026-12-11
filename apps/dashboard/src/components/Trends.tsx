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
import { currentLocale, intlLocale, useI18n, type MessageKey } from '../i18n';

const RANGES: ReadonlyArray<{ label: MessageKey; days: number | null }> = [
  { label: 'trends.days7', days: 7 },
  { label: 'trends.days30', days: 30 },
  { label: 'trends.days90', days: 90 },
  { label: 'common.all', days: null },
];

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(intlLocale(currentLocale()), {
    month: 'short',
    day: 'numeric',
  });

export function TrendsPanel({
  scans,
  retentionDays,
}: {
  scans: readonly ScanHistoryEntry[];
  retentionDays: number | null;
}) {
  const [range, setRange] = useState<number | null>(30);
  const [table, setTable] = useState(false);
  const { t: tr, dir, locale } = useI18n();
  const rtl = dir === 'rtl';
  const t = useMemo(() => scanTrends(scans, { now: Date.now(), days: range }), [scans, range]);
  const label = (k: string) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k;
  const data = useMemo(
    () => t.points.map((p) => ({ ...p, date: shortDate(p.startedAt) })),
    [t, locale],
  );
  const s = t.summary;

  return (
    <div className="flex flex-col gap-3" data-testid="trends">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label={tr('trends.range')} className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.label}
              className={`btn ${range === r.days ? 'btn-primary' : ''}`}
              aria-pressed={range === r.days}
              onClick={() => setRange(r.days)}
            >
              {tr(r.label)}
            </button>
          ))}
        </div>
        {t.points.length > 0 && (
          <button className="btn ms-auto" onClick={() => setTable((v) => !v)}>
            {table ? tr('overview.showChart') : tr('overview.showTable')}
          </button>
        )}
      </div>

      {t.points.length < 2 ? (
        <p className="muted text-sm">{tr('trends.notEnough')}</p>
      ) : table ? (
        <table className="data tabular" aria-label={tr('trends.tableLabel')}>
          <thead>
            <tr>
              <th scope="col">{tr('history.when')}</th>
              <th scope="col">{tr('col.onDisk')}</th>
              <th scope="col">{tr('col.estReclaimable')}</th>
              <th scope="col">{tr('col.note')}</th>
            </tr>
          </thead>
          <tbody>
            {[...t.points].reverse().map((p) => (
              <tr key={p.scanId}>
                <td className="whitespace-nowrap">{when(p.startedAt)}</td>
                <td>{bytes(p.allocatedBytes)}</td>
                <td>{bytes(p.reclaimableBytes)}</td>
                <td className="muted text-xs">
                  {[p.partial && tr('status.partial'), p.scopeChanged && tr('trends.otherFolders')]
                    .filter(Boolean)
                    .join(tr('common.listSep'))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div
          style={{ height: 220 }}
          role="img"
          aria-label={tr('trends.chartAria', {
            n: t.points.length,
            size: bytes(t.points.at(-1)!.allocatedBytes),
          })}
        >
          <ResponsiveContainer>
            <LineChart
              data={data}
              margin={
                rtl
                  ? { left: 16, right: 8, top: 8, bottom: 4 }
                  : { left: 8, right: 16, top: 8, bottom: 4 }
              }
            >
              <CartesianGrid vertical={false} stroke="var(--hair)" />
              <XAxis
                dataKey="date"
                reversed={rtl}
                stroke="var(--axis)"
                tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                minTickGap={16}
              />
              <YAxis
                tickFormatter={(v) => bytes(v, 0)}
                orientation={rtl ? 'right' : 'left'}
                stroke="var(--axis)"
                tick={{ fill: 'var(--ink-2)', fontSize: 11, textAnchor: 'end' }}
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
                name={tr('col.onDisk')}
                stroke="var(--series-1)"
                strokeWidth={2}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="reclaimableBytes"
                name={tr('col.estReclaimable')}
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
            {tr('trends.summary', {
              period:
                s.days < 1
                  ? tr('trends.lessThanDay')
                  : tr('trends.nDays', { count: Math.round(s.days) }),
              disk: signedBytes(s.allocatedDelta),
              reclaimable: signedBytes(s.reclaimableDelta),
            })}
            {s.allocatedPerDay !== null &&
              ` ${tr('trends.perDay', { size: signedBytes(Math.round(s.allocatedPerDay)) })}`}
            .
          </p>
          {s.categories.some((c) => c.deltaBytes > 0) && (
            <p className="mt-1">
              {tr('trends.growingMost')}{' '}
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
        {tr('trends.note')}
        {t.excluded.partial + t.excluded.otherFolders > 0 &&
          ` ${tr('trends.leftOut', {
            list: [
              t.excluded.partial && tr('trends.nPartial', { n: t.excluded.partial }),
              t.excluded.otherFolders && tr('trends.nOther', { n: t.excluded.otherFolders }),
            ]
              .filter(Boolean)
              .join(tr('common.listSep')),
          })}`}
        {tr('trends.historyStays')}
        {retentionDays !== null && ` ${tr('trends.forDays', { n: retentionDays })}`};{' '}
        <a href="#/settings" className="underline">
          {tr('trends.changeInSettings')}
        </a>
        .
      </p>
    </div>
  );
}
