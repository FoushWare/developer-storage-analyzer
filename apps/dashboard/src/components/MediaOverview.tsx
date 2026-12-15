import { useMemo } from 'react';
import { storageAccounting, type Candidate, type ScanResult } from '@dsa/contracts';
import { MEDIA_KINDS, type MediaKind } from '@dsa/contracts/media';
import { useStore } from '../store';
import { useT } from '../i18n';
import { bytes, sizeLabel } from '../format';
import { scanCoverage } from '../scanCoverage';
import { openMedia } from '../mediaNav';
import { Icon } from './Icon';
import { MEDIA_SVG, mediaKindLabel } from './mediaLabels';

const sizeOf = (c: Candidate) => c.sizes.allocatedBytes ?? 0;
const PERSONAL = 'var(--cat-personal)';

/**
 * Media and personal files on the Overview: how much each kind of file takes (videos,
 * recordings, photos, audio, documents, archives, installers…), each kind opening Media &
 * files filtered to it, and the largest personal files. Nothing here is ever selected for
 * cleanup automatically. When media was not part of the last scan, a one-line offer to scan it.
 */
export function MediaOverview({
  scan,
  go,
  onDetails,
}: {
  scan: ScanResult;
  go: (p: string) => void;
  onDetails: (c: Candidate) => void;
}) {
  const { rescan, live } = useStore();
  const t = useT();
  const cov = useMemo(() => scanCoverage(scan), [scan]);
  const media = useMemo(() => scan.candidates.filter((c) => c.personalData && c.media), [scan]);
  const kinds = useMemo(() => {
    const m = new Map<MediaKind, { n: number; bytes: number }>();
    for (const c of media) {
      const e = m.get(c.media!.kind) ?? { n: 0, bytes: 0 };
      e.n++;
      e.bytes += sizeOf(c);
      m.set(c.media!.kind, e);
    }
    return MEDIA_KINDS.filter((k) => m.has(k))
      .map((k) => ({ kind: k, ...m.get(k)! }))
      .sort((a, b) => b.bytes - a.bytes);
  }, [media]);
  const total = kinds.reduce((a, k) => a + k.bytes, 0);
  // Deep scans: all media and personal files measured, the same figure as the KPI.
  const measured = useMemo(() => {
    if (!scan.inventory) return null;
    const a = storageAccounting(scan);
    return a.byGroup.media + a.byGroup.personal;
  }, [scan]);
  const largest = useMemo(
    () => [...media].sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 5),
    [media],
  );

  if (!cov.mediaScanned)
    return (
      <section
        className="strip flex-wrap gap-x-3 gap-y-2"
        aria-label={t('summary.media')}
        data-testid="media-entry"
        data-media-scanned="false"
      >
        <KindIcon name="media" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{t('summary.media')}</span>{' '}
          <span className="muted">{t('overview.mediaNotScanned')}</span>
        </p>
        <button className="btn btn-sm" disabled={Boolean(live)} onClick={() => rescan('full')}>
          <Icon name="scan" size={14} />
          {t('overview.scanMediaToo')}
        </button>
      </section>
    );

  return (
    <section
      className="card p-4 md:p-5"
      aria-labelledby="media-h"
      data-testid="media-overview"
      data-media-scanned="true"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <KindIcon name="media" />
          <div>
            <h2 id="media-h" className="t-section">
              {t('summary.media')}
            </h2>
            {measured !== null && (
              <p className="tabular text-sm" data-testid="media-measured">
                {t('overview.mediaMeasured', { size: bytes(measured) })}
              </p>
            )}
            <p className="muted tabular text-xs" data-testid="media-listed">
              {media.length
                ? t(measured !== null ? 'overview.mediaListed' : 'overview.mediaFound', {
                    count: media.length,
                    size: bytes(total),
                  })
                : t('overview.mediaNone')}
            </p>
          </div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => openMedia(go)}>
          {t('summary.openMedia')}
          <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
        </button>
      </div>
      {media.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <ul
            className="flex flex-col gap-1"
            aria-label={t('overview.mediaByKind')}
            data-testid="media-kinds-overview"
          >
            {kinds.map((k) => (
              <li key={k.kind}>
                <button
                  className="grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-1.5 py-1.5 text-start hover:bg-[var(--surface-2)]"
                  onClick={() => openMedia(go, k.kind)}
                  data-kind={k.kind}
                  aria-label={t('overview.openKind', {
                    kind: mediaKindLabel(k.kind),
                    count: k.n,
                    size: bytes(k.bytes),
                  })}
                >
                  <span className="row-span-2">
                    <KindIcon name={MEDIA_SVG[k.kind]} small />
                  </span>
                  <span className="truncate text-sm font-medium">{mediaKindLabel(k.kind)}</span>
                  <span className="tabular text-end text-sm">
                    {bytes(k.bytes)}{' '}
                    <span className="muted text-xs">
                      · {t('overview.fileCount', { count: k.n })}
                    </span>
                  </span>
                  <span className="meter col-span-2" style={{ height: 6 }} aria-hidden="true">
                    <span
                      style={{
                        width: `${total ? (k.bytes / total) * 100 : 0}%`,
                        minWidth: 4,
                        background: PERSONAL,
                      }}
                    />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0">
            <h3 className="muted mb-2 text-xs uppercase">{t('overview.largestPersonal')}</h3>
            <ul className="flex flex-col text-sm" data-testid="largest-personal">
              {largest.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center gap-2 border-t py-1.5"
                  style={{ borderColor: 'var(--hair)' }}
                >
                  <Icon name={MEDIA_SVG[c.media!.kind]} size={14} className="subtle shrink-0" />
                  <button
                    className="min-w-0 flex-1 truncate text-start hover:underline"
                    onClick={() => onDetails(c)}
                    aria-label={t('common.detailsFor', { name: c.displayName })}
                  >
                    {c.displayName}
                  </button>
                  <span className="tabular muted whitespace-nowrap text-xs">{sizeLabel(c)}</span>
                </li>
              ))}
            </ul>
            <p className="subtle mt-2 text-xs">{t('overview.personalNever')}</p>
          </div>
        </div>
      )}
    </section>
  );
}

function KindIcon({ name, small }: { name: Parameters<typeof Icon>[0]['name']; small?: boolean }) {
  return (
    <span
      className={`kpi-icon ${small ? 'h-7 w-7' : 'h-9 w-9'}`}
      style={{
        background: 'color-mix(in srgb, var(--cat-personal) 18%, transparent)',
        color: 'var(--cat-personal)',
      }}
    >
      <Icon name={name} size={small ? 14 : 17} />
    </span>
  );
}
