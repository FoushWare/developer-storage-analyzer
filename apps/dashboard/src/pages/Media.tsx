import { storageAccounting } from '@dsa/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candidate, DuplicateReport } from '@dsa/contracts';
import { MEDIA_KINDS, SIZE_PRESETS, type MediaKind } from '@dsa/contracts/media';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, when } from '../format';
import {
  Empty,
  Notice,
  ProgressBar,
  SearchField,
  Section,
  ToolbarSelect,
  ViewToggle,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { LiveScanPanel } from '../components/LiveScan';
import { scanCoverage } from '../scanCoverage';
import { MediaThumb } from '../components/MediaThumb';
import { MediaDetails } from '../components/MediaDetails';
import { MEDIA_SVG, mediaKindLabel } from '../components/mediaLabels';
import { useWindow } from '../components/VirtualWindow';
import { CandidateDetails } from '../components/CandidateDetails';
import { RevealButton } from '../components/RevealButton';
import { useT, ltr, type MessageKey } from '../i18n';

/**
 * Media & large files (#104, #105): everything the Media & Personal scan found in the
 * locations the user chose, as a grid of cards or a list. Nothing here is preselected and
 * there is no "select all": each file is ticked by hand and can only go to the Trash.
 * Lists are windowed, so tens of thousands of files render a few dozen rows at a time.
 */

type Sort = 'largest' | 'smallest' | 'newest' | 'oldest' | 'name';
type Modified = 'any' | '7d' | '30d' | '90d' | '1y' | 'older1y';
type DupFilter = 'any' | 'dup' | 'unique';
type SelFilter = 'any' | 'selected' | 'unselected';
interface Filters {
  kind: MediaKind | 'all';
  q: string;
  /** Smallest size in bytes (0 = any); custom values are typed in MB. */
  min: number;
  ext: string;
  modified: Modified;
  dir: string;
  dup: DupFilter;
  sel: SelFilter;
  sort: Sort;
  view: 'grid' | 'list';
}
const DEFAULT_FILTERS: Filters = {
  kind: 'all',
  q: '',
  min: 0,
  ext: '',
  modified: 'any',
  dir: '',
  dup: 'any',
  sel: 'any',
  sort: 'largest',
  view: 'grid',
};
const FILTER_KEY = 'dsa-media-filters';
const DAY = 86_400_000;
const MODIFIED_KEYS: Record<Modified, MessageKey> = {
  any: 'mediaPage.modAny',
  '7d': 'mediaPage.mod7d',
  '30d': 'mediaPage.mod30d',
  '90d': 'mediaPage.mod90d',
  '1y': 'mediaPage.mod1y',
  older1y: 'mediaPage.modOlder',
};
const SORT_KEYS: Record<Sort, MessageKey> = {
  largest: 'mediaPage.sortLargest',
  smallest: 'mediaPage.sortSmallest',
  newest: 'mediaPage.sortNewest',
  oldest: 'mediaPage.sortOldest',
  name: 'mediaPage.sortName',
};

function loadFilters(): Filters {
  try {
    return { ...DEFAULT_FILTERS, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') };
  } catch {
    return DEFAULT_FILTERS;
  }
}

const parentOf = (p: string | null) => (p ? p.slice(0, Math.max(1, p.lastIndexOf('/'))) : '');
const sizeOf = (c: Candidate) => c.sizes.allocatedBytes ?? c.sizes.logicalBytes ?? 0;
const mtime = (c: Candidate) => (c.modifiedAt ? Date.parse(c.modifiedAt) : NaN);

function matchesModified(c: Candidate, m: Modified, now: number): boolean {
  if (m === 'any') return true;
  const age = now - mtime(c);
  if (Number.isNaN(age)) return false;
  const limit = { '7d': 7, '30d': 30, '90d': 90, '1y': 365, older1y: 365 }[m] * DAY;
  return m === 'older1y' ? age > limit : age <= limit;
}

export function Media({ go }: { go: (p: string) => void }) {
  const { scan, selection, toggle, session, live, rescan } = useStore();
  const t = useT();
  const dp = useDisplayPath();
  const [f, setF] = useState<Filters>(loadFilters);
  const set = (patch: Partial<Filters>) => setF((old) => ({ ...old, ...patch }));
  useEffect(() => sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)), [f]);
  const [customMb, setCustomMb] = useState('');
  const activeFilters = [
    f.min > 0,
    f.ext,
    f.modified !== 'any',
    f.dir,
    f.dup !== 'any',
    f.sel !== 'any',
  ].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(activeFilters > 0);
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [other, setOther] = useState<Candidate | null>(null);
  const [dups, setDups] = useState<DuplicateReport | null>(null);
  const [dupRunning, setDupRunning] = useState(false);
  const [dupError, setDupError] = useState<string | null>(null);

  useEffect(() => {
    api
      .latestDuplicates()
      .then(setDups)
      .catch(() => undefined);
  }, []);

  const media = useMemo(
    () => (scan?.candidates ?? []).filter((c) => c.personalData && c.media),
    [scan],
  );
  const others = useMemo(
    () => (scan?.candidates ?? []).filter((c) => c.personalData && !c.media),
    [scan],
  );

  /** Duplicate copies per path, from the last duplicate search (exact content matches). */
  const dupCopies = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of dups?.groups ?? [])
      for (const file of g.files) m.set(file.path, g.files.length);
    return m;
  }, [dups]);

  const kinds = useMemo(() => {
    const m = new Map<MediaKind, { n: number; bytes: number }>();
    for (const c of media) {
      const e = m.get(c.media!.kind) ?? { n: 0, bytes: 0 };
      e.n++;
      e.bytes += sizeOf(c);
      m.set(c.media!.kind, e);
    }
    return m;
  }, [media]);
  const extensions = useMemo(
    () => [...new Set(media.map((c) => c.media!.extension))].filter(Boolean).sort(),
    [media],
  );
  const dirs = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of media) m.set(parentOf(c.path), (m.get(parentOf(c.path)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200);
  }, [media]);

  const shown = useMemo(() => {
    const now = Date.now();
    const q = f.q.trim().toLowerCase();
    const list = media.filter(
      (c) =>
        (f.kind === 'all' || c.media!.kind === f.kind) &&
        (!q ||
          c.displayName.toLowerCase().includes(q) ||
          (c.path ?? '').toLowerCase().includes(q)) &&
        sizeOf(c) >= f.min &&
        (!f.ext || c.media!.extension === f.ext) &&
        matchesModified(c, f.modified, now) &&
        (!f.dir || parentOf(c.path) === f.dir) &&
        (f.dup === 'any' || (f.dup === 'dup') === dupCopies.has(c.path ?? '')) &&
        (f.sel === 'any' || (f.sel === 'selected') === selection.has(c.id)),
    );
    const byName = (a: Candidate, b: Candidate) => a.displayName.localeCompare(b.displayName);
    const cmp: Record<Sort, (a: Candidate, b: Candidate) => number> = {
      largest: (a, b) => sizeOf(b) - sizeOf(a) || byName(a, b),
      smallest: (a, b) => sizeOf(a) - sizeOf(b) || byName(a, b),
      newest: (a, b) => (mtime(b) || 0) - (mtime(a) || 0) || byName(a, b),
      oldest: (a, b) => (mtime(a) || 0) - (mtime(b) || 0) || byName(a, b),
      name: byName,
    };
    return list.sort(cmp[f.sort]);
  }, [media, f, dupCopies, selection]);

  const shownBytes = shown.reduce((s, c) => s + sizeOf(c), 0);
  const selectedMedia = media.filter((c) => selection.has(c.id));
  const filtered =
    JSON.stringify({ ...f, sort: 0, view: 0 }) !==
    JSON.stringify({ ...DEFAULT_FILTERS, sort: 0, view: 0 });

  const findDuplicates = async () => {
    setDupRunning(true);
    setDupError(null);
    try {
      const roots = scan?.mediaRoots?.length ? scan.mediaRoots : undefined;
      setDups(await api.findDuplicates(roots, 1_000_000));
    } catch (e) {
      setDupError((e as Error).message);
    } finally {
      setDupRunning(false);
    }
  };

  const mediaScanned = useMemo(() => (scan ? scanCoverage(scan).mediaScanned : false), [scan]);
  // Deep scans measure every media and personal file; this page lists the large ones to review.
  const measuredMedia = useMemo(() => {
    if (!scan?.inventory) return null;
    const a = storageAccounting(scan);
    return a.byGroup.media + a.byGroup.personal;
  }, [scan]);
  const [locations, setLocations] = useState<string[] | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  useEffect(() => {
    if (mediaScanned) return;
    api
      .mediaLocations()
      .then((r) => setLocations(r.effective))
      .catch(() => setLocations([]));
  }, [mediaScanned]);
  const scanMedia = async () => {
    setScanError(null);
    try {
      await rescan('media');
    } catch (e) {
      setScanError((e as Error).message);
    }
  };

  const runMediaScan = () => {
    sessionStorage.setItem('dsa-scan-mode', 'media');
    go('scan');
  };

  // Never scanned for media (#111): say so and offer the scan, instead of "none found".
  if (!mediaScanned)
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="info">{t('mediaPage.notice')}</Notice>
        {live ? (
          <section className="card p-4" aria-label={t('mediaPage.scanning')}>
            <LiveScanPanel compact />
          </section>
        ) : (
          <div
            className="card flex flex-col items-center gap-3 p-8 text-center"
            data-testid="media-not-scanned"
          >
            <div className="text-lg font-semibold">{t('mediaPage.notScannedTitle')}</div>
            <p className="muted max-w-xl text-sm">{t('mediaPage.notScannedDesc')}</p>
            {locations === null ? (
              <span className="skeleton block" style={{ width: 320, height: 22 }} />
            ) : (
              locations.length > 0 && (
                <div className="flex flex-col items-center gap-2">
                  <span className="muted text-xs uppercase">{t('mediaPage.locations')}</span>
                  <ul className="flex flex-wrap justify-center gap-1.5" dir="ltr">
                    {locations.map((l) => (
                      <li
                        key={l}
                        className="rounded-full border px-2.5 py-0.5 text-xs"
                        style={{ borderColor: 'var(--hair)', background: 'var(--surface-2)' }}
                      >
                        {dp(l)}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
            {scanError && <Notice tone="error">{scanError}</Notice>}
            <div className="flex flex-wrap justify-center gap-2">
              <button className="btn btn-primary" onClick={() => void scanMedia()}>
                {t('mediaPage.scanNow')}
              </button>
              <button className="btn" onClick={runMediaScan}>
                {t('mediaPage.changeFolders')}
              </button>
            </div>
          </div>
        )}
      </div>
    );

  if (media.length === 0 && others.length === 0)
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="info">{t('mediaPage.notice')}</Notice>
        <Empty
          title={t('mediaPage.noneFound')}
          action={
            <div className="flex flex-col items-center gap-2">
              <p className="muted max-w-md text-center text-sm">{t('mediaPage.howTo')}</p>
              <button className="btn btn-primary" onClick={runMediaScan}>
                {t('mediaPage.runScan')}
              </button>
            </div>
          }
        />
      </div>
    );

  const selectedHere = (c: Candidate) => selection.has(c.id);
  const checkbox = (c: Candidate) => (
    <input
      type="checkbox"
      aria-label={t('common.selectItem', { name: c.displayName })}
      checked={selectedHere(c)}
      disabled={!c.eligible}
      onChange={(e) => toggle(c.id, e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      title={c.eligible ? t('personal.trashOnly') : t('personal.reportOnly')}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        {measuredMedia !== null && (
          <p className="muted tabular text-sm" data-testid="media-scope">
            {t('mediaPage.scope', {
              measured: bytes(measuredMedia),
              count: media.length,
              listed: bytes(media.reduce((s, c) => s + sizeOf(c), 0)),
            })}
          </p>
        )}
        <p className="subtle flex items-center gap-1.5" role="note">
          <Icon name="shield" size={14} />
          {t('mediaPage.notice')}
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label={t('mediaPage.kinds')} className="card p-2 lg:sticky lg:top-0">
          <ul className="flex flex-row flex-wrap gap-0.5 lg:flex-col" data-testid="media-kinds">
            {(['all', ...MEDIA_KINDS] as const).map((k) => {
              const e =
                k === 'all'
                  ? { n: media.length, bytes: media.reduce((s, c) => s + sizeOf(c), 0) }
                  : kinds.get(k);
              if (!e) return null;
              const active = f.kind === k;
              return (
                <li key={k}>
                  <button
                    className="rail-item"
                    aria-pressed={active}
                    data-kind={k}
                    onClick={() => set({ kind: k })}
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
                      style={{
                        background: active ? 'var(--accent)' : 'var(--surface-2)',
                        color: active ? '#fff' : 'var(--ink-2)',
                      }}
                    >
                      <Icon name={k === 'all' ? 'layers' : MEDIA_SVG[k]} size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">
                        {k === 'all' ? t('mediaPage.all') : mediaKindLabel(k)}
                      </span>
                      <span className="subtle tabular block text-[11px] font-normal">
                        {ltr(String(e.n))} · {bytes(e.bytes)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="card flex flex-col gap-3 p-3 text-sm" role="search">
            <div className="flex flex-wrap items-center gap-2">
              <SearchField
                label={t('common.search')}
                placeholder={t('mediaPage.searchPlaceholder')}
                value={f.q}
                onChange={(q) => set({ q })}
                className="min-w-48 flex-1"
              />
              <ToolbarSelect
                label={t('mediaPage.sort')}
                value={f.sort}
                onChange={(v) => set({ sort: v as Sort })}
                showLabel
              >
                {(Object.keys(SORT_KEYS) as Sort[]).map((s) => (
                  <option key={s} value={s}>
                    {t(SORT_KEYS[s])}
                  </option>
                ))}
              </ToolbarSelect>
              <button
                className="btn"
                aria-expanded={filtersOpen}
                aria-controls="media-filters"
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                <Icon name="filter" size={14} />
                {t('mediaPage.filters')}
                {activeFilters > 0 && <span className="nav-badge ms-0">{activeFilters}</span>}
              </button>
              <ViewToggle
                label={t('mediaPage.view')}
                value={f.view}
                onChange={(view) => set({ view })}
                options={[
                  { id: 'grid', icon: 'grid', label: t('mediaPage.grid') },
                  { id: 'list', icon: 'list', label: t('mediaPage.list') },
                ]}
              />
            </div>
            {filtersOpen && (
              <div
                id="media-filters"
                className="flex flex-wrap items-end gap-3 border-t pt-3"
                style={{ borderColor: 'var(--hair)' }}
              >
                <label className="flex flex-col gap-1 text-xs">
                  <span className="muted">{t('mediaPage.size')}</span>
                  <select
                    className="input"
                    value={SIZE_PRESETS.includes(f.min as never) || f.min === 0 ? f.min : 'custom'}
                    onChange={(e) =>
                      e.target.value === 'custom'
                        ? set({ min: Math.max(1, Number(customMb) || 1) * 1_000_000 })
                        : set({ min: Number(e.target.value) })
                    }
                  >
                    <option value={0}>{t('mediaPage.sizeAny')}</option>
                    {SIZE_PRESETS.map((n) => (
                      <option key={n} value={n}>
                        {t('mediaPage.sizeOver', { size: bytes(n, 0) })}
                      </option>
                    ))}
                    <option value="custom">{t('mediaPage.sizeCustom')}</option>
                  </select>
                </label>
                {!(SIZE_PRESETS.includes(f.min as never) || f.min === 0) && (
                  <label className="flex w-28 flex-col gap-1 text-xs">
                    <span className="muted">{t('mediaPage.sizeCustomMb')}</span>
                    <input
                      className="input tabular"
                      type="number"
                      min={1}
                      dir="ltr"
                      value={customMb || String(Math.round(f.min / 1_000_000))}
                      onChange={(e) => {
                        setCustomMb(e.target.value);
                        const mb = Number(e.target.value);
                        if (mb > 0) set({ min: mb * 1_000_000 });
                      }}
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1 text-xs">
                  <span className="muted">{t('mediaPage.type')}</span>
                  <select
                    className="input"
                    value={f.ext}
                    onChange={(e) => set({ ext: e.target.value })}
                  >
                    <option value="">{t('mediaPage.typeAny')}</option>
                    {extensions.map((x) => (
                      <option key={x} value={x}>
                        {x.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="muted">{t('col.modified')}</span>
                  <select
                    className="input"
                    value={f.modified}
                    onChange={(e) => set({ modified: e.target.value as Modified })}
                  >
                    {(Object.keys(MODIFIED_KEYS) as Modified[]).map((m) => (
                      <option key={m} value={m}>
                        {t(MODIFIED_KEYS[m])}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex max-w-64 flex-col gap-1 text-xs">
                  <span className="muted">{t('mediaPage.folder')}</span>
                  <select
                    className="input"
                    value={f.dir}
                    onChange={(e) => set({ dir: e.target.value })}
                  >
                    <option value="">{t('mediaPage.folderAny')}</option>
                    {dirs.map(([d, n]) => (
                      <option key={d} value={d}>
                        {dp(d)} ({n})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="muted">{t('mediaPage.duplicates')}</span>
                  <select
                    className="input"
                    value={f.dup}
                    onChange={(e) => set({ dup: e.target.value as DupFilter })}
                  >
                    <option value="any">{t('mediaPage.dupAny')}</option>
                    <option value="dup">{t('mediaPage.dupOnly')}</option>
                    <option value="unique">{t('mediaPage.dupNone')}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="muted">{t('mediaPage.selection')}</span>
                  <select
                    className="input"
                    value={f.sel}
                    onChange={(e) => set({ sel: e.target.value as SelFilter })}
                  >
                    <option value="any">{t('mediaPage.selAny')}</option>
                    <option value="selected">{t('mediaPage.selOnly')}</option>
                    <option value="unselected">{t('mediaPage.selNone')}</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p aria-live="polite" data-testid="media-count">
              {t('mediaPage.showing', {
                n: ltr(String(shown.length)),
                total: ltr(String(media.length)),
                size: bytes(shownBytes),
              })}
              {selectedMedia.length > 0 && (
                <span className="muted">
                  {' · '}
                  {t('mediaPage.selectedHere', { n: ltr(String(selectedMedia.length)) })}
                </span>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {filtered && (
                <button
                  className="btn btn-sm"
                  onClick={() => setF({ ...DEFAULT_FILTERS, sort: f.sort, view: f.view })}
                >
                  {t('mediaPage.clearFilters')}
                </button>
              )}
              <button className="btn btn-sm" onClick={findDuplicates} disabled={dupRunning}>
                <Icon name="duplicates" size={13} />
                {dups ? t('mediaPage.dupRefresh') : t('mediaPage.dupFind')}
              </button>
              <button className="btn btn-sm" onClick={runMediaScan}>
                <Icon name="refresh" size={13} />
                {t('mediaPage.rescan')}
              </button>
            </div>
          </div>
          {dupRunning && <ProgressBar indeterminate />}
          {dupError && <Notice tone="error">{dupError}</Notice>}
          {dups && (
            <p className="muted text-xs">
              {t('mediaPage.dupSummary', {
                groups: ltr(String(dups.totals.groups)),
                size: bytes(dups.totals.extraBytes),
                when: when(dups.startedAt),
              })}{' '}
              <a href="#/duplicates" className="underline">
                {t('mediaPage.dupOpen')}
              </a>
            </p>
          )}

          {shown.length === 0 ? (
            <Empty
              title={t('mediaPage.noMatch')}
              action={
                <button
                  className="btn mt-2"
                  onClick={() => setF({ ...DEFAULT_FILTERS, sort: f.sort, view: f.view })}
                >
                  {t('mediaPage.clearFilters')}
                </button>
              }
            />
          ) : f.view === 'grid' ? (
            <MediaGrid
              items={shown}
              onOpen={setDetail}
              checkbox={checkbox}
              selected={selectedHere}
              dupCopies={dupCopies}
            />
          ) : (
            <MediaList items={shown} onOpen={setDetail} checkbox={checkbox} dupCopies={dupCopies} />
          )}
        </div>
      </div>

      {others.length > 0 && (
        <Section title={t('mediaPage.otherTitle')} description={t('mediaPage.otherDesc')}>
          <ul className="flex flex-col gap-2 text-sm">
            {others.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2">
                {checkbox(c)}
                <span className="font-medium">{c.displayName}</span>
                <span className="muted text-xs">{dp(c.path)}</span>
                <span className="tabular">{bytes(c.sizes.allocatedBytes)}</span>
                <button className="btn" onClick={() => setOther(c)}>
                  {t('common.details')}
                </button>
                <RevealButton path={c.path} name={c.displayName} compact />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <MediaDetails
        candidate={detail}
        items={shown}
        onNavigate={setDetail}
        onClose={() => setDetail(null)}
        copies={detail ? (dupCopies.get(detail.path ?? '') ?? 0) : 0}
        canOpen={session?.platform === 'darwin' || session?.platform === 'linux'}
      />
      <CandidateDetails candidate={other} onClose={() => setOther(null)} />
    </div>
  );
}

function DupBadge({ copies }: { copies: number }) {
  const t = useT();
  if (!copies) return null;
  return (
    <span className="shrink-0 rounded px-1.5 text-xs" style={{ background: 'var(--surface-2)' }}>
      {t('mediaPage.copies', { n: ltr(String(copies)) })}
    </span>
  );
}

const CARD_W = 200;
const CARD_H = 236;
const GAP = 12;

function MediaGrid({
  items,
  onOpen,
  checkbox,
  selected,
  dupCopies,
}: {
  items: Candidate[];
  onOpen: (c: Candidate) => void;
  checkbox: (c: Candidate) => React.ReactNode;
  selected: (c: Candidate) => boolean;
  dupCopies: Map<string, number>;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  const rows = Math.ceil(items.length / cols);
  const { start, end, width } = useWindow(ref, rows, CARD_H, 2);
  useEffect(() => setCols(Math.max(1, Math.floor((width + GAP) / (CARD_W + GAP)))), [width]);
  // Cards stretch to fill the row, so the grid has no ragged empty edge.
  const cardW = width ? Math.floor((width - GAP * (cols - 1)) / cols) : CARD_W;
  return (
    <div
      ref={ref}
      className="relative max-h-[calc(100vh-260px)] min-h-[320px] overflow-auto"
      data-testid="media-grid"
      role="list"
      aria-label={t('mediaPage.results')}
    >
      <div style={{ height: rows * CARD_H }} className="relative">
        {items.slice(start * cols, end * cols).map((c, i) => {
          const index = start * cols + i;
          const row = Math.floor(index / cols);
          const col = index % cols;
          return (
            <div
              key={c.id}
              role="listitem"
              className="media-card absolute"
              data-selected={selected(c)}
              style={{
                top: row * CARD_H,
                insetInlineStart: col * (cardW + GAP),
                width: cardW,
                height: CARD_H - GAP,
              }}
              data-testid="media-card"
            >
              <button
                className="block w-full text-start"
                onClick={() => onOpen(c)}
                aria-label={t('common.detailsFor', { name: c.displayName })}
              >
                <MediaThumb c={c} className="h-32 w-full" />
              </button>
              <div className="flex flex-col gap-0.5 p-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {checkbox(c)}
                  <span
                    className="fname min-w-0 flex-1 truncate text-sm font-medium"
                    title={c.displayName}
                    dir="auto"
                  >
                    {c.displayName}
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                  <strong className="tabular">{bytes(c.sizes.allocatedBytes)}</strong>
                  <span className="muted truncate">· {mediaKindLabel(c.media!.kind)}</span>
                  <DupBadge copies={dupCopies.get(c.path ?? '') ?? 0} />
                </div>
                <div className="muted truncate">{when(c.modifiedAt)}</div>
                <div className="muted truncate" title={dp(parentOf(c.path))}>
                  {dp(parentOf(c.path))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const ROW_H = 60;

function MediaList({
  items,
  onOpen,
  checkbox,
  dupCopies,
}: {
  items: Candidate[];
  onOpen: (c: Candidate) => void;
  checkbox: (c: Candidate) => React.ReactNode;
  dupCopies: Map<string, number>;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const ref = useRef<HTMLDivElement>(null);
  const { start, end } = useWindow(ref, items.length, ROW_H, 6);
  return (
    <div
      ref={ref}
      className="card relative max-h-[72vh] min-h-[320px] overflow-auto"
      data-testid="media-list"
      role="list"
      aria-label={t('mediaPage.results')}
    >
      <div style={{ height: items.length * ROW_H }} className="relative">
        {items.slice(start, end).map((c, i) => (
          <div
            key={c.id}
            role="listitem"
            className="absolute inset-x-0 flex items-center gap-3 border-b px-3 text-sm"
            style={{ top: (start + i) * ROW_H, height: ROW_H, borderColor: 'var(--hair)' }}
          >
            {checkbox(c)}
            <MediaThumb c={c} className="h-10 w-14 shrink-0 rounded" />
            <div className="min-w-0 flex-1">
              <div className="fname truncate font-medium" title={c.displayName} dir="auto">
                {c.displayName}
              </div>
              <div className="muted truncate text-xs">{dp(parentOf(c.path))}</div>
            </div>
            <span className="muted hidden w-28 text-xs md:block">
              {mediaKindLabel(c.media!.kind)} · {c.media!.extension.toUpperCase()}
            </span>
            <DupBadge copies={dupCopies.get(c.path ?? '') ?? 0} />
            <span className="muted hidden w-28 text-xs lg:block">{when(c.modifiedAt)}</span>
            <strong className="tabular w-20 text-end">{bytes(c.sizes.allocatedBytes)}</strong>
            <button
              className="btn"
              onClick={() => onOpen(c)}
              aria-label={t('common.detailsFor', { name: c.displayName })}
            >
              {t('common.details')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
