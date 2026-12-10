import { useMemo, useState } from 'react';
import type { Candidate, RiskLevel } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { DEVELOPER_CATEGORIES, bytes, CATEGORY_LABELS, RISKS, sizeLabel, when } from '../format';
import { Empty, Modal, Notice, RiskBadge, Section } from '../components/ui';
import { FileBrowser } from '../components/FileBrowser';
import { OriginBadge, SelectionControls } from '../components/Recommended';
import { StorageTreemap } from '../components/StorageTreemap';
import { copyText } from '../privacy';

type SortKey = 'size' | 'name' | 'risk' | 'modified';
const MIN_SIZES = [0, 1e6, 1e7, 1e8, 1e9];

export function Explorer({ go }: { go: (p: string) => void }) {
  const [tab, setTab] = useState<'files' | 'candidates'>(
    () => (localStorage.getItem('dsa-explorer-tab') as 'files' | 'candidates') ?? 'candidates',
  );
  const [detail, setDetail] = useState<Candidate | null>(null);
  const pick = (t: 'files' | 'candidates') => {
    setTab(t);
    localStorage.setItem('dsa-explorer-tab', t);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="seg" role="tablist" aria-label="Explorer view">
          <button
            role="tab"
            id="tab-candidates"
            aria-selected={tab === 'candidates'}
            aria-controls="panel-explorer"
            onClick={() => pick('candidates')}
          >
            Cleanup candidates
          </button>
          <button
            role="tab"
            id="tab-files"
            aria-selected={tab === 'files'}
            aria-controls="panel-explorer"
            onClick={() => pick('files')}
          >
            Files &amp; folders
          </button>
        </div>
        <p className="muted text-sm">
          {tab === 'files'
            ? 'Browse everything on disk, including hidden files. Read-only.'
            : 'Verified items the scanners recognised, with risk and cleanup eligibility.'}
        </p>
      </div>
      <div id="panel-explorer" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'files' ? (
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
  const { scan, selection, toggle, setSelection, originOf } = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [risk, setRisk] = useState('');
  const [minSize, setMinSize] = useState(0);
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('size');
  const [group, setGroup] = useState<'none' | 'category' | 'project'>('none');
  const [view, setView] = useState<'table' | 'treemap'>('table');
  const dp = useDisplayPath();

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
          : (r.project?.name ?? 'Not in a project');
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()]
      .map(([k, items]) => ({ key: k, label: k, items }))
      .sort((a, b) => total(b.items) - total(a.items));
  }, [rows, group]);

  if (!scan)
    return (
      <Empty
        title="No scan results"
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            Start a scan
          </button>
        }
      />
    );

  const selectedInView = rows.filter((r) => selection.has(r.id)).length;
  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Storage explorer"
        description={`${rows.length} of ${scan.candidates.length} items · ${bytes(total(rows))} on disk`}
      >
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Search</span>
            <input
              aria-label="Search"
              className="input w-56"
              type="search"
              placeholder="name, path or scanner"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Category</span>
            <select
              aria-label="Category"
              className="input"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
            >
              <option value="">All</option>
              {DEVELOPER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Risk</span>
            <select
              aria-label="Risk"
              className="input"
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
            >
              <option value="">All</option>
              {RISKS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Minimum size</span>
            <select
              aria-label="Minimum size"
              className="input"
              value={minSize}
              onChange={(e) => setMinSize(Number(e.target.value))}
            >
              {MIN_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s ? `≥ ${bytes(s, 0)}` : 'Any'}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Sort by</span>
            <select
              aria-label="Sort by"
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              <option value="size">Size</option>
              <option value="name">Name</option>
              <option value="risk">Risk</option>
              <option value="modified">Last modified</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Group by</span>
            <select
              aria-label="Group by"
              className="input"
              value={group}
              onChange={(e) => setGroup(e.target.value as typeof group)}
            >
              <option value="none">None</option>
              <option value="category">Category</option>
              <option value="project">Project</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              checked={eligibleOnly}
              onChange={(e) => setEligibleOnly(e.target.checked)}
            />{' '}
            Cleanable only
          </label>
          <div className="seg ml-auto mb-0.5" role="group" aria-label="View">
            <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
              Table
            </button>
            <button aria-pressed={view === 'treemap'} onClick={() => setView('treemap')}>
              Treemap
            </button>
          </div>
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <SelectionControls candidates={scan?.candidates ?? []} />
        <span className="muted">({selectedInView} selected in view)</span>
        <button
          className="btn"
          onClick={() =>
            setSelection([
              ...selection,
              ...rows.filter((r) => r.eligible && r.risk === 'low').map((r) => r.id),
            ])
          }
        >
          Select low-risk in view
        </button>
        <button
          className="btn"
          onClick={() =>
            setSelection([...selection].filter((id) => !rows.some((r) => r.id === id)))
          }
        >
          Clear view selection
        </button>
        <button
          className="btn btn-primary"
          disabled={selection.size === 0}
          onClick={() => go('cleanup')}
        >
          Review cleanup ({selection.size})
        </button>
      </div>

      {view === 'treemap' ? (
        <StorageTreemap items={rows} onDetails={setDetail} />
      ) : rows.length === 0 ? (
        <Empty title="No items match these filters" />
      ) : (
        groups.map((g) => (
          <section
            key={g.key}
            className="card relative overflow-x-auto"
            aria-label={g.label || 'Items'}
          >
            {g.label && (
              <h3
                className="border-b px-4 py-2 text-sm font-semibold"
                style={{ borderColor: 'var(--hair)' }}
              >
                {g.label}{' '}
                <span className="muted font-normal">
                  · {g.items.length} items · {bytes(total(g.items))}
                </span>
              </h3>
            )}
            <table className="data tabular">
              <thead>
                <tr>
                  <th scope="col" className="w-8">
                    <span className="sr-only">Select</span>
                  </th>
                  <th scope="col">Item</th>
                  <th scope="col">On disk</th>
                  <th scope="col">Reclaimable</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Modified</th>
                  <th scope="col">
                    <span className="sr-only">Details</span>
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
                        aria-label={`Select ${c.displayName}`}
                        checked={selection.has(c.id)}
                        disabled={!c.eligible}
                        onChange={(e) => toggle(c.id, e.target.checked)}
                        title={c.eligible ? undefined : 'Report-only or protected'}
                      />
                    </td>
                    <td className="max-w-[420px]">
                      <div className="font-medium">
                        {c.displayName}
                        {c.personalData && (
                          <span
                            className="ml-2 rounded border px-1 text-xs font-normal"
                            style={{ borderColor: 'var(--hair)' }}
                          >
                            Personal
                          </span>
                        )}
                        <span className="ml-2 align-middle font-normal">
                          <OriginBadge id={c.id} />
                        </span>
                      </div>
                      <div
                        className="muted truncate text-xs"
                        title={dp(c.path ?? c.resourceId ?? '')}
                      >
                        {c.path ? dp(c.path) : c.resourceId}
                      </div>
                    </td>
                    <td className="whitespace-nowrap">{sizeLabel(c)}</td>
                    <td className="whitespace-nowrap">
                      {c.eligible ? bytes(c.sizes.reclaimableBytes) : '—'}
                    </td>
                    <td>
                      <RiskBadge risk={c.risk} />
                    </td>
                    <td className="muted whitespace-nowrap text-xs">
                      {c.modifiedAt ? new Date(c.modifiedAt).toLocaleDateString() : '—'}
                    </td>
                    <td>
                      <button
                        className="btn"
                        onClick={() => setDetail(c)}
                        aria-label={`Details for ${c.displayName}`}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}
    </div>
  );
}

function total(items: Candidate[]) {
  return items.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
}

export function CandidateDetails({
  candidate: c,
  onClose,
}: {
  candidate: Candidate | null;
  onClose: () => void;
}) {
  const { session, toggle, selection } = useStore();
  const dp = useDisplayPath();
  const [msg, setMsg] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  return (
    <Modal
      open={Boolean(c)}
      onClose={() => {
        setMsg(null);
        onClose();
      }}
      title={c?.displayName ?? ''}
      footer={
        c && (
          <>
            {session?.revealSupported && c.path && (
              <button
                className="btn"
                onClick={() =>
                  api
                    .reveal(c.path!)
                    .then(() => setMsg({ tone: 'success', text: 'Revealed in Finder' }))
                    .catch((e) => setMsg({ tone: 'warning', text: e.message }))
                }
              >
                Reveal in Finder
              </button>
            )}
            {c.eligible && (
              <button className="btn btn-primary" onClick={() => toggle(c.id)}>
                {selection.has(c.id) ? 'Deselect' : 'Select for cleanup'}
              </button>
            )}
          </>
        )
      }
    >
      {c && (
        <div className="flex flex-col gap-3">
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <div className="flex flex-wrap gap-2">
            <RiskBadge risk={c.risk} />
            <span className="muted text-xs">{CATEGORY_LABELS[c.category]}</span>
            {!c.eligible && (
              <span className="text-xs font-medium">
                Report only — cannot be cleaned by this tool
              </span>
            )}
          </div>
          {c.personalData && (
            <Notice tone="info">
              Personal data: review this item on its own. It can only be moved to the Trash, never
              deleted permanently, and is never selected automatically.
            </Notice>
          )}
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2">
            <dt className="muted">Location</dt>
            <dd className="flex flex-wrap items-start gap-2">
              <span className="break-all font-mono text-xs" data-testid="detail-location">
                {c.path ? dp(c.path) : c.resourceId}
              </span>
              {c.path && (
                <button
                  className="linklike text-xs"
                  onClick={() =>
                    copyText(c.path!).then((ok) =>
                      setMsg(
                        ok
                          ? { tone: 'success', text: 'Full path copied to the clipboard' }
                          : { tone: 'warning', text: 'Could not copy' },
                      ),
                    )
                  }
                >
                  Copy path
                </button>
              )}
            </dd>
            <dt className="muted">On disk</dt>
            <dd>
              {sizeLabel(c)}{' '}
              <span className="muted">
                (logical {bytes(c.sizes.logicalBytes)}, accuracy {c.sizes.accuracy})
              </span>
            </dd>
            <dt className="muted">Est. reclaimable</dt>
            <dd>
              {bytes(c.sizes.reclaimableBytes)}
              {c.sizes.sharedBytes > 0 && (
                <span className="muted">
                  {' '}
                  · {bytes(c.sizes.sharedBytes)} hard-linked elsewhere (not counted)
                </span>
              )}
            </dd>
            <dt className="muted">Files</dt>
            <dd>{c.sizes.fileCount?.toLocaleString() ?? 'unknown'}</dd>
            <dt className="muted">Last modified</dt>
            <dd>{when(c.modifiedAt)}</dd>
            <dt className="muted">Scanner</dt>
            <dd>{c.scannerId}</dd>
            {c.project && (
              <>
                <dt className="muted">Project</dt>
                <dd>
                  {c.project.name}{' '}
                  <span className="muted break-all text-xs">{dp(c.project.root)}</span>
                </dd>
              </>
            )}
            <dt className="muted">Why</dt>
            <dd>{c.reason}</dd>
            {c.confidence && (
              <>
                <dt className="muted">Confidence</dt>
                <dd>
                  {c.confidence.label} ({c.confidence.score}/100){' '}
                  <span className="muted text-xs">
                    heuristic estimate that this is unused; never a certainty
                  </span>
                </dd>
              </>
            )}
            <dt className="muted">Evidence</dt>
            <dd>
              <ul className="list-disc pl-4">
                {c.evidence.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </dd>
            <dt className="muted">Cleanup method</dt>
            <dd>
              {c.cleanup.method === 'native' ? (
                <code>{c.cleanup.native?.preview}</code>
              ) : c.cleanup.method === 'trash' ? (
                'Move to Trash'
              ) : c.cleanup.method === 'none' ? (
                'None (report only)'
              ) : (
                c.cleanup.method
              )}
            </dd>
            <dt className="muted">Regenerate</dt>
            <dd>{c.regeneration}</dd>
            <dt className="muted">Recommendation</dt>
            <dd data-testid="recommendation-reason">
              {c.recommendation.recommended ? '★ Recommended: ' : 'Not recommended: '}
              {c.recommendation.reason}
            </dd>
          </dl>
          {c.safetyNotes.length > 0 && (
            <Notice tone="warning">
              <ul className="list-disc pl-4">
                {c.safetyNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      )}
    </Modal>
  );
}
