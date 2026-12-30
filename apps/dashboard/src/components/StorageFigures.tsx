import { outermostOnly, savingsSummary } from '@dsa/contracts/selection';
import { cleanupMetrics, openExplorer } from '../storageModel';
import { storageAccounting, type ScanResult, type StorageGroup } from '@dsa/contracts';
import type { MessageKey } from '../i18n';
import { useMemo } from 'react';
import { useStore } from '../store';
import { ago, bytes } from '../format';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { Kpi } from './ui';
import { measuredLabel } from './Recovery';
import { StorageCoverage } from './StorageCoverage';

/**
 * Storage overview figures (#101, redesigned). Numbers that are never mixed up:
 * capacity, used and available come from the volume; discovered, estimated reclaimable
 * and selected from the latest scan; recovered is measured after a real cleanup.
 * The bar shows what the scan discovered inside the used space; the rest of the used
 * space is labelled "not analysed", never presented as analysed storage.
 */
export function StorageFigures({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const { disk, session } = useStore();
  const t = useT();
  const hideDisk = Boolean(session?.presentation);
  const items = outermostOnly(scan.candidates);
  const sum = (l: typeof items) => l.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const dev = sum(items.filter((c) => !c.personalData));
  const personal = sum(items.filter((c) => c.personalData));
  const d = !hideDisk && disk ? disk : null;
  // Items can live on other volumes (external media locations): never draw more than used.
  const used = d?.usedBytes ?? 0;
  const devShown = d ? Math.min(dev, used) : 0;
  const personalShown = d ? Math.min(personal, Math.max(0, used - devShown)) : 0;
  const other = d ? Math.max(0, used - devShown - personalShown) : 0;
  const pct = (n: number) => (d && d.totalBytes ? (n / d.totalBytes) * 100 : 0);
  const usedPct = d ? Math.round((d.usedBytes / Math.max(1, d.totalBytes)) * 100) : null;
  // Deep and full disk scans: the bar shows what was measured by storage group, then the
  // used space this scan could not attribute (never presented as a category).
  const acct = useMemo(() => storageAccounting({ ...scan, disk: d ?? scan.disk }), [scan, d]);
  const groups = acct.inventoried
    ? GROUPS.map((g) => ({ ...g, size: acct.byGroup[g.id] })).filter((g) => g.size > 0)
    : null;
  let left = used;
  const shown = (groups ?? []).map((g) => {
    const w = Math.min(g.size, Math.max(0, left));
    left -= w;
    return { ...g, w };
  });
  const unresolved = d ? Math.max(0, left) : 0;

  return (
    <section aria-labelledby="figures-h" data-testid="storage-figures" className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-4">
        <span
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl"
          style={{ background: 'var(--surface-3)', color: 'var(--ink-2)' }}
          aria-hidden="true"
        >
          <Icon name="disk" size={26} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="figures-h" className="t-section">
            {t('figures.volume')}
          </h2>
          <p className="muted tabular text-sm">
            {d
              ? t('figures.diskLine', {
                  used: bytes(d.usedBytes),
                  total: bytes(d.totalBytes),
                  pct: usedPct ?? 0,
                })
              : hideDisk
                ? t('overview.notInPresentation')
                : t('overview.unavailable')}
          </p>
        </div>
        {usedPct !== null && (
          <div className="text-end">
            <div
              className="tabular text-3xl font-bold leading-none"
              style={{
                color:
                  usedPct >= 90
                    ? 'var(--critical-ink)'
                    : usedPct >= 75
                      ? 'var(--warning-ink)'
                      : 'var(--ink)',
              }}
            >
              {usedPct}%
            </div>
            <div className="muted mt-1 text-xs">{t('figures.diskUsed')}</div>
          </div>
        )}
      </div>

      {d && groups && (
        <>
          <div
            className="meter mt-4"
            style={{ height: 14 }}
            role="img"
            aria-label={[
              ...shown.map((g) => t(g.key, { size: bytes(g.size) })),
              t('figures.keyUnresolved', { size: bytes(unresolved) }),
              t('figures.keyFree', { size: bytes(d.freeBytes) }),
            ].join(', ')}
            data-testid="disk-bar"
            data-mode="inventory"
          >
            {shown.map((g) => (
              <span
                key={g.id}
                style={{ width: `${pct(g.w)}%`, minWidth: g.size > 0 ? 4 : 0, background: g.color }}
              />
            ))}
            <span className="bar-unanalysed" style={{ width: `${pct(unresolved)}%` }} />
          </div>
          <ul className="muted mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {shown.map((g) => (
              <Key key={g.id} color={g.color} label={t(g.key, { size: bytes(g.size) })} />
            ))}
            <Key unanalysed label={t('figures.keyUnresolved', { size: bytes(unresolved) })} />
            <Key
              color="var(--surface-3)"
              label={t('figures.keyFree', { size: bytes(d.freeBytes) })}
            />
          </ul>
        </>
      )}
      {d && !groups && (
        <>
          <div
            className="meter mt-4"
            style={{ height: 14 }}
            role="img"
            aria-label={t('figures.barAria', {
              dev: bytes(dev),
              personal: bytes(personal),
              other: bytes(other),
              free: bytes(d.freeBytes),
            })}
            data-testid="disk-bar"
          >
            {/* Small but non-zero parts keep a visible sliver (6 px) so they never vanish. */}
            <span
              style={{
                width: `${pct(devShown)}%`,
                minWidth: dev > 0 ? 6 : 0,
                background: 'var(--accent)',
              }}
            />
            <span
              style={{
                width: `${pct(personalShown)}%`,
                minWidth: personal > 0 ? 6 : 0,
                background: 'var(--cat-personal)',
              }}
            />
            <span className="bar-unanalysed" style={{ width: `${pct(other)}%` }} />
          </div>
          <ul className="muted mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <Key color="var(--accent)" label={t('figures.keyDeveloper', { size: bytes(dev) })} />
            <Key
              color="var(--cat-personal)"
              label={t('figures.keyPersonal', { size: bytes(personal) })}
            />
            <Key unanalysed label={t('figures.keyOther', { size: bytes(other) })} />
            <Key
              color="var(--surface-3)"
              label={t('figures.keyFree', { size: bytes(d.freeBytes) })}
            />
          </ul>
        </>
      )}
      <StorageCoverage scan={scan} go={go} />
    </section>
  );
}

