import { openExplorer } from '../storageModel';
import { RevealButton } from '../components/RevealButton';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { LiveScanPanel } from '../components/LiveScan';
import { useDisplayPath } from '../privacy';
import { ago, bytes } from '../format';
import type { Candidate } from '@dsa/contracts';
import { Empty, RiskBadge, SearchField, ToolbarSelect, Tip, ViewToggle } from '../components/ui';
import { Icon } from '../components/Icon';
import { primaryTech, TechBadge } from '../components/TechBadge';
import { CandidateDetails } from './Explorer';
import { useT } from '../i18n';

export function Projects({ go }: { go: (p: string) => void }) {
  const { scan, selection, setSelection, live } = useStore();
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'reclaimable' | 'name' | 'modified' | 'oldest'>('reclaimable');
  const [view, setViewState] = useState<'list' | 'grid'>(
    () => (localStorage.getItem('dsa-projects-view') as 'list' | 'grid') ?? 'list',
  );
  const setView = (v: 'list' | 'grid') => {
    setViewState(v);
    localStorage.setItem('dsa-projects-view', v);
  };
  const [open, setOpen] = useState<Set<string>>(new Set());
  const dp = useDisplayPath();
  const t = useT();
  const projects = useMemo(() => {
    const list = (scan?.projects ?? []).filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q.toLowerCase()) ||
        p.technologies.some((tech) => tech.includes(q.toLowerCase())),
    );
    return list.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'oldest'
          ? (a.lastModifiedAt ? Date.parse(a.lastModifiedAt) : Infinity) -
            (b.lastModifiedAt ? Date.parse(b.lastModifiedAt) : Infinity)
          : sort === 'modified'
            ? Date.parse(b.lastModifiedAt ?? '0') - Date.parse(a.lastModifiedAt ?? '0')
            : b.reclaimableBytes - a.reclaimableBytes,
    );
  }, [scan, q, sort]);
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
        icon="scan"
        title={t('common.noScanResults')}
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            {t('common.startScan')}
          </button>
        }
      />
    );
  if (scan.projects.length === 0)
    return (
      <Empty icon="projects" title={t('projects.none')}>
        {t('projects.noneDesc')}
      </Empty>
    );
  const byId = new Map(scan.candidates.map((c) => [c.id, c]));
  const totalReclaim = projects.reduce((a, p) => a + p.reclaimableBytes, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-wrap items-center gap-2 p-3" role="search">
        <SearchField
          label={t('common.filter')}
          placeholder={t('projects.filterPlaceholder')}
          value={q}
          onChange={setQ}
          className="min-w-48 flex-1"
        />
        <ToolbarSelect
          label={t('common.sortBy')}
          value={sort}
          onChange={(v) => setSort(v as typeof sort)}
          showLabel
        >
          <option value="reclaimable">{t('projects.sortReclaimable')}</option>
          <option value="name">{t('projects.sortName')}</option>
          <option value="oldest">{t('after.oldest')}</option>
          <option value="modified">{t('projects.sortModified')}</option>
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
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p className="muted tabular flex items-center gap-1">
          {t('projects.summary', { count: projects.length, size: bytes(totalReclaim) })}
          <Tip text={t('projects.neverAbandoned')} />
        </p>
      </div>
      <div
        className={
          view === 'grid' ? 'grid gap-3 md:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-2'
        }
        data-testid="project-list"
        data-view={view}
      >
        {projects.map((p) => {
          const cands = p.candidateIds.map((id) => byId.get(id)).filter((c) => c !== undefined);
          const eligible = cands.filter((c) => c.eligible);
          const allSelected = eligible.length > 0 && eligible.every((c) => selection.has(c.id));
          const main = primaryTech(p.technologies);
          const isOpen = view === 'grid' || open.has(p.id);
          const parts = [
            { k: 'deps', v: p.dependencyBytes, c: 'var(--cat-1)', l: t('projects.dependencies') },
            { k: 'build', v: p.buildBytes, c: 'var(--cat-3)', l: t('family.build') },
            { k: 'cache', v: p.cacheBytes, c: 'var(--cat-2)', l: t('projects.caches') },
          ];
          const sum = Math.max(
            1,
            parts.reduce((a, x) => a + x.v, 0),
          );
          return (
            <article
              key={p.id}
              className="card flex flex-col"
              aria-label={t('projects.projectAria', { name: p.name })}
            >
              <div className="flex flex-wrap items-center gap-3 p-3 md:px-4">
                {main ? <TechBadge tech={main} size={34} /> : <Icon name="folder" size={22} />}
                <div className="min-w-0 flex-1 basis-48">
                  <h3 className="truncate font-semibold">{p.name}</h3>
                  <div className="subtle truncate text-xs" title={dp(p.root)}>
                    {dp(p.root)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {p.technologies
                    .filter((x) => x !== main)
                    .slice(0, 4)
                    .map((tech) => (
                      <TechBadge key={tech} tech={tech} size={22} />
                    ))}
                  {p.packageManager && (
                    <span className="chip" title={t('projects.pm')}>
                      <Icon name="package" size={12} />
                      <span dir="ltr">{p.packageManager}</span>
                    </span>
                  )}
                </div>
                <div className="w-40 max-w-full" aria-hidden="true">
                  <div className="meter" style={{ height: 6 }}>
                    {parts.map((x) => (
                      <span key={x.k} style={{ width: `${(x.v / sum) * 100}%`, background: x.c }} />
                    ))}
                  </div>
                </div>
                <div className="min-w-24 text-end">
                  <div className="tabular font-semibold" style={{ color: 'var(--good-ink)' }}>
                    {bytes(p.reclaimableBytes)}
                  </div>
                  <div className="subtle text-xs">{t('projects.estReclaimable')}</div>
                </div>
                {view === 'list' && (
                  <button
                    className="icon-btn"
                    aria-expanded={isOpen}
                    aria-label={t('projects.toggleDetails', { name: p.name })}
                    onClick={() => {
                      const n = new Set(open);
                      if (n.has(p.id)) n.delete(p.id);
                      else n.add(p.id);
                      setOpen(n);
                    }}
                  >
                    <Icon name="chevronDown" size={16} className={isOpen ? 'rotate-180' : ''} />
                  </button>
                )}
              </div>
              {isOpen && (
                <div
                  className="flex flex-col gap-3 border-t p-3 text-sm md:px-4"
                  style={{ borderColor: 'var(--hair)' }}
                >
                  <dl className="tabular grid grid-cols-3 gap-2">
                    {parts.map((x) => (
                      <div key={x.k} className="panel-quiet px-3 py-2">
                        <dt className="muted flex items-center gap-1.5 text-xs">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full"
                            style={{ background: x.c }}
                          />
                          {x.l}
                        </dt>
                        <dd className="font-medium">{bytes(x.v)}</dd>
                      </div>
                    ))}
                  </dl>
                  <ul className="muted flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {p.activitySignals.map((s) => (
                      <li key={s} className="flex items-center gap-1">
                        <Icon name="activity" size={12} />
                        {s}
                      </li>
                    ))}
                    {p.lastModifiedAt && (
                      <li className="flex items-center gap-1">
                        <Icon name="clock" size={12} />
                        {t('projects.activity', { ago: ago(p.lastModifiedAt) })}
                      </li>
                    )}
                  </ul>
                  {cands.length > 0 ? (
                    <ul className="flex flex-col">
                      {cands.map((c) => (
                        <li
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t py-1.5"
                          style={{ borderColor: 'var(--hair)' }}
                        >
                          <button
                            className="linklike min-w-0 truncate"
                            onClick={() => setDetail(c)}
                            aria-label={t('common.detailsFor', { name: c.displayName })}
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
                    <p className="muted">{t('projects.noGenerated')}</p>
                  )}
                  {p.regeneration.length > 0 && (
                    <div className="text-xs">
                      <span className="muted">{t('projects.regenerate')}</span>
                      <ul className="mt-1 flex flex-col gap-0.5">
                        {p.regeneration.slice(0, 3).map((r) => (
                          <li key={r}>
                            <code dir="ltr" className="panel-quiet inline-block px-1.5 py-0.5">
                              {r}
                            </code>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        sessionStorage.setItem('dsa-browse-path', p.root);
                        openExplorer(go, { scope: 'files' });
                      }}
                    >
                      <Icon name="folder" size={13} />
                      {t('projects.browse')}
                    </button>
                    <button
                      className="btn btn-sm"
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
                        ? t('projects.nothingEligible')
                        : allSelected
                          ? t('projects.deselect')
                          : t('projects.select')}
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
