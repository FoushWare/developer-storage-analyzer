import { RevealButton } from '../components/RevealButton';
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { LiveScanPanel } from '../components/LiveScan';
import { useDisplayPath } from '../privacy';
import { ago, bytes } from '../format';
import type { Candidate } from '@dsa/contracts';
import { Empty, RiskBadge, Section } from '../components/ui';
import { CandidateDetails } from './Explorer';
import { useT } from '../i18n';

export function Projects({ go }: { go: (p: string) => void }) {
  const { scan, selection, setSelection, live } = useStore();
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'reclaimable' | 'name' | 'modified'>('reclaimable');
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
        title={t('common.noScanResults')}
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            {t('common.startScan')}
          </button>
        }
      />
    );
  if (scan.projects.length === 0)
    return <Empty title={t('projects.none')}>{t('projects.noneDesc')}</Empty>;
  const byId = new Map(scan.candidates.map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('nav.projects')} description={t('projects.desc')}>
        <div className="flex flex-wrap gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('common.filter')}</span>
            <input
              aria-label={t('common.filter')}
              className="input"
              type="search"
              placeholder={t('projects.filterPlaceholder')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('common.sortBy')}</span>
            <select
              aria-label={t('common.sortBy')}
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
            >
              <option value="reclaimable">{t('projects.sortReclaimable')}</option>
              <option value="name">{t('projects.sortName')}</option>
              <option value="modified">{t('projects.sortModified')}</option>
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
              aria-label={t('projects.projectAria', { name: p.name })}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold">{p.name}</h3>
                  <div className="muted truncate text-xs" title={dp(p.root)}>
                    {dp(p.root)}
                  </div>
                </div>
                <div className="text-end">
                  <div className="text-lg font-semibold" style={{ color: 'var(--good-ink)' }}>
                    {bytes(p.reclaimableBytes)}
                  </div>
                  <div className="muted text-xs">{t('projects.estReclaimable')}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {p.technologies.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-full border px-2 py-0.5 text-xs"
                    style={{ borderColor: 'var(--hair)' }}
                  >
                    {tech}
                  </span>
                ))}
                {p.packageManager && (
                  <span
                    className="rounded-full px-2 py-0.5 text-xs"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    {t('projects.pm')}: {p.packageManager}
                  </span>
                )}
              </div>
              <dl className="tabular grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="muted text-xs">{t('projects.dependencies')}</dt>
                  <dd>{bytes(p.dependencyBytes)}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">{t('family.build')}</dt>
                  <dd>{bytes(p.buildBytes)}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">{t('projects.caches')}</dt>
                  <dd>{bytes(p.cacheBytes)}</dd>
                </div>
              </dl>
              <ul className="muted text-xs">
                {p.activitySignals.map((s) => (
                  <li key={s}>{s}</li>
                ))}
                {p.lastModifiedAt && (
                  <li>{t('projects.activity', { ago: ago(p.lastModifiedAt) })}</li>
                )}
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
                <p className="muted text-sm">{t('projects.noGenerated')}</p>
              )}
              {p.regeneration.length > 0 && (
                <div className="text-xs">
                  <span className="muted">{t('projects.regenerate')}</span>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {p.regeneration.slice(0, 3).map((r) => (
                      <li key={r}>
                        <code dir="ltr">{r}</code>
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
                  {t('projects.browse')}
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
                    ? t('projects.nothingEligible')
                    : allSelected
                      ? t('projects.deselect')
                      : t('projects.select')}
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
