import { LiveScanPanel } from './LiveScan';
import { CATEGORY_ICON } from './categoryIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_GROUP,
  CATEGORY_POSTURE,
  storageAccounting,
  type Candidate,
  type ScanResult,
  type StorageCategory,
  type StorageInventory,
} from '@dsa/contracts';
import { useStore } from '../store';
import { ago, bytes } from '../format';
import { useDisplayPath } from '../privacy';
import { useT, type MessageKey } from '../i18n';
import {
  categoryColor,
  GROUP_COLOR,
  isProtectedCategory,
  type ExplorerScope,
} from '../storageModel';
import {
  baseName,
  categoryEntries,
  categoryFolders,
  folderEntries,
  InventoryIndex,
  parentOf,
  rootEntries,
  searchEntries,
  sortEntries,
  trashEntries,
  type BrowseScope,
  type Entry,
  type SortKey,
} from '../storageTree';
import { groupSmall } from '../treemapLayout';
import { SizeMap, type SizeMapItem } from './SizeMap';
import { Empty, Modal, Notice, SearchField, ToolbarSelect, ViewToggle } from './ui';
import { Icon } from './Icon';
import { RevealButton } from './RevealButton';
import { MediaThumb, thumbnailable } from './MediaThumb';
import { useWindow } from './VirtualWindow';
import { ExtendedAccessControl } from './ExtendedAccess';

const MIN_SIZES = [0, 10e6, 100e6, 1e9, 10e9];
const SMALL_ID = 'group:small';
export const scatLabel = (t: ReturnType<typeof useT>, c: StorageCategory) =>
  t(`scat.${c}` as MessageKey);

/**
 * Visual Storage Explorer (v0.5.1): a proportional map and a list of the deep scan's
 * inventory with breadcrumbs, category and folder drill-down, search, filters, sorting and
 * a details panel. Report-only: nothing here can be selected for cleanup; cleanup
 * candidates have their own scope with the safety policy's choices.
 */
export function StorageBrowser({
  scope,
  initialCategory = null,
  initialPath = null,
  onScope,
  go,
}: {
  scope: BrowseScope;
  initialCategory?: StorageCategory | null;
  initialPath?: string | null;
  onScope: (s: ExplorerScope) => void;
  go: (p: string) => void;
}) {
  const { scan, rescan, live } = useStore();
  const t = useT();
  // A scan is running and nothing is saved yet: show it, not "nothing analysed".
  if (!scan && live)
    return (
      <section className="card flex flex-col gap-3 p-4" aria-label={t('page.scanRunning')}>
        <p className="muted text-sm">{t('page.scanRunning')}</p>
        <LiveScanPanel compact />
      </section>
    );
  if (!scan?.inventory)
    return (
      <Empty
        icon="layers"
        title={t('inv.none')}
        action={
          <button
            className="btn btn-primary mt-2"
            disabled={Boolean(live)}
            onClick={() => {
              void rescan('full');
              go('scan');
            }}
            data-testid="sb-run-smart"
          >
            {t('sb.runSmart')}
          </button>
        }
      >
        {t('sb.noneBody')}
      </Empty>
    );
  return (
    <Browser
      key={`${scan.scanId}:${scope}`}
      scan={scan}
      inv={scan.inventory}
      scope={scope}
      initialCategory={initialCategory}
      initialPath={initialPath}
      onScope={onScope}
    />
  );
}