export const GROUPS: Array<{ id: StorageGroup; key: MessageKey; color: string }> = [
  { id: 'developer', key: 'figures.keyDeveloper', color: 'var(--accent)' },
  { id: 'media', key: 'figures.keyMedia', color: 'var(--cat-personal)' },
  { id: 'personal', key: 'figures.keyPersonal', color: 'var(--cat-3)' },
  { id: 'applications', key: 'figures.keyApps', color: 'var(--cat-2)' },
  { id: 'system', key: 'figures.keySystem', color: 'var(--cat-6)' },
  { id: 'other', key: 'figures.keyOtherFiles', color: 'var(--cat-other)' },
];

/**
 * Three figures under the disk card: what is free, what the scan analysed, and what could
 * be recovered (an estimate). Selected storage lives in the cleanup bar; measured recovered
 * storage in Cleanup and History; media and personal storage in the storage map.
 */
export function StorageKpis({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const { disk, session, recommended } = useStore();
  const t = useT();
  const d = !session?.presentation && disk ? disk : null;
  const acct = useMemo(() => storageAccounting({ ...scan, disk: d ?? scan.disk }), [scan, d]);
  const items = outermostOnly(scan.candidates);
  // Deep scans: everything measured (inventory); targeted scans: the items found.
  const analysed = acct.inventoried
    ? acct.discoveredBytes
    : items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const ratio = d ? acct.discoveryRatio : null;
  // One rule for both figures: the recommended part is always inside potential savings.
  const savings = savingsSummary(scan.candidates, (c) => recommended.has(c.id));
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-testid="kpis">
      <Kpi
        icon="disk"
        tone="neutral"
        label={t('overview.available')}
        value={d ? bytes(d.freeBytes) : '—'}
        hint={d ? t('kpi.ofCapacity', { total: bytes(d.totalBytes) }) : undefined}
        testId="kpi-available"
      />
      <Kpi
        icon="layers"
        label={t('kpi.analyzed')}
        value={bytes(analysed)}
        testId="kpi-discovered"
        onClick={() => openExplorer(go, { scope: acct.inventoried ? 'all' : 'candidates' })}
        actionLabel={t('kpi.analyzedOpen', { size: bytes(analysed) })}
        hint={
          ratio !== null
            ? t('kpi.analyzedOfUsed', {
                pct: ratio < 0.1 ? Math.round(ratio * 1000) / 10 : Math.round(ratio * 100),
              })
            : acct.inventoried
              ? t('cov.files', { count: (acct.discoveredFiles ?? 0).toLocaleString() })
              : t('kpi.analyzedQuick')
        }
      />
      <Kpi
        icon="sparkle"
        tone="good"
        label={t('kpi.savings')}
        value={bytes(savings.potential.bytes)}
        hint={
          savings.recommended.bytes > 0
            ? t('kpi.savingsHint', { size: bytes(savings.recommended.bytes) })
            : t('kpi.savingsEstimate')
        }
        testId="kpi-reclaimable"
        onClick={() => openExplorer(go, { scope: 'candidates', opportunities: true })}
        actionLabel={t('kpi.savingsOpen', { size: bytes(savings.potential.bytes) })}
      />
    </div>
  );
}

