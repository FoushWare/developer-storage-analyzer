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
import { currentLocale, intlLocale, useT } from '../i18n';
import { recommendationReason } from '../serverText';

type SortKey = 'size' | 'name' | 'risk' | 'modified';
const MIN_SIZES = [0, 1e6, 1e7, 1e8, 1e9];

export function Explorer({ go }: { go: (p: string) => void }) {
  const [tab, setTab] = useState<'files' | 'candidates'>(
    () => (localStorage.getItem('dsa-explorer-tab') as 'files' | 'candidates') ?? 'candidates',
  );
  const [detail, setDetail] = useState<Candidate | null>(null);
  const t = useT();
  const pick = (next: 'files' | 'candidates') => {
    setTab(next);
    localStorage.setItem('dsa-explorer-tab', next);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="seg" role="tablist" aria-label={t('explorer.view')}>
          <button
            role="tab"
            id="tab-candidates"
            aria-selected={tab === 'candidates'}
            aria-controls="panel-explorer"
            onClick={() => pick('candidates')}
          >
            {t('overview.candidates')}
          </button>
          <button
            role="tab"
            id="tab-files"
            aria-selected={tab === 'files'}
            aria-controls="panel-explorer"
            onClick={() => pick('files')}
          >
            {t('explorer.files')}
          </button>
        </div>
        <p className="muted text-sm">
          {tab === 'files' ? t('explorer.filesDesc') : t('explorer.candidatesDesc')}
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
  return (
    <div className="flex flex-col gap-4">
      <Section
        title={t('explorer.title')}
        description={t('explorer.count', {
          n: rows.length,
          total: scan.candidates.length,
          size: bytes(total(rows)),
        })}
      >
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('common.search')}</span>
            <input
              aria-label={t('common.search')}
              className="input w-56"
              type="search"
              placeholder={t('explorer.searchPlaceholder')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('col.category')}</span>
            <select
              aria-label={t('col.category')}
              className="input"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
            >
              <option value="">{t('common.all')}</option>
              {DEVELOPER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('col.risk')}</span>
            <select
              aria-label={t('col.risk')}
              className="input"
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
            >
              <option value="">{t('common.all')}</option>
              {RISKS.map((r) => (
                <option key={r} value={r}>
                  {r === 'protected' ? t('risk.protected') : t(`risk.${r}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('explorer.minSize')}</span>
            <select
              aria-label={t('explorer.minSize')}
              className="input"
              value={minSize}
              onChange={(e) => setMinSize(Number(e.target.value))}
            >
              {MIN_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s ? `≥ ${bytes(s, 0)}` : t('explorer.any')}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('common.sortBy')}</span>
            <select
              aria-label={t('common.sortBy')}
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              <option value="size">{t('col.size')}</option>
              <option value="name">{t('projects.sortName')}</option>
              <option value="risk">{t('col.risk')}</option>
              <option value="modified">{t('projects.sortModified')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('explorer.groupBy')}</span>
            <select
              aria-label={t('explorer.groupBy')}
              className="input"
              value={group}
              onChange={(e) => setGroup(e.target.value as typeof group)}
            >
              <option value="none">{t('explorer.none')}</option>
              <option value="category">{t('col.category')}</option>
              <option value="project">{t('col.project')}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              checked={eligibleOnly}
              onChange={(e) => setEligibleOnly(e.target.checked)}
            />{' '}
            {t('explorer.cleanableOnly')}
          </label>
          <div className="seg ms-auto mb-0.5" role="group" aria-label={t('explorer.viewLabel')}>
            <button aria-pressed={view === 'table'} onClick={() => setView('table')}>
              {t('explorer.table')}
            </button>
            <button aria-pressed={view === 'treemap'} onClick={() => setView('treemap')}>
              {t('treemap.label')}
            </button>
          </div>
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <SelectionControls candidates={scan?.candidates ?? []} />
        <span className="muted">{t('explorer.selectedInView', { n: selectedInView })}</span>
        <button
          className="btn"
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
          className="btn"
          onClick={() =>
            setSelection([...selection].filter((id) => !rows.some((r) => r.id === id)))
          }
        >
          {t('explorer.clearView')}
        </button>
        <button
          className="btn btn-primary"
          disabled={selection.size === 0}
          onClick={() => go('cleanup')}
        >
          {t('explorer.reviewCleanup', { n: selection.size })}
        </button>
      </div>

      {view === 'treemap' ? (
        <StorageTreemap items={rows} onDetails={setDetail} />
      ) : rows.length === 0 ? (
        <Empty title={t('explorer.noMatch')} />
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
            <table className="data tabular">
              <thead>
                <tr>
                  <th scope="col" className="w-8">
                    <span className="sr-only">{t('common.select')}</span>
                  </th>
                  <th scope="col">{t('col.item')}</th>
                  <th scope="col">{t('col.onDisk')}</th>
                  <th scope="col">{t('projects.sortReclaimable')}</th>
                  <th scope="col">{t('col.risk')}</th>
                  <th scope="col">{t('col.modified')}</th>
                  <th scope="col">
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
                    <td className="max-w-[420px]">
                      <div className="font-medium">
                        {c.displayName}
                        {c.personalData && (
                          <span
                            className="ms-2 rounded border px-1 text-xs font-normal"
                            style={{ borderColor: 'var(--hair)' }}
                          >
                            {t('explorer.personal')}
                          </span>
                        )}
                        <span className="ms-2 align-middle font-normal">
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
                      {c.modifiedAt
                        ? new Date(c.modifiedAt).toLocaleDateString(intlLocale(currentLocale()))
                        : '—'}
                    </td>
                    <td>
                      <button
                        className="btn"
                        onClick={() => setDetail(c)}
                        aria-label={t('common.detailsFor', { name: c.displayName })}
                      >
                        {t('common.details')}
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
  const t = useT();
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
                    .then(() => setMsg({ tone: 'success', text: t('details.revealed') }))
                    .catch((e) => setMsg({ tone: 'warning', text: e.message }))
                }
              >
                {t('personal.reveal')}
              </button>
            )}
            {c.eligible && (
              <button className="btn btn-primary" onClick={() => toggle(c.id)}>
                {selection.has(c.id) ? t('details.deselect') : t('details.select')}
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
            {!c.eligible && <span className="text-xs font-medium">{t('details.reportOnly')}</span>}
          </div>
          {c.personalData && <Notice tone="info">{t('details.personal')}</Notice>}
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2">
            <dt className="muted">{t('details.location')}</dt>
            <dd className="flex flex-wrap items-start gap-2">
              <span className="break-all font-mono text-xs" data-testid="detail-location" dir="ltr">
                {c.path ? dp(c.path) : c.resourceId}
              </span>
              {c.path && (
                <button
                  className="linklike text-xs"
                  onClick={() =>
                    copyText(c.path!).then((ok) =>
                      setMsg(
                        ok
                          ? { tone: 'success', text: t('details.copied') }
                          : { tone: 'warning', text: t('details.copyFailed') },
                      ),
                    )
                  }
                >
                  {t('details.copyPath')}
                </button>
              )}
            </dd>
            <dt className="muted">{t('col.onDisk')}</dt>
            <dd>
              {sizeLabel(c)}{' '}
              <span className="muted">
                {t('details.logical', {
                  size: bytes(c.sizes.logicalBytes),
                  accuracy: t(`accuracy.${c.sizes.accuracy}`),
                })}
              </span>
            </dd>
            <dt className="muted">{t('col.estReclaimable')}</dt>
            <dd>
              {bytes(c.sizes.reclaimableBytes)}
              {c.sizes.sharedBytes > 0 && (
                <span className="muted">
                  {' '}
                  · {t('details.hardLinked', { size: bytes(c.sizes.sharedBytes) })}
                </span>
              )}
            </dd>
            <dt className="muted">{t('details.files')}</dt>
            <dd>{c.sizes.fileCount?.toLocaleString('en') ?? t('common.unknown')}</dd>
            <dt className="muted">{t('projects.sortModified')}</dt>
            <dd>{when(c.modifiedAt)}</dd>
            <dt className="muted">{t('col.scanner')}</dt>
            <dd dir="ltr" className="text-start">
              {c.scannerId}
            </dd>
            {c.project && (
              <>
                <dt className="muted">{t('col.project')}</dt>
                <dd>
                  {c.project.name}{' '}
                  <span className="muted break-all text-xs">{dp(c.project.root)}</span>
                </dd>
              </>
            )}
            <dt className="muted">{t('details.why')}</dt>
            <dd>{c.reason}</dd>
            {c.confidence && (
              <>
                <dt className="muted">{t('details.confidence')}</dt>
                <dd>
                  {t(`confidence.${c.confidence.label}`)} ({c.confidence.score}/100){' '}
                  <span className="muted text-xs">{t('details.confidenceNote')}</span>
                </dd>
              </>
            )}
            <dt className="muted">{t('details.evidence')}</dt>
            <dd>
              <ul className="list-disc ps-4">
                {c.evidence.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </dd>
            <dt className="muted">{t('details.method')}</dt>
            <dd>
              {c.cleanup.method === 'native' ? (
                <code dir="ltr">{c.cleanup.native?.preview}</code>
              ) : c.cleanup.method === 'trash' ? (
                t('details.moveToTrash')
              ) : c.cleanup.method === 'none' ? (
                t('details.noneReportOnly')
              ) : c.cleanup.method === 'delete' ? (
                t('details.deletePermanently')
              ) : (
                c.cleanup.method
              )}
            </dd>
            <dt className="muted">{t('details.regenerate')}</dt>
            <dd>{c.regeneration}</dd>
            <dt className="muted">{t('details.recommendation')}</dt>
            <dd data-testid="recommendation-reason">
              {c.recommendation.recommended
                ? `★ ${t('details.recommended')} `
                : `${t('details.notRecommended')} `}
              {recommendationReason(c.recommendation.reason)}
            </dd>
          </dl>
          {c.safetyNotes.length > 0 && (
            <Notice tone="warning">
              <ul className="list-disc ps-4">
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
