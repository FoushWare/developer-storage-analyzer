import { useEffect, useMemo, useState } from 'react';
import type {
  ApplicationInventory,
  AppEligibility,
  AppRemovalPlan,
  AppRemovalReport,
  InstalledApplication,
} from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { ago, bytes, when } from '../format';
import { useDisplayPath } from '../privacy';
import {
  Empty,
  Modal,
  Notice,
  PageActions,
  ProgressBar,
  SearchField,
  ToolbarSelect,
  ViewToggle,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { AppIcon } from '../components/AppIcon';
import { RestartNotice } from '../components/RestartNotice';
import { ltr, t, useT, type MessageKey } from '../i18n';

type Sort = 'size' | 'last-used' | 'uses' | 'name';
type Filter = 'all' | AppEligibility;

const ELIGIBILITY: Record<AppEligibility, { label: MessageKey; color: string }> = {
  removable: { label: 'apps.removable', color: 'var(--good-ink)' },
  review: { label: 'apps.review', color: 'var(--warning)' },
  protected: { label: 'risk.protected', color: 'var(--protected)' },
};

const SOURCE: Record<InstalledApplication['source'], MessageKey> = {
  apple: 'apps.sourceApple',
  'app-store': 'apps.sourceAppStore',
  homebrew: 'apps.sourceHomebrew',
  other: 'apps.sourceOther',
};

/** Unknown sorts last in both directions: missing evidence is never treated as "old". */
function compare(sort: Sort) {
  return (a: InstalledApplication, b: InstalledApplication): number => {
    const unknownLast = (x: number | null, y: number | null, asc: boolean) =>
      x === null && y === null ? 0 : x === null ? 1 : y === null ? -1 : asc ? x - y : y - x;
    switch (sort) {
      case 'size':
        return unknownLast(a.sizeBytes, b.sizeBytes, false) || a.name.localeCompare(b.name);
      case 'last-used':
        return (
          unknownLast(
            a.lastUsedAt ? Date.parse(a.lastUsedAt) : null,
            b.lastUsedAt ? Date.parse(b.lastUsedAt) : null,
            true,
          ) || a.name.localeCompare(b.name)
        );
      case 'uses':
        return unknownLast(a.useCount, b.useCount, true) || a.name.localeCompare(b.name);
      default:
        return a.name.localeCompare(b.name);
    }
  };
}

function sizeText(a: InstalledApplication): string {
  return a.sizeBytes === null
    ? t('apps.unknown')
    : ltr(`${a.sizeAccuracy === 'partial' ? '≥ ' : ''}${bytes(a.sizeBytes)}`);
}

/** Removable / review / protected, as icon + label + colour (never colour alone). */
function StateChip({ a }: { a: InstalledApplication }) {
  const e = ELIGIBILITY[a.eligibility];
  const t = useT();
  const icon =
    a.eligibility === 'removable' ? 'check' : a.eligibility === 'review' ? 'warning' : 'lock';
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: `color-mix(in srgb, ${e.color} 14%, transparent)` }}
    >
      <Icon name={icon} size={12} style={{ color: e.color }} />
      {t(e.label)}
    </span>
  );
}

export function lastUsedLabel(a: InstalledApplication): string {
  return a.lastUsedAt ? `${ago(a.lastUsedAt)}` : t('apps.unknown');
}

function AppDetails({ a }: { a: InstalledApplication }) {
  const { session } = useStore();
  const display = useDisplayPath();
  const [msg, setMsg] = useState<string | null>(null);
  const t = useT();
  const unknown = t('apps.unknown');
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="app-details">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="muted">{t('details.location')}</dt>
        <dd className="font-mono text-xs break-all" dir="ltr">
          {display(a.path)}
        </dd>
        <dt className="muted">{t('apps.bundleId')}</dt>
        <dd className="font-mono text-xs" dir={a.bundleId ? 'ltr' : undefined}>
          {a.bundleId ?? unknown}
        </dd>
        <dt className="muted">{t('apps.version')}</dt>
        <dd>{a.version ?? unknown}</dd>
        <dt className="muted">{t('apps.lastUsed')}</dt>
        <dd>
          {a.lastUsedAt ? when(a.lastUsedAt) : unknown}{' '}
          <span className="muted text-xs">{t('apps.fromSpotlight')}</span>
        </dd>
        <dt className="muted">{t('apps.timesOpened')}</dt>
        <dd>{a.useCount ?? unknown}</dd>
        <dt className="muted">{t('apps.appData')}</dt>
        <dd>
          {a.associatedDataBytes === null
            ? t('apps.noneFound')
            : t('apps.appDataSize', {
                size: ltr(`~ ${bytes(a.associatedDataBytes)}`),
                count: a.associatedDataPaths.length,
              })}
        </dd>
      </dl>
      <ul className="list-disc ps-5">
        {a.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {a.instructions && <Notice tone="info">{a.instructions}</Notice>}
      {session?.revealSupported && (
        <div>
          <button
            className="btn"
            onClick={() =>
              api
                .reveal(a.path)
                .then(() => setMsg(t('details.revealed')))
                .catch((e: Error) => setMsg(e.message))
            }
          >
            {t('personal.reveal')}
          </button>
          {msg && <span className="muted ms-2 text-xs">{msg}</span>}
        </div>
      )}
    </div>
  );
}

