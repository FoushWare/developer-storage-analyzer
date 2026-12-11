import { RevealButton } from '../components/RevealButton';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { ago, bytes } from '../format';
import type { Candidate } from '@dsa/contracts';
import { Empty, RiskBadge, Section } from '../components/ui';
import { CandidateDetails } from './Explorer';

export function Projects({ go }: { go: (p: string) => void }) {
  const { scan, selection, setSelection } = useStore();
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'reclaimable' | 'name' | 'modified'>('reclaimable');
  const dp = useDisplayPath();
  const projects = useMemo(() => {
    const list = (scan?.projects ?? []).filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q.toLowerCase()) ||
        p.technologies.some((t) => t.includes(q.toLowerCase())),
    );
    return list.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'modified'
          ? Date.parse(b.lastModifiedAt ?? '0') - Date.parse(a.lastModifiedAt ?? '0')
          : b.reclaimableBytes - a.reclaimableBytes,
    );
  }, [scan, q, sort]);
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
  if (scan.projects.length === 0)
    return (
      <Empty title="No projects found">
        No folders with project markers (package.json, Cargo.toml, pyproject.toml, …) were found in
        the scan locations. Add your code folders on the Scan page.
      </Empty>
    );
  const byId = new Map(scan.candidates.map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Projects"
        description="Generated folders inside each project. Source code, lockfiles, .env files and Git data are never cleanup candidates. Modification dates are shown as signals only — they do not mean a project is abandoned."
      >
        <div className="flex flex-wrap gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Filter</span>
            <input
              aria-label="Filter"
              className="input"
              type="search"
              placeholder="name or technology"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">Sort by</span>
            <select
              aria-label="Sort by"
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
            >
              <option value="reclaimable">Reclaimable</option>
              <option value="name">Name</option>
              <option value="modified">Last modified</option>
            </select>
          </label>
        </div>
      </Section>
      <div className="grid gap-3 lg:grid-cols-2">
        {projects.map((p) => {
          const cands = p.candidateIds.map((id) => byId.get(id)).filter((c) => c !== undefined);
          const eligible = cands.filter((c) => c.eligible);
          const allSelected = eligible.length > 0 && eligible.every((c) => selection.has(c.id));
          return (
            <article
              key={p.id}
              className="card flex flex-col gap-3 p-4"
              aria-label={`Project ${p.name}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold">{p.name}</h3>
                  <div className="muted truncate text-xs" title={dp(p.root)}>
                    {dp(p.root)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-semibold" style={{ color: 'var(--good-ink)' }}>
                    {bytes(p.reclaimableBytes)}
                  </div>
                  <div className="muted text-xs">est. reclaimable</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {p.technologies.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border px-2 py-0.5 text-xs"
                    style={{ borderColor: 'var(--hair)' }}
                  >
                    {t}
                  </span>
                ))}
                {p.packageManager && (
                  <span
                    className="rounded-full px-2 py-0.5 text-xs"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    pm: {p.packageManager}
                  </span>
                )}
              </div>
              <dl className="tabular grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="muted text-xs">Dependencies</dt>
                  <dd>{bytes(p.dependencyBytes)}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">Build output</dt>
                  <dd>{bytes(p.buildBytes)}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">Caches</dt>
                  <dd>{bytes(p.cacheBytes)}</dd>
                </div>
              </dl>
              <ul className="muted text-xs">
                {p.activitySignals.map((s) => (
                  <li key={s}>{s}</li>
                ))}
                {p.lastModifiedAt && <li>Activity: {ago(p.lastModifiedAt)}</li>}
              </ul>
              {cands.length > 0 ? (
                <ul className="text-sm">
                  {cands.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
                    >
                      <button
                        className="linklike truncate"
                        onClick={() => setDetail(c)}
                        aria-label={`Details for ${c.displayName}`}
                      >
                        {c.displayName.replace(`${p.name}/`, '')}
                      </button>
                      <span className="tabular flex flex-wrap items-center justify-end gap-2 whitespace-nowrap">
                        <span className="muted">{bytes(c.sizes.allocatedBytes)}</span>
                        <RiskBadge risk={c.risk} />
                        <RevealButton path={c.path} name={c.displayName} compact />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted text-sm">No generated folders found.</p>
              )}
              {p.regeneration.length > 0 && (
                <div className="text-xs">
                  <span className="muted">Regenerate with:</span>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {p.regeneration.slice(0, 3).map((r) => (
                      <li key={r}>
                        <code>{r}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn"
                  onClick={() => {
                    sessionStorage.setItem('dsa-browse-path', p.root);
                    localStorage.setItem('dsa-explorer-tab', 'files');
                    go('explorer');
                  }}
                >
                  Browse files
                </button>
                <button
                  className="btn"
                  disabled={eligible.length === 0}
                  onClick={() => {
                    const next = new Set(selection);
                    for (const c of eligible) {
                      if (allSelected) next.delete(c.id);
                      else if (c.risk !== 'high') next.add(c.id);
                    }
                    setSelection(next);
                  }}
                >
                  {eligible.length === 0
                    ? 'Nothing eligible'
                    : allSelected
                      ? 'Deselect artifacts'
                      : 'Select artifacts (non-high-risk)'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
