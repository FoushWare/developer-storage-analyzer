import { selectionEstimate } from '@dsa/contracts/selection';
import { outermostOnly } from '@dsa/contracts/selection';
import { storageAccounting, type ScanResult, type StorageGroup } from '@dsa/contracts';
import type { MessageKey } from '../i18n';
import { useMemo } from 'react';
import { scanCoverage } from '../scanCoverage';
import { useStore } from '../store';
import { ago, bytes } from '../format';
import { measuredLabel } from './Recovery';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { Kpi } from './ui';

/**
 * Storage overview figures (#101, redesigned). Numbers that are never mixed up:
 * capacity, used and available come from the volume; discovered, estimated reclaimable
 * and selected from the latest scan; recovered is measured after a real cleanup.
 * The bar shows what the scan discovered inside the used space; the rest of the used
 * space is labelled "not analysed", never presented as analysed storage.
 */
export function StorageFigures({ scan }: { scan: ScanResult }) {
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

/** The figures row under the disk card: what is free, found, reclaimable, selected, recovered. */
export function StorageKpis({ scan }: { scan: ScanResult }) {
  const { disk, history, selection, session } = useStore();
  const t = useT();
  const items = outermostOnly(scan.candidates);
  const acct = useMemo(() => storageAccounting(scan), [scan]);
  // Deep scans: everything measured (inventory); targeted scans: the items found.
  const discovered = acct.inventoried
    ? acct.discoveredBytes
    : items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const personal = items
    .filter((c) => c.personalData)
    .reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const personalCount = items.filter((c) => c.personalData).length;
  const mediaScanned = useMemo(() => scanCoverage(scan).mediaScanned, [scan]);
  const selEst = selectionEstimate(scan.candidates.filter((c) => selection.has(c.id)));
  const lastReal = history?.cleanups.filter((c) => !c.dryRun).at(-1);
  const d = !session?.presentation && disk ? disk : null;
  return (
    <div className="kpis-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="kpis">
      <Kpi
        icon="disk"
        tone="neutral"
        label={t('overview.available')}
        value={d ? bytes(d.freeBytes) : '—'}
        hint={d ? t('kpi.ofCapacity', { total: bytes(d.totalBytes) }) : undefined}
      />
      <Kpi
        icon="layers"
        label={t('kpi.discovered')}
        value={bytes(discovered)}
        testId="kpi-discovered"
        hint={
          acct.inventoried
            ? t('kpi.discoveredFiles', {
                count: (acct.discoveredFiles ?? 0).toLocaleString(),
                dev: bytes(acct.byGroup.developer),
              })
            : t('kpi.discoveredSplit', {
                dev: bytes(discovered - personal),
                personal: bytes(personal),
              })
        }
      />
      {acct.inventoried ? (
        // Deep scans: every media and personal file measured (same figures as the disk bar
        // and the storage map); the large files listed for review are named as such.
        <Kpi
          icon="media"
          tone="personal"
          label={t('kpi.media')}
          value={bytes(acct.byGroup.media + acct.byGroup.personal)}
          hint={t('kpi.mediaMeasured', { count: personalCount, size: bytes(personal) })}
          testId="kpi-media"
        />
      ) : (
        <Kpi
          icon="media"
          tone="personal"
          label={t('kpi.media')}
          value={mediaScanned ? bytes(personal) : '—'}
          hint={
            mediaScanned ? t('kpi.mediaHint', { count: personalCount }) : t('kpi.mediaNotScanned')
          }
          testId="kpi-media"
        />
      )}
      <Kpi
        icon="sparkle"
        tone="good"
        label={t('kpi.reclaimable')}
        value={bytes(scan.totals.reclaimableBytes)}
        hint={t('kpi.estimate')}
        testId="kpi-reclaimable"
      />
      <Kpi
        icon="check"
        tone="accent"
        label={t('kpi.selected', { count: selection.size })}
        value={bytes(selEst.bytes)}
        hint={t('kpi.notRunYet')}
        testId="kpi-selected"
      />
      <Kpi
        icon="activity"
        tone="neutral"
        label={t('kpi.recovered')}
        value={lastReal ? measuredLabel(lastReal.measuredRecoveredBytes) : '—'}
        hint={
          lastReal
            ? t('overview.movedToTrashHint', { ago: ago(lastReal.finishedAt) })
            : t('overview.noCleanupYet')
        }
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