export function Applications() {
  const { scan } = useStore();
  const [inv, setInv] = useState<ApplicationInventory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('size');
  const [open, setOpen] = useState<string | null>(null);
  const [view, setViewState] = useState<'list' | 'grid'>(
    () => (localStorage.getItem('dsa-apps-view') as 'list' | 'grid') ?? 'list',
  );
  const setView = (v: 'list' | 'grid') => {
    setViewState(v);
    localStorage.setItem('dsa-apps-view', v);
  };
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<AppRemovalPlan | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<AppRemovalReport | null>(null);
  const [restart, setRestart] = useState(false);
  const t = useT();

  const load = async (refresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.applications(refresh);
      setInv(next);
      // Keep only ticks that still point at removable apps.
      setPicked(
        (cur) =>
          new Set(
            [...cur].filter((id) =>
              next.apps.some((a) => a.id === id && a.eligibility === 'removable'),
            ),
          ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load(false);
  }, []);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (inv?.apps ?? [])
      .filter((a) => filter === 'all' || a.eligibility === filter)
      .filter(
        (a) =>
          !term ||
          a.name.toLowerCase().includes(term) ||
          (a.bundleId ?? '').toLowerCase().includes(term),
      )
      .sort(compare(sort));
  }, [inv, q, filter, sort]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!inv)
    return (
      <Empty icon="applications" title={t('apps.loading')}>
        {loading && <ProgressBar indeterminate />}
      </Empty>
    );
  if (!inv.supported) return <Empty title={t('apps.macOnly')}>{inv.warnings.join(' ')}</Empty>;

  const review = async () => {
    setError(null);
    setReport(null);
    try {
      setTyped('');
      setPlan(await api.planAppRemoval([...picked]));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const remove = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const r = await api.removeApps(plan.planId, typed);
      setReport(r);
      setPlan(null);
      // Apps went to the Trash: tell the user to restart to see the new free space.
      if (r.results.some((x) => x.status === 'moved-to-trash')) setRestart(true);
      setPicked(new Set());
      await load(true);
    } catch (e) {
      setError((e as Error).message);
      setPlan(null);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const counts = (e: AppEligibility) => inv.apps.filter((a) => a.eligibility === e).length;
  const total = inv.apps.reduce((s, a) => s + (a.sizeBytes ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <RestartNotice open={restart} onClose={() => setRestart(false)} movedToTrash />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        {scan?.inventory && (
          // Two measurements, named: installed apps (the apps themselves) and what the deep
          // scan measured in application folders and app data.
          <p className="muted tabular text-sm" data-testid="apps-scope">
            {t('apps.scope', {
              listed: bytes(total),
              count: inv.apps.length,
              apps: bytes(scan.inventory.categories.applications?.allocatedBytes ?? 0),
              data: bytes(scan.inventory.categories['app-support']?.allocatedBytes ?? 0),
            })}
          </p>
        )}
        <p className="subtle flex items-center gap-1.5" role="note">
          <Icon name="shield" size={14} className="shrink-0" />
          {t('apps.notice')}
        </p>
      </div>
      {report && (
        <Notice tone={report.results.some((r) => r.status === 'failed') ? 'warning' : 'success'}>
          <div data-testid="app-removal-report">
            {report.results.map((r) => (
              <div key={r.appId}>
                {r.name}:{' '}
                {r.status === 'moved-to-trash'
                  ? t('apps.moved')
                  : `${r.status === 'failed' ? t('status.failed') : t('apps.notMoved')}: ${r.reason}`}
              </div>
            ))}
            <div className="muted mt-1 text-xs">{t('apps.freedNote')}</div>
          </div>
        </Notice>
      )}
      {inv.usageLimited && (
        <Notice tone="warning">
          <div data-testid="apps-usage-limited">
            {t(
              inv.spotlightIndexing === 'disabled'
                ? 'apps.usageLimitedIndexingOff'
                : 'apps.usageLimitedMostMissing',
              { withDate: inv.usageWithDate, checked: inv.usageChecked },
            )}
          </div>
        </Notice>
      )}
      {inv.warnings.length > 0 && (
        <Notice tone="warning">
          {inv.warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </Notice>
      )}
      <PageActions>
        <button className="btn" onClick={() => load(true)} disabled={loading}>
          <Icon name="refresh" size={14} />
          {loading ? t('apps.refreshing') : t('apps.refresh')}
        </button>
        <button className="btn btn-primary" onClick={review} disabled={picked.size === 0}>
          <Icon name="trash" size={14} />
          {t('apps.reviewRemoval', { n: picked.size })}
        </button>
      </PageActions>
      <div
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        role="group"
        aria-label={t('files.show')}
      >
        {(
          [
            ['all', 'applications', t('apps.all'), inv.apps.length, 'var(--accent)'],
            ['removable', 'check', t('apps.removable'), counts('removable'), 'var(--good)'],
            ['review', 'warning', t('apps.review'), counts('review'), 'var(--warning)'],
            ['protected', 'lock', t('risk.protected'), counts('protected'), 'var(--protected)'],
          ] as const
        ).map(([id, icon, label, n, color]) => (
          <button
            key={id}
            className="card kpi text-start"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            style={
              filter === id ? { borderColor: color, boxShadow: `0 0 0 1px ${color}` } : undefined
            }
          >
            <span
              className="kpi-icon"
              style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
            >
              <Icon name={icon} size={19} />
            </span>
            <span className="min-w-0">
              <span className="muted block truncate text-xs font-medium">{label}</span>
              <span className="t-figure block">{n}</span>
            </span>
          </button>
        ))}
      </div>
      <section
        className="card min-w-0"
        aria-label={t('apps.title', { count: inv.apps.length, size: bytes(total) })}
      >
        <div
          className="flex flex-wrap items-center gap-2 border-b p-3"
          style={{ borderColor: 'var(--hair)' }}
        >
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="t-section">
              {t('apps.title', { count: inv.apps.length, size: bytes(total) })}
            </h2>
            <p className="subtle text-xs">
              {t('apps.desc', {
                removable: counts('removable'),
                review: counts('review'),
                protected: counts('protected'),
                ago: ago(inv.generatedAt),
              })}
            </p>
          </div>
          <SearchField
            label={t('common.search')}
            placeholder={t('apps.searchPlaceholder')}
            value={q}
            onChange={setQ}
            className="w-56"
          />
          <ToolbarSelect
            label={t('common.sortBy')}
            value={sort}
            onChange={(v) => setSort(v as Sort)}
            showLabel
          >
            <option value="size">{t('apps.sortSize')}</option>
            <option value="last-used">{t('apps.sortLastUsed')}</option>
            <option value="uses">{t('apps.sortUses')}</option>
            <option value="name">{t('projects.sortName')}</option>
          </ToolbarSelect>
          <ViewToggle
            label={t('mediaPage.view')}
            value={view}
            onChange={setView}
            options={[
              { id: 'list', icon: 'list', label: t('mediaPage.list') },
              { id: 'grid', icon: 'grid', label: t('mediaPage.grid') },
            ]}
          />
        </div>
        {rows.length === 0 ? (
          <p className="muted p-4 text-sm">{t('apps.noMatch')}</p>
        ) : view === 'grid' ? (
          <ul
            className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
            aria-label={t('apps.tableLabel')}
          >
            {rows.map((a) => (
              <li
                key={a.id}
                className="panel-quiet flex flex-col gap-2 p-3"
                data-selected={picked.has(a.id)}
                style={picked.has(a.id) ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
              >
                <div className="flex items-center gap-3">
                  <AppIcon name={a.name} seed={a.bundleId ?? a.name} id={a.id} size={40} />
                  <div className="min-w-0 flex-1">
                    <button
                      className="block max-w-full truncate text-start font-semibold hover:underline"
                      onClick={() => setOpen(open === a.id ? null : a.id)}
                      aria-expanded={open === a.id}
                    >
                      {a.name}
                    </button>
                    <span className="subtle block truncate text-xs">{t(SOURCE[a.source])}</span>
                  </div>
                  {a.eligibility === 'removable' && (
                    <input
                      type="checkbox"
                      checked={picked.has(a.id)}
                      onChange={() => toggle(a.id)}
                      aria-label={t('apps.selectAria', { name: a.name })}
                    />
                  )}
                </div>
                <dl className="tabular grid grid-cols-2 gap-1 text-xs">
                  <dt className="muted">{t('col.size')}</dt>
                  <dd className="text-end font-medium">{sizeText(a)}</dd>
                  <dt className="muted">{t('apps.lastUsed')}</dt>
                  <dd className="text-end">{lastUsedLabel(a)}</dd>
                </dl>
                <div className="flex flex-wrap items-center gap-1">
                  <StateChip a={a} />
                  {a.running && <span className="chip">{t('apps.running')}</span>}
                </div>
                {open === a.id && <AppDetails a={a} />}
              </li>
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="data tabular" aria-label={t('apps.tableLabel')}>
              <thead>
                <tr>
                  <th scope="col" className="w-8">
                    <span className="sr-only">{t('common.select')}</span>
                  </th>
                  <th scope="col">{t('apps.app')}</th>
                  <th scope="col" className="text-end">
                    {t('col.size')}
                  </th>
                  <th scope="col">{t('apps.lastUsed')}</th>
                  <th scope="col">{t('apps.timesOpened')}</th>
                  <th scope="col">{t('apps.source')}</th>
                  <th scope="col">{t('col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <AppRow
                    key={a.id}
                    a={a}
                    open={open === a.id}
                    toggle={() => setOpen(open === a.id ? null : a.id)}
                    picked={picked.has(a.id)}
                    pick={() => toggle(a.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Modal
        open={Boolean(plan)}
        onClose={() => setPlan(null)}
        title={t('apps.modalTitle')}
        footer={
          <>
            <button className="btn" onClick={() => setPlan(null)} autoFocus>
              {t('common.cancel')}
            </button>
            <button
              className="btn btn-danger"
              disabled={
                busy ||
                !plan?.items.some((i) => i.ok) ||
                typed.trim().toLowerCase() !== plan?.confirmation
              }
              onClick={remove}
            >
              {busy ? t('apps.moving') : t('details.moveToTrash')}
            </button>
          </>
        }
      >
        {plan && (
          <div className="flex flex-col gap-2 text-sm" data-testid="app-removal-plan">
            <p>{t('apps.dryRun')}</p>
            <ul className="flex flex-col gap-1">
              {plan.items.map((i) => (
                <li key={i.appId}>
                  <strong>{i.name}</strong> {i.sizeBytes !== null && `(${bytes(i.sizeBytes)})`}:{' '}
                  {i.ok ? t('apps.willMove') : t('apps.willNotMove', { reason: i.reason ?? '' })}
                </li>
              ))}
            </ul>
            <p className="muted text-xs">{t('apps.planNote')}</p>
            {plan.items.some((i) => i.ok) && (
              <label className="flex flex-col gap-1">
                {/* The phrase comes from the server and stays English in every language. */}
                <span>
                  {t('apps.typeBefore')}{' '}
                  <span className="font-mono" dir="ltr" lang="en">
                    {plan.confirmation}
                  </span>{' '}
                  {t('apps.typeAfter')}
                </span>
                <input
                  className="input"
                  dir="ltr"
                  lang="en"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  aria-label={t('apps.confirmation')}
                />
              </label>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function AppRow({
  a,
  open,
  toggle,
  picked,
  pick,
}: {
  a: InstalledApplication;
  open: boolean;
  toggle: () => void;
  picked: boolean;
  pick: () => void;
}) {
  const t = useT();
  const unknown = t('apps.unknown');
  return (
    <>
      <tr>
        <td>
          {a.eligibility === 'removable' && (
            <input
              type="checkbox"
              checked={picked}
              onChange={pick}
              aria-label={t('apps.selectAria', { name: a.name })}
            />
          )}
        </td>
        <td>
          <span className="flex items-center gap-2.5">
            <AppIcon name={a.name} seed={a.bundleId ?? a.name} id={a.id} size={28} />
            <span className="min-w-0">
              <button
                className="text-start font-semibold underline-offset-2 hover:underline"
                onClick={toggle}
                aria-expanded={open}
              >
                {a.name}
              </button>
              {a.running && <span className="chip ms-2">{t('apps.running')}</span>}
              {a.location === 'user-applications' && (
                <span className="subtle block text-xs" dir="ltr">
                  ~/Applications
                </span>
              )}
            </span>
          </span>
        </td>
        <td className="text-end">{sizeText(a)}</td>
        <td title={a.lastUsedAt ? when(a.lastUsedAt) : t('apps.noRecord')}>{lastUsedLabel(a)}</td>
        <td>{a.useCount ?? unknown}</td>
        <td>{t(SOURCE[a.source])}</td>
        <td>
          <StateChip a={a} />
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7}>
            <AppDetails a={a} />
          </td>
        </tr>
      )}
    </>
  );
}
