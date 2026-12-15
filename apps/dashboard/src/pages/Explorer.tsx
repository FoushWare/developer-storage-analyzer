import { RevealButton } from '../components/RevealButton';
import { CandidateDetails } from '../components/CandidateDetails';
import { useMemo, useState } from 'react';
import type { Candidate, RiskLevel } from '@dsa/contracts';
import { useStore } from '../store';
import { LiveScanPanel } from '../components/LiveScan';
import { useDisplayPath } from '../privacy';
import {
  DEVELOPER_CATEGORIES,
  bytes,
  CATEGORY_LABELS,
  familyOf,
  RISKS,
  sizeLabel,
} from '../format';
import { Empty, RiskBadge, SearchField, ToolbarSelect, ViewToggle } from '../components/ui';
import { Icon } from '../components/Icon';
import { FileBrowser } from '../components/FileBrowser';
import { InventoryExplorer } from '../components/InventoryExplorer';
import { OriginBadge, SelectionControls } from '../components/Recommended';
import { StorageTreemap } from '../components/StorageTreemap';
import { currentLocale, intlLocale, useT } from '../i18n';

type SortKey = 'size' | 'name' | 'risk' | 'modified';
type Tab = 'storage' | 'files' | 'candidates';
const MIN_SIZES = [0, 1e6, 1e7, 1e8, 1e9];

