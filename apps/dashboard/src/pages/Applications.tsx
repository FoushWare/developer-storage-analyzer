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
import { Empty, Modal, Notice, ProgressBar, Section } from '../components/ui';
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
  const [inv, setInv] = useState<ApplicationInventory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('size');
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<AppRemovalPlan | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<AppRemovalReport | null>(null);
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
    return <Empty title={t('apps.loading')}>{loading && <ProgressBar indeterminate />}</Empty>;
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
      <Notice tone="info">{t('apps.notice')}</Notice>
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
      <Section
        title={t('apps.title', { count: inv.apps.length, size: bytes(total) })}
        description={t('apps.desc', {
          removable: counts('removable'),
          review: counts('review'),
          protected: counts('protected'),
          ago: ago(inv.generatedAt),
        })}
        actions={
          <div className="flex gap-2">
            <button className="btn" onClick={() => load(true)} disabled={loading}>
              {loading ? t('apps.refreshing') : t('apps.refresh')}
            </button>
            <button className="btn btn-primary" onClick={review} disabled={picked.size === 0}>
              {t('apps.reviewRemoval', { n: picked.size })}
            </button>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            {t('common.search')}
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('apps.searchPlaceholder')}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t('files.show')}
            <select
              className="input"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Filter)}
            >
              <option value="all">{t('apps.all')}</option>
              <option value="removable">{t('apps.removable')}</option>
              <option value="review">{t('apps.review')}</option>
              <option value="protected">{t('risk.protected')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t('common.sortBy')}
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
            >
              <option value="size">{t('apps.sortSize')}</option>
              <option value="last-used">{t('apps.sortLastUsed')}</option>
              <option value="uses">{t('apps.sortUses')}</option>
              <option value="name">{t('projects.sortName')}</option>
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="muted text-sm">{t('apps.noMatch')}</p>
        ) : (
          <table className="data tabular" aria-label={t('apps.tableLabel')}>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{t('common.select')}</span>
                </th>
                <th scope="col">{t('apps.app')}</th>
                <th scope="col">{t('col.size')}</th>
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
        )}
      </Section>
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
  const e = ELIGIBILITY[a.eligibility];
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
          <button
            className="text-start underline-offset-2 hover:underline"
            onClick={toggle}
            aria-expanded={open}
          >
            <strong>{a.name}</strong>
          </button>
          {a.running && <span className="muted ms-2 text-xs">{t('apps.running')}</span>}
          {a.location === 'user-applications' && (
            <span className="muted mx-2 inline-block text-xs" dir="ltr">
              ~/Applications
            </span>
          )}
        </td>
        <td>
          {a.sizeBytes === null
            ? unknown
            : ltr(`${a.sizeAccuracy === 'partial' ? '≥ ' : ''}${bytes(a.sizeBytes)}`)}
        </td>
        <td title={a.lastUsedAt ? when(a.lastUsedAt) : t('apps.noRecord')}>{lastUsedLabel(a)}</td>
        <td>{a.useCount ?? unknown}</td>
        <td>{t(SOURCE[a.source])}</td>
        <td style={{ color: e.color }}>{t(e.label)}</td>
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
