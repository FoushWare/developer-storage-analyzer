import { selectionEstimate } from '@dsa/contracts/selection';
import { outermostOnly } from '@dsa/contracts/selection';
import type { ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { ago, bytes } from '../format';
import { measuredLabel } from './Recovery';
import { useT } from '../i18n';

/**
 * Storage overview figures (#101). Seven numbers that are never mixed up:
 * capacity, used and available come from the volume; discovered, estimated reclaimable
 * and selected from the latest scan; recovered is measured after a real cleanup.
 * The bar shows what the scan discovered inside the used space; the rest of the used
 * space is labelled "not analysed", never presented as analysed storage.
 */
export function StorageFigures({ scan }: { scan: ScanResult }) {
  const { disk, history, selection, session } = useStore();
  const t = useT();
  const hideDisk = Boolean(session?.presentation);
  const items = outermostOnly(scan.candidates);
  const sum = (l: typeof items) => l.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const dev = sum(items.filter((c) => !c.personalData));
  const personal = sum(items.filter((c) => c.personalData));
  const discovered = dev + personal;
  const reclaimable = scan.totals.reclaimableBytes;
  const selEst = selectionEstimate(scan.candidates.filter((c) => selection.has(c.id)));
  const lastReal = history?.cleanups.filter((c) => !c.dryRun).at(-1);
  const d = !hideDisk && disk ? disk : null;
  // Items can live on other volumes (external media locations): never draw more than used.
  const used = d?.usedBytes ?? 0;
  const devShown = d ? Math.min(dev, used) : 0;
  const personalShown = d ? Math.min(personal, Math.max(0, used - devShown)) : 0;
  const other = d ? Math.max(0, used - devShown - personalShown) : 0;
  const pct = (n: number) => (d && d.totalBytes ? (n / d.totalBytes) * 100 : 0);

  return (
    <section aria-labelledby="figures-h" data-testid="storage-figures" className="card p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="figures-h" className="text-base font-semibold">
          {t('overview.figures')}
        </h2>
        <span className="muted text-xs">
          {d
            ? t('figures.diskLine', {
                used: bytes(d.usedBytes),
                total: bytes(d.totalBytes),
                pct: Math.round((d.usedBytes / Math.max(1, d.totalBytes)) * 100),
              })
            : hideDisk
              ? t('overview.notInPresentation')
              : t('overview.unavailable')}
        </span>
      </div>

      {d && (
        <>
          <div
            className="flex h-4 w-full overflow-hidden rounded-full"
            style={{ background: 'var(--surface-2)' }}
            role="img"
            aria-label={t('figures.barAria', {
              dev: bytes(dev),
              personal: bytes(personal),
              other: bytes(other),
              free: bytes(d.freeBytes),
            })}
            data-testid="disk-bar"
          >
            <span style={{ width: `${pct(devShown)}%`, background: 'var(--accent)' }} />
            <span style={{ width: `${pct(personalShown)}%`, background: 'var(--cat-personal)' }} />
            <span className="bar-unanalysed" style={{ width: `${pct(other)}%` }} />
          </div>
          <ul className="muted mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <Key color="var(--accent)" label={t('figures.keyDeveloper', { size: bytes(dev) })} />
            <Key
              color="var(--cat-personal)"
              label={t('figures.keyPersonal', { size: bytes(personal) })}
            />
            <Key unanalysed label={t('figures.keyOther', { size: bytes(other) })} />
            <Key
              color="var(--surface-2)"
              label={t('figures.keyFree', { size: bytes(d.freeBytes) })}
            />
          </ul>
        </>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        <Fig label={t('overview.diskCapacity')} value={d ? bytes(d.totalBytes) : '—'} />
        <Fig label={t('figures.used')} value={d ? bytes(d.usedBytes) : '—'} />
        <Fig label={t('overview.available')} value={d ? bytes(d.freeBytes) : '—'} />
        <Fig
          label={t('overview.discovered')}
          value={bytes(discovered)}
          hint={t('figures.discoveredHint', {
            count: items.length,
            personal: bytes(personal),
          })}
        />
        <Fig
          label={t('overview.reclaimable')}
          value={bytes(reclaimable)}
          hint={t('overview.reclaimableHint')}
          tone="good"
        />
        <Fig
          label={t('overview.selected')}
          value={bytes(selEst.bytes)}
          hint={t('overview.selectedHint', { count: selection.size })}
          tone="accent"
        />
        <Fig
          label={t('overview.recovered')}
          value={lastReal ? measuredLabel(lastReal.measuredRecoveredBytes) : '—'}
          hint={
            lastReal
              ? t('overview.movedToTrashHint', { ago: ago(lastReal.finishedAt) })
              : t('overview.noCleanupYet')
          }
        />
      </dl>
    </section>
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
        className={`inline-block h-2.5 w-2.5 rounded-sm ${unanalysed ? 'bar-unanalysed' : ''}`}
        style={color ? { background: color, outline: '1px solid var(--hair)' } : undefined}
      />
      {label}
    </li>
  );
}

function Fig({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'good' | 'accent';
}) {
  return (
    <div className="min-w-0 rounded-lg p-3" style={{ background: 'var(--surface-2)' }}>
      <dt className="muted line-clamp-2 min-h-8 text-xs font-medium uppercase tracking-wide">
        {label}
      </dt>
      <dd
        className="tabular mt-0.5 text-xl font-semibold"
        style={
          tone === 'good'
            ? { color: 'var(--good-ink)' }
            : tone === 'accent'
              ? { color: 'var(--accent-ink)' }
              : undefined
        }
      >
        {value}
      </dd>
      {hint && <dd className="muted mt-0.5 text-xs">{hint}</dd>}
    </div>
  );
}