function Key({
  color,
  label,
  unanalysed,
}: {
  color?: string;
  label: string;
  unanalysed?: boolean;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`inline-block h-2.5 w-2.5 rounded-full ${unanalysed ? 'bar-unanalysed' : ''}`}
        style={color ? { background: color, outline: '1px solid var(--hair)' } : undefined}
      />
      {label}
    </li>
  );
}

/**
 * The cleanup figures in one quiet row under the KPIs, each opening what it is made of:
 * Recommended (the low-risk part of Potential savings), Selected (the current selection),
 * Recovered (measured after the last real cleanup, in History) and the Trash.
 */
export function CleanupMetricsStrip({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const { recommended, selection, history } = useStore();
  const t = useT();
  const m = useMemo(
    () => cleanupMetrics(scan, recommended, selection, history),
    [scan, recommended, selection, history],
  );
  const rec = m.recovered;
  const items: Array<{
    id: string;
    icon: Parameters<typeof Icon>[0]['name'];
    label: string;
    value: string;
    hint: string;
    onClick: () => void;
  }> = [
    {
      id: 'recommended',
      icon: 'shield',
      label: t('metric.recommended'),
      value: bytes(m.recommended.bytes),
      hint: t('metric.recommendedHint', { count: m.recommended.count }),
      onClick: () => openExplorer(go, { scope: 'candidates', recommendedOnly: true }),
    },
    {
      id: 'selected',
      icon: 'check',
      label: t('metric.selected'),
      value: bytes(m.selected.bytes),
      hint:
        m.selected.count > 0
          ? t('metric.selectedHint', { count: m.selected.count })
          : t('metric.selectedNone'),
      onClick: () => go('cleanup'),
    },
    {
      id: 'recovered',
      icon: 'history',
      label: t('metric.recovered'),
      value: rec ? measuredLabel(rec.measuredBytes) : '—',
      hint: rec
        ? rec.movedToTrashBytes > 0
          ? t('metric.recoveredTrash', { size: bytes(rec.movedToTrashBytes), ago: ago(rec.at) })
          : t('metric.recoveredAt', { ago: ago(rec.at) })
        : t('metric.recoveredNone'),
      onClick: () => go('history'),
    },
    {
      id: 'trash',
      icon: 'trash',
      label: t('capacity.atScan'),
      value: m.trashBytes === null ? '—' : bytes(m.trashBytes),
      hint: m.trashBytes === null ? t('scan.fig.trashUnknown') : t('scan.fig.trashHint'),
      onClick: () => openExplorer(go, { scope: 'trash' }),
    },
  ];
  return (
    <nav
      aria-label={t('metric.label')}
      className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
      data-testid="metric-links"
    >
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          className="panel-quiet metric-link flex min-w-0 items-center gap-2.5 p-2.5 text-start"
          onClick={i.onClick}
          data-testid={`metric-${i.id}`}
        >
          <Icon name={i.icon} size={16} className="muted shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="muted text-xs font-medium">{i.label}</span>
              <span className="tabular text-sm font-semibold">{i.value}</span>
            </span>
            <span className="subtle line-clamp-2 block text-xs" title={i.hint}>
              {i.hint}
            </span>
          </span>
          <Icon name="chevron" size={14} className="subtle shrink-0 rtl:rotate-180" />
        </button>
      ))}
    </nav>
  );
}
