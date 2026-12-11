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

type Sort = 'size' | 'last-used' | 'uses' | 'name';
type Filter = 'all' | AppEligibility;

const ELIGIBILITY: Record<AppEligibility, { label: string; color: string }> = {
  removable: { label: 'Can be removed', color: 'var(--good-ink)' },
  review: { label: 'Review yourself', color: 'var(--warning)' },
  protected: { label: 'Protected', color: 'var(--protected)' },
};

const SOURCE: Record<InstalledApplication['source'], string> = {
  apple: 'Apple',
  'app-store': 'App Store',
  homebrew: 'Homebrew',
  other: 'Downloaded / other',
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
  return a.lastUsedAt ? `${ago(a.lastUsedAt)}` : 'Unknown';
}

function AppDetails({ a }: { a: InstalledApplication }) {
  const { session } = useStore();
  const display = useDisplayPath();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="app-details">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="muted">Location</dt>
        <dd className="font-mono text-xs break-all">{display(a.path)}</dd>
        <dt className="muted">Bundle ID</dt>
        <dd className="font-mono text-xs">{a.bundleId ?? 'Unknown'}</dd>
        <dt className="muted">Version</dt>
        <dd>{a.version ?? 'Unknown'}</dd>
        <dt className="muted">Last used</dt>
        <dd>
          {a.lastUsedAt ? when(a.lastUsedAt) : 'Unknown'}{' '}
          <span className="muted text-xs">(from macOS Spotlight)</span>
        </dd>
        <dt className="muted">Times opened</dt>
        <dd>{a.useCount ?? 'Unknown'}</dd>
        <dt className="muted">App data in ~/Library</dt>
        <dd>
          {a.associatedDataBytes === null
            ? 'None found'
            : `~ ${bytes(a.associatedDataBytes)} in ${a.associatedDataPaths.length} folder${a.associatedDataPaths.length === 1 ? '' : 's'} (estimate; kept if you remove the app)`}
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
                .then(() => setMsg('Revealed in Finder'))
                .catch((e: Error) => setMsg(e.message))
            }
          >
            Reveal in Finder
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
      <Empty title="Looking at your installed apps…">
        {loading && <ProgressBar indeterminate />}
      </Empty>
    );
  if (!inv.supported)
    return <Empty title="Applications are listed on macOS only">{inv.warnings.join(' ')}</Empty>;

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
      <Notice tone="info">
        Read-only list of apps in /Applications and ~/Applications. &quot;Last used&quot; and
        &quot;Times opened&quot; come from macOS Spotlight; when macOS has no record it says
        Unknown. File dates are never used as a guess. Nothing is selected for you: tick an app that
        says &quot;Can be removed&quot; to review moving it to the Trash.
      </Notice>
      {report && (
        <Notice tone={report.results.some((r) => r.status === 'failed') ? 'warning' : 'success'}>
          <div data-testid="app-removal-report">
            {report.results.map((r) => (
              <div key={r.appId}>
                {r.name}:{' '}
                {r.status === 'moved-to-trash'
                  ? 'moved to the Trash (open the Trash and choose Put Back to restore it)'
                  : `${r.status === 'failed' ? 'failed' : 'not moved'}: ${r.reason}`}
              </div>
            ))}
            <div className="muted mt-1 text-xs">
              Space is freed only when you empty the Trash. App data in ~/Library was left in place.
            </div>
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
        title={`${inv.apps.length} apps · ${bytes(total)}`}
        description={`${counts('removable')} can be removed · ${counts('review')} to review yourself · ${counts('protected')} protected. Listed ${ago(inv.generatedAt)}.`}
        actions={
          <div className="flex gap-2">
            <button className="btn" onClick={() => load(true)} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn btn-primary" onClick={review} disabled={picked.size === 0}>
              Review removal ({picked.size})
            </button>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            Search
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="App name or bundle ID"
            />
          </label>
          <label className="flex flex-col gap-1">
            Show
            <select
              className="input"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Filter)}
            >
              <option value="all">All apps</option>
              <option value="removable">Can be removed</option>
              <option value="review">Review yourself</option>
              <option value="protected">Protected</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Sort by
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
            >
              <option value="size">Size (largest first)</option>
              <option value="last-used">Last used (oldest first)</option>
              <option value="uses">Times opened (fewest first)</option>
              <option value="name">Name</option>
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="muted text-sm">No apps match.</p>
        ) : (
          <table className="data tabular" aria-label="Installed applications">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Select</span>
                </th>
                <th scope="col">App</th>
                <th scope="col">Size</th>
                <th scope="col">Last used</th>
                <th scope="col">Times opened</th>
                <th scope="col">Source</th>
                <th scope="col">Status</th>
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
        title="Move apps to the Trash?"
        footer={
          <>
            <button className="btn" onClick={() => setPlan(null)} autoFocus>
              Cancel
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
              {busy ? 'Moving…' : 'Move to Trash'}
            </button>
          </>
        }
      >
        {plan && (
          <div className="flex flex-col gap-2 text-sm" data-testid="app-removal-plan">
            <p>Dry run: this is what would happen. Nothing has changed yet.</p>
            <ul className="flex flex-col gap-1">
              {plan.items.map((i) => (
                <li key={i.appId}>
                  <strong>{i.name}</strong> {i.sizeBytes !== null && `(${bytes(i.sizeBytes)})`}:{' '}
                  {i.ok ? 'will be moved to the Trash' : `will not be moved: ${i.reason}`}
                </li>
              ))}
            </ul>
            <p className="muted text-xs">
              Apps go to your Trash, where Put Back restores them. Their data in ~/Library stays.
              Each app is checked again just before it moves; running apps are skipped, never quit.
            </p>
            {plan.items.some((i) => i.ok) && (
              <label className="flex flex-col gap-1">
                <span>
                  Type <span className="font-mono">{plan.confirmation}</span> to confirm
                </span>
                <input
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  aria-label="Confirmation"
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
  return (
    <>
      <tr>
        <td>
          {a.eligibility === 'removable' && (
            <input
              type="checkbox"
              checked={picked}
              onChange={pick}
              aria-label={`Select ${a.name} for removal`}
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
          {a.running && <span className="muted ms-2 text-xs">running</span>}
          {a.location === 'user-applications' && (
            <span className="muted ms-2 text-xs">~/Applications</span>
          )}
        </td>
        <td>
          {a.sizeBytes === null
            ? 'Unknown'
            : `${a.sizeAccuracy === 'partial' ? '≥ ' : ''}${bytes(a.sizeBytes)}`}
        </td>
        <td title={a.lastUsedAt ? when(a.lastUsedAt) : 'macOS has no usage record for this app'}>
          {lastUsedLabel(a)}
        </td>
        <td>{a.useCount ?? 'Unknown'}</td>
        <td>{SOURCE[a.source]}</td>
        <td style={{ color: e.color }}>{e.label}</td>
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
