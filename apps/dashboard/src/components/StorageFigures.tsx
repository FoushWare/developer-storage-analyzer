import { TrashCard } from './TrashCard';
import { isCleanupOpportunity, reclaimableTotal, outermostOnly } from '@dsa/contracts/selection';
import { cleanupMetrics, openExplorer } from '../storageModel';
import { storageAccounting, type ScanResult, type StorageGroup } from '@dsa/contracts';
import type { MessageKey } from '../i18n';
import { useMemo } from 'react';
import { useStore } from '../store';
import { ago, bytes } from '../format';
import { useI18n, useT } from '../i18n';
import { Icon } from './Icon';

import { measuredLabel } from './Recovery';
import { openScanReport } from './ScanStatus';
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
    <section aria-labelledby="figures-h" data-testid="storage-figures" className="card p-3">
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
        {d && (
          <div className="text-end">
            <strong className="t-figure text-xl" style={{ color: 'var(--good-ink)' }}>
              {bytes(d.freeBytes)}
            </strong>
            <p className="muted text-xs">{t('overview.available')}</p>
          </div>
        )}
      </div>

      {d && groups && (
        <>
          <div
            className="meter mt-2"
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
              <span key={g.id} style={{ width: `${pct(g.w)}%`, background: g.color }} />
            ))}
            <span className="bar-unanalysed" style={{ width: `${pct(unresolved)}%` }} />
          </div>
          <ul className="muted mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {shown.map((g) => (
              <Key key={g.id} color={g.color} label={t(g.key, { size: bytes(g.size) })} />
            ))}
            {unresolved > 0 && (
              <li>
                <button className="linklike underline" onClick={() => openScanReport(go)}>
                  {t('figures.keyUnresolved', { size: bytes(unresolved) })}
                </button>
              </li>
            )}
          </ul>
        </>
      )}
      {d && !groups && (
        <>
          <div
            className="meter mt-2"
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

                background: 'var(--accent)',
              }}
            />
            <span
              style={{
                width: `${pct(personalShown)}%`,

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
          </ul>
        </>
      )}
      <TrashCard />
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
  const { disk, session, recommended, selection, history } = useStore();
  const t = useT();
  const m = useMemo(
    () => cleanupMetrics(scan, recommended, selection, history),
    [scan, recommended, selection, history],
  );
  const { dir } = useI18n();
  const rec = m.recovered;
  const scoped = outermostOnly(scan.candidates.filter(isCleanupOpportunity));
  const manual = scoped.filter((c) => c.eligible && !recommended.has(c.id));
  const recTotal = reclaimableTotal(scoped.filter((c) => recommended.has(c.id)));
  const manualTotal = reclaimableTotal(manual);

  const d = session?.presentation ? null : disk;
  const critical = d && d.totalBytes > 0 && d.usedBytes / d.totalBytes >= 0.9;
  const potential = reclaimableTotal(scan.candidates.filter(isCleanupOpportunity));
  const selected = reclaimableTotal(scan.candidates.filter((c) => selection.has(c.id)));
  const amount = (x: typeof potential) =>
    x.unknown && !x.bytes ? t('common.unknown') : bytes(x.bytes);
  const items: Array<{
    id: string;
    icon: Parameters<typeof Icon>[0]['name'];
    label: string;
    value: string;
    hint: string;
    onClick: () => void;
  }> = [
    {
      id: 'available',
      icon: 'disk',
      label: t('overview.available'),
      value: d ? bytes(d.freeBytes) : '—',
      hint: critical ? t('v2.critical') : t('figures.volume'),
      onClick: () => document.getElementById('figures-h')?.scrollIntoView(),
    },
    {
      id: 'potential',
      icon: 'sparkle',
      label: t('kpi.savings'),
      value: amount(potential),
      hint: potential.unknown
        ? t('selection.unknown', { count: potential.unknown })
        : (dir === 'rtl' ? 'موصى به ' : 'Recommended ') +
          amount(recTotal) +
          (dir === 'rtl' ? ' · يدوي ' : ' · Manual ') +
          amount(manualTotal),
      onClick: () => openExplorer(go, { scope: 'candidates', opportunities: true }),
    },
    {
      id: 'selected',
      icon: 'check',
      label: t('metric.selected'),
      value: amount(selected),
      hint: selected.unknown
        ? t('selection.unknown', { count: selected.unknown })
        : m.selected.count > 0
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
  ];
  return (
    <nav
      aria-label={t('metric.label')}
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      data-testid="metric-links"
    >
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          className="card metric-link flex min-w-0 items-center gap-2.5 p-2.5 text-start"
          onClick={i.onClick}
          data-testid={i.id === 'potential' ? 'kpi-reclaimable' : `metric-${i.id}`}
        >
          <Icon name={i.icon} size={26} className="muted hidden shrink-0 sm:block" />
          <span className="min-w-0 flex-1">
            <span className="block">
              <span className="muted text-xs font-medium">{i.label}</span>
              <span
                className="t-figure block text-xl font-bold"
                style={{
                  color:
                    i.id === 'available' && critical
                      ? 'var(--critical-ink)'
                      : i.id === 'potential'
                        ? 'var(--accent-ink)'
                        : i.id === 'recovered'
                          ? 'var(--good-ink)'
                          : undefined,
                }}
              >
                {i.value}
              </span>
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