function Browser({
  scan,
  inv,
  scope,
  initialCategory,
  initialPath,
  onScope,
}: {
  scan: ScanResult;
  inv: StorageInventory;
  scope: BrowseScope;
  initialCategory: StorageCategory | null;
  initialPath: string | null;
  onScope: (s: ExplorerScope) => void;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const ix = useMemo(() => new InventoryIndex(inv), [inv]);
  const acct = useMemo(() => storageAccounting(scan), [scan]);
  const [cat, setCat] = useState<StorageCategory | null>(initialCategory);
  const [path, setPath] = useState<string | null>(initialPath);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'map' | 'list'>(
    () => (localStorage.getItem('dsa-sb-view') as 'map' | 'list' | null) ?? 'map',
  );
  const [sort, setSort] = useState<SortKey>('size');
  const [minSize, setMinSize] = useState(0);
  const [by, setBy] = useState<'category' | 'folder'>('category');
  const [expandSmall, setExpandSmall] = useState(false);
  const [detail, setDetail] = useState<Entry | null>(null);
  useEffect(() => localStorage.setItem('dsa-sb-view', view), [view]);

  const trashPath = inv.trashPath ?? null;
  const trashBytes = acct.trashBytes;
  const searching = query.trim().length > 0;

  // What is shown here, each byte once.
  const entries: Entry[] = useMemo(() => {
    if (searching) return searchEntries(ix, query, scope, cat);
    if (scope === 'trash') {
      if (!trashPath || trashBytes === null) return [];
      return path && path !== trashPath
        ? folderEntries(ix, path)
        : trashEntries(ix, trashPath, trashBytes);
    }
    if (path) return folderEntries(ix, path, cat);
    if (cat) return categoryFolders(ix, cat);
    return by === 'category' ? categoryEntries(inv, scope) : rootEntries(ix);
  }, [ix, inv, query, searching, scope, cat, path, by, trashPath, trashBytes]);
  const shown = useMemo(
    () => entries.filter((e) => e.kind === 'rest' || e.bytes >= minSize),
    [entries, minSize],
  );
  const total = entries.reduce((a, e) => a + e.bytes, 0);
  const atTop = !searching && !path && !cat && scope !== 'trash';
  const grouped = useMemo(() => {
    if (!atTop || by !== 'category' || expandSmall) return { kept: shown, small: [] as Entry[] };
    const g = groupSmall(
      shown.map((e) => ({ ...e, value: e.bytes })),
      0.02,
      3,
    );
    return { kept: g.kept as Entry[], small: g.small as Entry[] };
  }, [shown, atTop, by, expandSmall]);

  const reset = () => {
    setCat(null);
    setPath(null);
    setQuery('');
    setExpandSmall(false);
  };
  const open = (e: Entry) => {
    if (e.kind === 'category') {
      setCat(e.category);
      setPath(null);
      return;
    }
    if (e.kind === 'folder' && e.navigable) {
      setQuery('');
      setPath(e.path);
      return;
    }
    if (e.kind === 'rest') {
      if (e.path && e.path !== path && ix.hasContents(e.path)) setPath(e.path);
      return;
    }
    setDetail(e);
  };
  const nameOf = (e: Entry) =>
    e.kind === 'category'
      ? scatLabel(t, e.category!)
      : e.kind === 'rest'
        ? e.path && e.path !== path
          ? t('sb.elsewhereIn', { name: baseName(e.path) })
          : path || scope === 'trash'
            ? t('sb.smallerItems')
            : t('sb.otherLocations')
        : e.name;
  const colorOf = (e: Entry) =>
    e.kind === 'rest'
      ? 'var(--cat-other)'
      : e.category
        ? categoryColor(e.category)
        : 'var(--cat-other)';

  const mapItems: SizeMapItem[] = [
    ...grouped.kept.map((e) => ({
      id: e.id,
      label: nameOf(e),
      value: e.bytes,
      color: colorOf(e),
      icon:
        e.kind === 'category'
          ? CATEGORY_ICON[e.category!]
          : e.kind === 'folder'
            ? ('folder' as const)
            : e.kind === 'file'
              ? ('file' as const)
              : undefined,
      quiet: e.kind === 'rest' && !(e.path && e.path !== path && ix.hasContents(e.path)),
      sub:
        e.kind === 'category' || (e.kind === 'folder' && e.navigable)
          ? t('sb.tileOpen')
          : e.kind === 'file' || e.kind === 'folder'
            ? t('sb.tileDetails')
            : undefined,
    })),
    ...(grouped.small.length
      ? [
          {
            id: SMALL_ID,
            label: t('sb.smallCategories', { count: grouped.small.length }),
            value: grouped.small.reduce((a, e) => a + e.bytes, 0),
            color: 'var(--cat-other)',
            icon: 'grid' as const,
            sub: t('sb.tileExpand'),
          },
        ]
      : []),
  ];
  const byId = useMemo(() => new Map(shown.map((e) => [e.id, e])), [shown]);
  const openId = (id: string) => {
    if (id === SMALL_ID) return setExpandSmall(true);
    const e = byId.get(id);
    if (e) open(e);
  };

  // Breadcrumbs: scope › category › folders from the inventory root.
  const scopeLabel = t(`sb.scope.${scope}` as MessageKey);
  const trail = path
    ? scope === 'trash' && trashPath
      ? trailFrom(path, trashPath)
      : ix.trail(path)
    : [];
  const here = searching
    ? t('sb.results', { count: shown.length })
    : path
      ? baseName(path)
      : cat
        ? scatLabel(t, cat)
        : scopeLabel;
  const filesHere = useMemo(
    () => (cat && !path && !searching ? inv.largestFiles.filter((f) => f.category === cat) : []),
    [inv, cat, path, searching],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="storage-browser" data-scope={scope}>
      {scope === 'trash' && <TrashHeader trashBytes={trashBytes} trashPath={trashPath} />}
      {scope === 'protected' && atTop && <Notice tone="info">{t('sb.protectedNote')}</Notice>}

      <div className="card flex flex-col gap-3 p-3" role="search">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            label={t('sb.search')}
            placeholder={t('sb.searchPlaceholder')}
            value={query}
            onChange={setQuery}
            className="min-w-48 flex-1"
          />
          <ToolbarSelect
            label={t('inv.category')}
            value={cat ?? ''}
            onChange={(v) => {
              setCat((v || null) as StorageCategory | null);
              setPath(null);
            }}
            showLabel
          >
            <option value="">{t('inv.anyCategory')}</option>
            {acct.byCategory
              .filter(
                (c) =>
                  c.allocatedBytes > 0 &&
                  (scope !== 'protected' || isProtectedCategory(c.category)),
              )
              .map((c) => (
                <option key={c.category} value={c.category}>
                  {scatLabel(t, c.category)}
                </option>
              ))}
          </ToolbarSelect>
          <ToolbarSelect
            label={t('inv.minSize')}
            value={minSize}
            onChange={(v) => setMinSize(Number(v))}
            showLabel
          >
            {MIN_SIZES.map((s) => (
              <option key={s} value={s}>
                {s ? `≥ ${bytes(s, 0)}` : t('inv.anySize')}
              </option>
            ))}
          </ToolbarSelect>
          <ToolbarSelect
            label={t('common.sortBy')}
            value={sort}
            onChange={(v) => setSort(v as SortKey)}
            showLabel
          >
            <option value="size">{t('col.size')}</option>
            <option value="name">{t('projects.sortName')}</option>
            <option value="modified">{t('projects.sortModified')}</option>
          </ToolbarSelect>
          <div className="ms-auto">
            <ViewToggle
              label={t('explorer.viewLabel')}
              value={view}
              onChange={setView}
              options={[
                { id: 'map', icon: 'treemap', label: t('sb.viewMap'), testId: 'sb-view-map' },
                { id: 'list', icon: 'list', label: t('sb.viewList'), testId: 'sb-view-list' },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <nav aria-label={t('explorer.breadcrumb')} data-testid="sb-breadcrumbs">
            <ol className="flex flex-wrap items-center gap-1">
              <li>
                <button className="linklike" onClick={reset} data-testid="sb-crumb-root">
                  {scopeLabel}
                </button>
              </li>
              {cat && (
                <li className="flex items-center gap-1">
                  <Icon name="chevron" size={12} className="subtle rtl:-scale-x-100" />
                  <button
                    className="linklike"
                    onClick={() => setPath(null)}
                    aria-current={!path ? 'location' : undefined}
                  >
                    {scatLabel(t, cat)}
                  </button>
                </li>
              )}
              {trail.map((p, i) => (
                <li key={p} className="flex min-w-0 items-center gap-1">
                  <Icon name="chevron" size={12} className="subtle rtl:-scale-x-100" />
                  <button
                    className="linklike max-w-[16rem] truncate"
                    onClick={() => setPath(p)}
                    aria-current={p === path ? 'location' : undefined}
                    title={dp(p)}
                  >
                    <bdi dir="ltr">{i === 0 ? dp(p) : baseName(p)}</bdi>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          {atTop && (
            <div className="seg" role="group" aria-label={t('sb.groupBy')}>
              <button
                type="button"
                aria-pressed={by === 'category'}
                onClick={() => setBy('category')}
                data-testid="sb-by-category"
              >
                <Icon name="grid" size={13} />
                {t('sb.byCategory')}
              </button>
              <button
                type="button"
                aria-pressed={by === 'folder'}
                onClick={() => setBy('folder')}
                data-testid="sb-by-folder"
              >
                <Icon name="folder" size={13} />
                {t('sb.byFolder')}
              </button>
            </div>
          )}
        </div>
      </div>

      <section className="card flex flex-col gap-3 p-4" aria-labelledby="sb-here">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sb-here" className="t-section flex min-w-0 items-center gap-2">
            {(path || cat) && !searching && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  if (path) {
                    const at = trail.indexOf(path);
                    setPath(at > 0 ? trail[at - 1]! : null);
                  } else setCat(null);
                }}
                aria-label={t('sb.up')}
                data-testid="sb-up"
              >
                <Icon name="arrowRight" size={14} className="-scale-x-100 rtl:scale-x-100" />
              </button>
            )}
            <span className="truncate" dir={path ? 'ltr' : undefined}>
              {here}
            </span>
          </h2>
          <span className="tabular text-sm" data-testid="sb-total">
            <span className="font-semibold">{bytes(total)}</span>{' '}
            <span className="muted">
              {searching
                ? t('sb.searchNote')
                : cat && !path
                  ? t('sb.catNote', { files: (inv.categories[cat]?.files ?? 0).toLocaleString() })
                  : t('sb.reportOnly')}
            </span>
          </span>
        </div>
        {shown.length === 0 ? (
          <p className="muted text-sm" data-testid="sb-empty">
            {searching ? t('sb.noMatch') : t('sb.nothingHere')}
          </p>
        ) : view === 'map' && !searching ? (
          <>
            <SizeMap
              items={mapItems}
              onOpen={openId}
              label={t('sb.mapLabel', { name: here })}
              height={340}
            />
            <Legend />
            {grouped.small.length > 0 && (
              <button
                className="linklike self-start text-sm"
                onClick={() => setExpandSmall(true)}
                data-testid="sb-expand-small"
              >
                {t('sb.showSmall', { count: grouped.small.length })}
              </button>
            )}
            {expandSmall && atTop && (
              <button className="linklike self-start text-sm" onClick={() => setExpandSmall(false)}>
                {t('sb.hideSmall')}
              </button>
            )}
          </>
        ) : (
          <EntryList
            entries={sortEntries(shown, sort)}
            nameOf={nameOf}
            colorOf={colorOf}
            onOpen={open}
            onDetails={setDetail}
            showPath={searching}
            currentPath={path}
          />
        )}
      </section>

      {filesHere.length > 0 && (
        <section className="card flex flex-col gap-2 p-4" aria-labelledby="sb-files-h">
          <h3 id="sb-files-h" className="t-section">
            {t('sb.largestFilesIn', { name: scatLabel(t, cat!) })}
          </h3>
          <EntryList
            entries={sortEntries(
              filesHere
                .filter((f) => f.allocatedBytes >= minSize)
                .map((f) => ({
                  id: `f:${f.path}`,
                  kind: 'file' as const,
                  name: baseName(f.path),
                  path: f.path,
                  bytes: f.allocatedBytes,
                  files: 1,
                  category: f.category,
                  modifiedAt: f.modifiedAt,
                  incomplete: false,
                  navigable: false,
                })),
              sort,
            )}
            nameOf={(e) => e.name}
            colorOf={colorOf}
            onOpen={setDetail}
            onDetails={setDetail}
            showPath
            currentPath={null}
            testId="sb-files"
          />
        </section>
      )}

      <EntryDetails
        entry={detail}
        name={detail ? nameOf(detail) : ''}
        scan={scan}
        parentBytes={total}
        onClose={() => setDetail(null)}
        onOpenFolder={(p) => {
          setDetail(null);
          setQuery('');
          setPath(p);
        }}
        canOpen={(p) => ix.hasContents(p)}
        onScope={onScope}
      />
    </div>
  );
}

function trailFrom(path: string, top: string): string[] {
  const out: string[] = [];
  for (let p: string | null = path; p; p = parentOf(p)) {
    out.unshift(p);
    if (p === top) break;
  }
  return out;
}

/** Group colour key (the same colours as the Overview storage map). */
function Legend() {
  const t = useT();
  const keys = Object.keys(GROUP_COLOR).map(
    (g) => [g, `sb.group.${g}`] as [keyof typeof GROUP_COLOR, MessageKey],
  );
  return (
    <ul className="muted flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t('sb.legend')}>
      {keys.map(([g, k]) => (
        <li key={g} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-sm"
            style={{ background: GROUP_COLOR[g] }}
          />
          {t(k)}
        </li>
      ))}
    </ul>
  );
}

const ROW = 52;
/** Virtualised list of entries with proportional size bars. */
function EntryList({
  entries,
  nameOf,
  colorOf,
  onOpen,
  onDetails,
  showPath,
  currentPath,
  testId = 'sb-list',
}: {
  entries: Entry[];
  nameOf: (e: Entry) => string;
  colorOf: (e: Entry) => string;
  onOpen: (e: Entry) => void;
  onDetails: (e: Entry) => void;
  showPath: boolean;
  currentPath: string | null;
  testId?: string;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const ref = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...entries.map((e) => e.bytes));
  const sum = entries.reduce((a, e) => a + e.bytes, 0);
  const { start, end } = useWindow(ref, entries.length, ROW, 6);
  const visible = entries.slice(start, end);
  return (
    <div
      ref={ref}
      className="sb-list overflow-auto"
      style={{ maxHeight: Math.min(entries.length * ROW + 2, 560) }}
      role="list"
      aria-label={t('sb.listLabel', { count: entries.length })}
      data-testid={testId}
    >
      <div style={{ height: entries.length * ROW, position: 'relative' }}>
        {visible.map((e, k) => {
          const i = start + k;
          const pct = sum > 0 ? (e.bytes / sum) * 100 : 0;
          const opens =
            e.kind === 'category' ||
            (e.kind === 'folder' && e.navigable) ||
            (e.kind === 'rest' && e.path !== null && e.path !== currentPath);
          return (
            <div
              key={e.id}
              role="listitem"
              className="sb-row"
              style={{ top: i * ROW, height: ROW }}
              data-testid="sb-row"
              data-kind={e.kind}
            >
              <button
                type="button"
                className="sb-row-main"
                onClick={() => (e.kind === 'rest' && !opens ? undefined : onOpen(e))}
                disabled={e.kind === 'rest' && !opens}
                aria-label={`${nameOf(e)}, ${bytes(e.bytes)}${opens ? `. ${t('sb.tileOpen')}` : ''}`}
              >
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md"
                  style={{
                    background: `color-mix(in srgb, ${colorOf(e)} 18%, transparent)`,
                    color: colorOf(e),
                  }}
                  aria-hidden="true"
                >
                  <Icon
                    name={
                      e.kind === 'category'
                        ? CATEGORY_ICON[e.category!]
                        : e.kind === 'folder'
                          ? 'folder'
                          : e.kind === 'file'
                            ? 'file'
                            : 'grid'
                    }
                    size={14}
                  />
                </span>
                <span className="min-w-0 flex-1 text-start">
                  <span
                    className={`block truncate text-sm ${e.kind === 'rest' ? 'muted italic' : 'font-medium'}`}
                    dir={e.kind === 'folder' || e.kind === 'file' ? 'ltr' : undefined}
                  >
                    {nameOf(e)}
                    {opens && (
                      <Icon
                        name="chevron"
                        size={12}
                        className="subtle ms-1 inline rtl:-scale-x-100"
                      />
                    )}
                  </span>
                  <span className="subtle block truncate text-xs">
                    {showPath && e.path ? (
                      <bdi dir="ltr">{dp(parentOf(e.path))}</bdi>
                    ) : (
                      [
                        e.category && e.kind !== 'category' ? scatLabel(t, e.category) : null,
                        e.files !== null && e.kind !== 'file'
                          ? t('cov.files', { count: e.files.toLocaleString() })
                          : null,
                        e.modifiedAt ? ago(e.modifiedAt) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    )}
                  </span>
                </span>
                <span className="sb-row-size">
                  <span className="sb-bar" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.max(0.5, (e.bytes / max) * 100)}%`,
                        background: colorOf(e),
                      }}
                    />
                  </span>
                  <span className="tabular whitespace-nowrap text-sm">
                    {e.incomplete ? '≥ ' : ''}
                    {bytes(e.bytes)}
                  </span>
                  <span className="subtle tabular hidden w-12 text-end text-xs sm:inline">
                    {pct >= 0.1 ? `${pct.toFixed(pct >= 10 ? 0 : 1)}%` : '<0.1%'}
                  </span>
                </span>
              </button>
              {(e.kind === 'folder' || e.kind === 'file') && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost shrink-0"
                  onClick={() => onDetails(e)}
                  aria-label={t('common.detailsFor', { name: e.name })}
                  data-testid="sb-row-details"
                >
                  {t('common.details')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Details of a folder or file: size, category, cleanup status, preview and actions. */
function EntryDetails({
  entry,
  name,
  scan,
  parentBytes,
  onClose,
  onOpenFolder,
  canOpen,
  onScope,
}: {
  entry: Entry | null;
  name: string;
  scan: ScanResult;
  parentBytes: number;
  onClose: () => void;
  onOpenFolder: (p: string) => void;
  canOpen: (p: string) => boolean;
  onScope: (s: ExplorerScope) => void;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [entry]);
  const candidate: Candidate | undefined = entry?.path
    ? scan.candidates.find((c) => c.path === entry.path)
    : undefined;
  const posture = entry?.category ? CATEGORY_POSTURE[entry.category] : null;
  return (
    <Modal
      open={Boolean(entry)}
      onClose={onClose}
      title={name}
      variant="drawer"
      testId="sb-details"
      subtitle={entry?.path ? <bdi dir="ltr">{dp(entry.path)}</bdi> : undefined}
    >
      {entry && (
        <div className="flex flex-col gap-4">
          {candidate && thumbnailable(candidate) && (
            <MediaThumb c={candidate} className="sb-preview" />
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="muted">{t('col.size')}</dt>
            <dd className="tabular font-semibold" data-testid="sb-details-size">
              {entry.incomplete ? '≥ ' : ''}
              {bytes(entry.bytes)}
              {parentBytes > 0 && (
                <span className="muted font-normal">
                  {' '}
                  · {t('sb.shareHere', { pct: ((entry.bytes / parentBytes) * 100).toFixed(1) })}
                </span>
              )}
            </dd>
            <dt className="muted">{t('sb.kind')}</dt>
            <dd>{t(entry.kind === 'file' ? 'sb.kindFile' : 'sb.kindFolder')}</dd>
            {entry.files !== null && entry.kind === 'folder' && (
              <>
                <dt className="muted">{t('sb.filesInside')}</dt>
                <dd className="tabular">{entry.files.toLocaleString()}</dd>
              </>
            )}
            {entry.category && (
              <>
                <dt className="muted">
                  {entry.kind === 'folder' ? t('sb.mostlyCategory') : t('col.category')}
                </dt>
                <dd className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ background: categoryColor(entry.category) }}
                  />
                  {scatLabel(t, entry.category)}
                  <span className="muted">
                    · {t(`sb.group.${CATEGORY_GROUP[entry.category]}` as MessageKey)}
                  </span>
                </dd>
              </>
            )}
            {entry.modifiedAt && (
              <>
                <dt className="muted">{t('col.modified')}</dt>
                <dd>{ago(entry.modifiedAt)}</dd>
              </>
            )}
          </dl>
          <div className="panel-quiet flex flex-col gap-1.5 p-3" data-testid="sb-details-status">
            {candidate ? (
              <>
                <p className="font-medium">
                  {candidate.eligible ? t('sb.isCandidate') : t('sb.isRecognised')}
                </p>
                <p className="muted text-xs">{candidate.displayName}</p>
                <button
                  className="btn btn-sm self-start"
                  onClick={() => {
                    onClose();
                    onScope('candidates');
                  }}
                  data-testid="sb-to-candidates"
                >
                  {t('sb.openCandidates')}
                </button>
              </>
            ) : entry.category === 'trash' ? (
              <p>{t('trash.notCandidate')}</p>
            ) : (
              <>
                <p className="font-medium">{t('sb.notCandidate')}</p>
                <p className="muted text-xs">
                  {posture ? t(`posture.${posture}` as MessageKey) : t('sb.reportOnly')}
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {entry.kind === 'folder' && entry.path && canOpen(entry.path) && (
              <button
                className="btn btn-primary"
                onClick={() => onOpenFolder(entry.path!)}
                data-testid="sb-open-folder"
              >
                <Icon name="folder" size={14} />
                {t('sb.openFolder')}
              </button>
            )}
            <RevealButton path={entry.path} name={name} />
            {entry.path && (
              <button
                className="btn"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(entry.path!)
                    .then(() => setCopied(true))
                    .catch(() => setCopied(false));
                }}
                data-testid="sb-copy-path"
              >
                {copied ? t('sb.copied') : t('sb.copyPath')}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Trash: measured size, what it means, and how to look at it. Never emptied from here. */
function TrashHeader({
  trashBytes,
  trashPath,
}: {
  trashBytes: number | null;
  trashPath: string | null;
}) {
  const t = useT();
  const { session } = useStore();
  return (
    <section
      className="card flex flex-col gap-3 p-4"
      data-testid="trash-panel"
      aria-labelledby="trash-h"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
          style={{ background: 'var(--surface-3)', color: 'var(--ink-2)' }}
          aria-hidden="true"
        >
          <Icon name="trash" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="trash-h" className="t-section">
            {t('trash.title')}
          </h2>
          <p className="muted text-sm">
            {trashBytes === null ? t('trash.notMeasured') : t('trash.stillUsesSpace')}
          </p>
        </div>
        <div className="tabular text-2xl font-bold" data-testid="trash-size">
          {trashBytes === null ? '—' : bytes(trashBytes)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {trashBytes !== null && trashPath && (
          <RevealButton path={trashPath} name={t('trash.title')} />
        )}
        <span className="subtle text-xs">{t('trash.notCandidate')}</span>
      </div>
      {trashBytes === null && session?.platform === 'darwin' && (
        <div className="panel-quiet px-3 py-2">
          <ExtendedAccessControl compact />
        </div>
      )}
    </section>
  );
}