export function Explorer({ go }: { go: (p: string) => void }) {
  const { scan } = useStore();
  // The storage inventory opens first when the last scan has one (deep / full disk scans).
  const [tab, setTab] = useState<Tab>(
    () =>
      (localStorage.getItem('dsa-explorer-tab') as Tab | null) ??
      (scan?.inventory ? 'storage' : 'candidates'),
  );
  const [detail, setDetail] = useState<Candidate | null>(null);
  const t = useT();
  const pick = (next: Tab) => {
    setTab(next);
    localStorage.setItem('dsa-explorer-tab', next);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="seg" role="tablist" aria-label={t('explorer.view')}>
          <button
            role="tab"
            id="tab-storage"
            aria-selected={tab === 'storage'}
            aria-controls="panel-explorer"
            onClick={() => pick('storage')}
            data-testid="tab-storage"
          >
            <Icon name="layers" size={14} />
            {t('explorer.storage')}
          </button>
          <button
            role="tab"
            id="tab-candidates"
            aria-selected={tab === 'candidates'}
            aria-controls="panel-explorer"
            onClick={() => pick('candidates')}
          >
            <Icon name="sparkle" size={14} />
            {t('overview.candidates')}
          </button>
          <button
            role="tab"
            id="tab-files"
            aria-selected={tab === 'files'}
            aria-controls="panel-explorer"
            onClick={() => pick('files')}
          >
            <Icon name="folder" size={14} />
            {t('explorer.files')}
          </button>
        </div>
        <p className="muted text-sm">
          {tab === 'files'
            ? t('explorer.filesDesc')
            : tab === 'storage'
              ? t('explorer.storageDesc')
              : t('explorer.candidatesDesc')}
        </p>
      </div>
      <div id="panel-explorer" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'storage' ? (
          <InventoryExplorer go={go} />
        ) : tab === 'files' ? (
          <FileBrowser onDetails={setDetail} />
        ) : (
          <CandidatesView go={go} onDetails={setDetail} />
        )}
      </div>
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function CandidatesView({
  go,
  onDetails: setDetail,
}: {
  go: (p: string) => void;
  onDetails: (c: Candidate) => void;
}) {
  const { scan, selection, toggle, setSelection, originOf, live } = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [risk, setRisk] = useState('');
  const [minSize, setMinSize] = useState(0);
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('size');
  const [group, setGroup] = useState<'none' | 'category' | 'project'>('none');
  const [view, setView] = useState<'table' | 'treemap'>('table');
  const dp = useDisplayPath();
  const t = useT();

  const rows = useMemo(() => {
    if (!scan) return [];
    const needle = q.trim().toLowerCase();
    const list = scan.candidates.filter(
      (c) =>
        !c.personalData &&
        (!needle ||
          c.displayName.toLowerCase().includes(needle) ||
          (c.path ?? '').toLowerCase().includes(needle) ||
          c.scannerId.includes(needle)) &&
        (!cat || c.category === cat) &&
        (!risk || c.risk === risk) &&
        (c.sizes.allocatedBytes ?? 0) >= minSize &&
        (!eligibleOnly || c.eligible),
    );
    const order: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, protected: 3 };
    list.sort((a, b) =>
      sort === 'name'
        ? a.displayName.localeCompare(b.displayName)
        : sort === 'risk'
          ? order[a.risk] - order[b.risk]
          : sort === 'modified'
            ? Date.parse(b.modifiedAt ?? '0') - Date.parse(a.modifiedAt ?? '0')
            : (b.sizes.allocatedBytes ?? -1) - (a.sizes.allocatedBytes ?? -1),
    );
    return list;
  }, [scan, q, cat, risk, minSize, eligibleOnly, sort]);

  const groups = useMemo(() => {
    if (group === 'none') return [{ key: 'all', label: '', items: rows }];
    const m = new Map<string, Candidate[]>();
    for (const r of rows) {
      const k =
        group === 'category'
          ? CATEGORY_LABELS[r.category]
          : (r.project?.name ?? t('explorer.noProject'));
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()]
      .map(([k, items]) => ({ key: k, label: k, items }))
      .sort((a, b) => total(b.items) - total(a.items));
  }, [rows, group, t]);

  if (!scan && live)
    return (
      <section className="card flex flex-col gap-3 p-4" aria-label={t('page.scanRunning')}>
        <p className="muted text-sm">{t('page.scanRunning')}</p>
        <LiveScanPanel compact />
      </section>
    );
  if (!scan)
    return (
      <Empty
        title={t('common.noScanResults')}
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            {t('common.startScan')}
          </button>
        }
      />
    );

  const selectedInView = rows.filter((r) => selection.has(r.id)).length;
  // Category rail: every developer category that has items, with size and count.
  const dev = scan.candidates.filter((c) => !c.personalData);
  const catStats = DEVELOPER_CATEGORIES.map((c) => {
    const items = dev.filter((x) => x.category === c);
    return { c, count: items.length, size: total(items) };
  })
    .filter((x) => x.count > 0)
    .sort((a, b) => b.size - a.size);
  const activeFilters = [risk, minSize, eligibleOnly].filter(Boolean).length;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
      <nav
        aria-label={t('explorer.categories')}
        className="card p-2 lg:sticky lg:top-0"
        data-testid="category-rail"
      >
        <ul className="flex flex-row flex-wrap gap-0.5 lg:flex-col">
          <li>
            <button className="rail-item" aria-pressed={cat === ''} onClick={() => setCat('')}>
              <Icon name="layers" size={15} />
              <span className="flex-1 truncate">{t('explorer.allCategories')}</span>
              <span className="subtle tabular text-xs">{bytes(total(dev))}</span>
            </button>
          </li>
          {catStats.map((x) => (
            <li key={x.c}>
              <button
                className="rail-item"
                aria-pressed={cat === x.c}
                data-category={x.c}
                onClick={() => setCat(cat === x.c ? '' : x.c)}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: familyOf(x.c).color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{CATEGORY_LABELS[x.c]}</span>
                  <span className="subtle tabular block text-[11px] font-normal">
                    {t('explorer.railTitle', { count: x.count, size: bytes(x.size) })}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="card flex flex-col gap-3 p-3" role="search">
          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              label={t('common.search')}
              placeholder={t('explorer.searchPlaceholder')}
              value={q}
              onChange={setQ}
              className="min-w-48 flex-1"
            />
            <ToolbarSelect label={t('col.risk')} value={risk} onChange={setRisk} showLabel>
              <option value="">{t('common.all')}</option>
              {RISKS.map((r) => (
                <option key={r} value={r}>
                  {r === 'protected' ? t('risk.protected') : t(`risk.${r}`)}
                </option>
              ))}
            </ToolbarSelect>
            <ToolbarSelect
              label={t('explorer.minSize')}
              value={minSize}
              onChange={(v) => setMinSize(Number(v))}
              showLabel
            >
              {MIN_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s ? `≥ ${bytes(s, 0)}` : t('explorer.any')}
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
              <option value="risk">{t('col.risk')}</option>
              <option value="modified">{t('projects.sortModified')}</option>
            </ToolbarSelect>
            <ToolbarSelect
              label={t('explorer.groupBy')}
              value={group}
              onChange={(v) => setGroup(v as typeof group)}
              showLabel
            >
              <option value="none">{t('explorer.none')}</option>
              <option value="category">{t('col.category')}</option>
              <option value="project">{t('col.project')}</option>
            </ToolbarSelect>
            <label className="chip cursor-pointer py-1 text-xs">
              <input
                type="checkbox"
                checked={eligibleOnly}
                onChange={(e) => setEligibleOnly(e.target.checked)}
              />
              {t('explorer.cleanableOnly')}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
            <nav aria-label={t('explorer.breadcrumb')} className="flex items-center gap-1">
              <button className="linklike" onClick={() => setCat('')}>
                {t('explorer.allCategories')}
              </button>
              {cat && (
                <>
                  <Icon name="chevron" size={12} className="subtle rtl:-scale-x-100" />
                  <span aria-current="location" className="font-medium">
                    {CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS]}
                  </span>
                </>
              )}
            </nav>
            <span className="muted tabular">
              {t('explorer.count', {
                n: rows.length,
                total: scan.candidates.length,
                size: bytes(total(rows)),
              })}
            </span>
            {activeFilters > 0 && (
              <button
                className="linklike"
                onClick={() => {
                  setRisk('');
                  setMinSize(0);
                  setEligibleOnly(false);
                }}
              >
                {t('explorer.resetFilters', { n: activeFilters })}
              </button>
            )}
            <div className="ms-auto">
              <ViewToggle
                label={t('explorer.viewLabel')}
                value={view}
                onChange={setView}
                options={[
                  { id: 'table', icon: 'list', label: t('explorer.table') },
                  { id: 'treemap', icon: 'treemap', label: t('treemap.label') },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <SelectionControls candidates={scan?.candidates ?? []} />
          <span className="muted text-xs">
            {t('explorer.selectedInView', { n: selectedInView })}
          </span>
          <span className="ms-auto flex flex-wrap gap-1">
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                setSelection([
                  ...selection,
                  ...rows.filter((r) => r.eligible && r.risk === 'low').map((r) => r.id),
                ])
              }
            >
              {t('explorer.selectLowRisk')}
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                setSelection([...selection].filter((id) => !rows.some((r) => r.id === id)))
              }
            >
              {t('explorer.clearView')}
            </button>
          </span>
        </div>

        {view === 'treemap' ? (
          <div className="card p-3">
            <StorageTreemap items={rows} onDetails={setDetail} />
          </div>
        ) : rows.length === 0 ? (
          <Empty icon="filter" title={t('explorer.noMatch')} />
        ) : (
          groups.map((g) => (
            <section
              key={g.key}
              className="card relative overflow-x-auto"
              aria-label={g.label || t('col.items')}
            >
              {g.label && (
                <h3
                  className="border-b px-4 py-2 text-sm font-semibold"
                  style={{ borderColor: 'var(--hair)' }}
                >
                  {g.label}{' '}
                  <span className="muted font-normal">
                    · {t('treemap.items', { count: g.items.length })} · {bytes(total(g.items))}
                  </span>
                </h3>
              )}
              <table className="data tabular w-full table-fixed">
                <thead>
                  <tr>
                    <th scope="col" className="w-8">
                      <span className="sr-only">{t('common.select')}</span>
                    </th>
                    <th scope="col">{t('col.item')}</th>
                    <th scope="col" className="w-24 text-end">
                      {t('col.onDisk')}
                    </th>
                    <th scope="col" className="hidden w-28 text-end xl:table-cell">
                      {t('projects.sortReclaimable')}
                    </th>
                    <th scope="col" className="w-28">
                      {t('col.risk')}
                    </th>
                    <th scope="col" className="hidden w-28 2xl:table-cell">
                      {t('col.modified')}
                    </th>
                    <th scope="col" className="w-[9.5rem]">
                      <span className="sr-only">{t('common.details')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {g.items.map((c) => (
                    <tr
                      key={c.id}
                      className={originOf(c.id) === 'recommended' ? 'row-rec' : undefined}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={t('common.selectItem', { name: c.displayName })}
                          checked={selection.has(c.id)}
                          disabled={!c.eligible}
                          onChange={(e) => toggle(c.id, e.target.checked)}
                          title={c.eligible ? undefined : t('explorer.reportOrProtected')}
                        />
                      </td>
                      <td className="min-w-0">
                        <div className="flex items-center gap-2 font-medium">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: familyOf(c.category).color }}
                          />
                          <span className="min-w-0 truncate">{c.displayName}</span>
                          {c.personalData && (
                            <span className="chip shrink-0 font-normal">
                              {t('explorer.personal')}
                            </span>
                          )}
                          <span className="shrink-0 font-normal">
                            <OriginBadge id={c.id} />
                          </span>
                        </div>
                        <div
                          className="subtle truncate ps-4 text-xs"
                          title={dp(c.path ?? c.resourceId ?? '')}
                        >
                          {c.path ? dp(c.path) : c.resourceId}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-end">{sizeLabel(c)}</td>
                      <td className="hidden whitespace-nowrap text-end xl:table-cell">
                        {c.eligible ? (
                          bytes(c.sizes.reclaimableBytes)
                        ) : (
                          <span className="subtle" title={t('explorer.reportOrProtected')}>
                            —
                          </span>
                        )}
                      </td>
                      <td>
                        <RiskBadge risk={c.risk} />
                      </td>
                      <td className="muted hidden whitespace-nowrap text-xs 2xl:table-cell">
                        {c.modifiedAt
                          ? new Date(c.modifiedAt).toLocaleDateString(intlLocale(currentLocale()))
                          : '—'}
                      </td>
                      <td>
                        <span className="flex items-center justify-end gap-1">
                          <button
                            className="btn btn-sm"
                            onClick={() => setDetail(c)}
                            aria-label={t('common.detailsFor', { name: c.displayName })}
                          >
                            {t('common.details')}
                          </button>
                          <RevealButton path={c.path} name={c.displayName} compact />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function total(items: Candidate[]) {
  return items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
}

export { CandidateDetails };
