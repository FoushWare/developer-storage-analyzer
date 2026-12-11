import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BrowseEntry, BrowseResult, Candidate } from '@dsa/contracts';
import { api, ApiError } from '../api';
import { useStore } from '../store';
import { copyText, useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS } from '../format';
import { Notice, RiskBadge } from './ui';
import { currentLocale, intlLocale, t, useT, type MessageKey } from '../i18n';

type SortKey = 'name' | 'size' | 'modified' | 'type';
type Show = 'all' | 'folders' | 'files' | 'candidates';

type Restriction = NonNullable<BrowseEntry['restriction']>;
const RESTRICTION_KEY: Record<Restriction, string> = {
  'permission-denied': 'permissionDenied',
  'privacy-excluded': 'privacyExcluded',
  protected: 'protected',
  symlink: 'symlink',
  'other-filesystem': 'otherFilesystem',
};
const restrictionLabel = (r: Restriction) => t(`restriction.${RESTRICTION_KEY[r]}` as MessageKey);
const restrictionHelp = (r: Restriction) =>
  t(`restriction.${RESTRICTION_KEY[r]}Help` as MessageKey);

/**
 * Read-only filesystem explorer. Lists regular and hidden entries inside approved
 * roots. Only verified cleanup candidates from the latest scan can be selected;
 * everything else is "discovered" and informational.
 */
export function FileBrowser({ onDetails }: { onDetails: (c: Candidate) => void }) {
  const { scan, selection, toggle, session } = useStore();
  const dp = useDisplayPath();
  useT(); // re-render on language change
  const [path, setPath] = useState<string | null>(
    () => sessionStorage.getItem('dsa-browse-path') || null,
  );
  const [showHidden, setShowHidden] = useState(
    () => localStorage.getItem('dsa-show-hidden') === '1',
  );
  const [data, setData] = useState<BrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'size', desc: true });
  const [measured, setMeasured] = useState<Record<string, number | null>>({});
  const [measuring, setMeasuring] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (ok: boolean, text: string) => setToast({ ok, text });
  const reqId = useRef(0);

  const load = useCallback(
    async (p: string | null) => {
      const id = ++reqId.current;
      setLoading(true);
      setError(null);
      try {
        const r = await api.browse(p, showHidden);
        if (id !== reqId.current) return;
        setData(r);
        setPath(r.path);
        sessionStorage.setItem('dsa-browse-path', r.path);
      } catch (e) {
        if (id !== reqId.current) return;
        const msg = (e as Error).message;
        setError(msg);
        // A stale remembered path (e.g. a removed folder or a new scan root) falls back to the start.
        if (p && e instanceof ApiError && e.status === 403 && !data) {
          sessionStorage.removeItem('dsa-browse-path');
          void load(null);
        }
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [showHidden],
  );

  useEffect(() => {
    void load(path);
    // reload when the scan changes (candidate links) or hidden toggles
  }, [showHidden, scan?.scanId, scan?.candidates.length]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(timer);
  }, [toast]);

  const open = (p: string) => {
    setQ('');
    void load(p);
  };

  const sizeOf = (e: BrowseEntry) => (e.path in measured ? measured[e.path] : e.sizeBytes);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const list = data.entries.filter(
      (e) =>
        (!needle || e.name.toLowerCase().includes(needle)) &&
        (show === 'all' ||
          (show === 'folders' && e.kind === 'directory') ||
          (show === 'files' && e.kind !== 'directory') ||
          (show === 'candidates' && (e.candidate || e.candidatesInside > 0))),
    );
    const dir = sort.desc ? -1 : 1;
    list.sort((a, b) => {
      // folders first for name/type sorts, like Finder
      if (sort.key === 'name' || sort.key === 'type') {
        const fa = a.kind === 'directory' ? 0 : 1;
        const fb = b.kind === 'directory' ? 0 : 1;
        if (fa !== fb) return fa - fb;
      }
      const v =
        sort.key === 'name'
          ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          : sort.key === 'type'
            ? a.type.localeCompare(b.type)
            : sort.key === 'modified'
              ? Date.parse(a.modifiedAt ?? '0') - Date.parse(b.modifiedAt ?? '0')
              : (sizeOf(a) ?? -1) - (sizeOf(b) ?? -1);
      return v * dir || a.name.localeCompare(b.name);
    });
    return list;
  }, [data, q, show, sort, measured]);

  const measure = async (targets: string[]) => {
    setMeasuring((s) => new Set([...s, ...targets]));
    const queue = [...targets];
    const worker = async () => {
      while (queue.length) {
        const p = queue.shift()!;
        try {
          const m = await api.measure(p);
          setMeasured((x) => ({ ...x, [p]: m.allocatedBytes }));
        } catch {
          setMeasured((x) => ({ ...x, [p]: null }));
        } finally {
          setMeasuring((s) => {
            const n = new Set(s);
            n.delete(p);
            return n;
          });
        }
      }
    };
    await Promise.all([worker(), worker()]);
  };

  const unmeasured =
    data?.entries.filter((e) => e.browsable && e.sizeSource === 'none' && !(e.path in measured)) ??
    [];
  const known = rows.filter((e) => sizeOf(e) !== null);
  const totalKnown = known.reduce((a, e) => a + (sizeOf(e) ?? 0), 0);
  const largest = [...(data?.entries ?? [])]
    .filter((e) => (sizeOf(e) ?? 0) > 0)
    .sort((a, b) => (sizeOf(b) ?? 0) - (sizeOf(a) ?? 0))
    .slice(0, 5);
  const folders = data?.entries.filter((e) => e.kind === 'directory').length ?? 0;
  const files = (data?.entries.length ?? 0) - folders;
  const candidateById = new Map(scan?.candidates.map((c) => [c.id, c]) ?? []);

  const header = (key: SortKey, label: string, className = '') => (
    <th
      scope="col"
      className={className}
      aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}
    >
      <button
        className="uppercase"
        onClick={() =>
          setSort((s) =>
            s.key === key
              ? { key, desc: !s.desc }
              : { key, desc: key !== 'name' && key !== 'type' },
          )
        }
      >
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}</span>
      </button>
    </th>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="file-browser">
      <div className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn btn-sm"
            onClick={() => data?.parent && open(data.parent)}
            disabled={!data?.parent || loading}
            aria-label={t('files.parent')}
            title={t('files.parent')}
          >
            ↑ {t('files.up')}
          </button>
          {data && topRoots(data.roots).length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="muted">{t('details.location')}</span>
              <select
                className="input"
                dir="ltr"
                aria-label={t('files.browseLocation')}
                value={data.root}
                onChange={(e) => open(e.target.value)}
              >
                {topRoots(data.roots).map((r) => (
                  <option key={r} value={r}>
                    {dp(r)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <nav aria-label={t('files.breadcrumb')} className="min-w-0 flex-1">
            {/* A path reads left to right in every language. */}
            <ol className="flex flex-wrap items-center gap-1 text-sm" dir="ltr">
              {data?.breadcrumbs.map((b, i) => {
                const last = i === data.breadcrumbs.length - 1;
                return (
                  <li key={b.path} className="flex items-center gap-1">
                    {i > 0 && (
                      <span aria-hidden="true" className="muted">
                        /
                      </span>
                    )}
                    {last ? (
                      <span aria-current="location" className="font-semibold">
                        {i === 0 ? dp(b.name) : b.name}
                      </span>
                    ) : (
                      <button className="linklike" onClick={() => open(b.path)}>
                        {i === 0 ? dp(b.name) : b.name}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          {data && (
            <button
              className="btn btn-sm"
              onClick={() =>
                copyText(data.path).then((ok) =>
                  say(ok, ok ? t('files.folderCopied') : t('details.copyFailed')),
                )
              }
            >
              {t('details.copyPath')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('files.filter')}</span>
            <input
              className="input w-52"
              type="search"
              aria-label={t('files.filter')}
              placeholder={t('files.filterPlaceholder')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="muted text-xs">{t('files.show')}</span>
            <select
              className="input"
              aria-label={t('files.show')}
              value={show}
              onChange={(e) => setShow(e.target.value as Show)}
            >
              <option value="all">{t('files.everything')}</option>
              <option value="folders">{t('files.folders')}</option>
              <option value="files">{t('details.files')}</option>
              <option value="candidates">{t('overview.candidates')}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              role="switch"
              checked={showHidden}
              onChange={(e) => {
                setShowHidden(e.target.checked);
                localStorage.setItem('dsa-show-hidden', e.target.checked ? '1' : '0');
              }}
            />
            {t('files.showHidden')}
            {data && !showHidden && data.hiddenCount > 0 && (
              <span className="muted">{t('files.hiddenCount', { n: data.hiddenCount })}</span>
            )}
          </label>
          <button
            className="btn mb-0.5 ms-auto"
            disabled={unmeasured.length === 0 || measuring.size > 0}
            onClick={() => measure(unmeasured.map((e) => e.path))}
          >
            {measuring.size > 0
              ? t('files.measuring', { n: measuring.size })
              : unmeasured.length
                ? t('files.calculateCount', { n: unmeasured.length })
                : t('files.calculate')}
          </button>
        </div>
        <p className="muted text-xs">{t('files.readOnly')}</p>
      </div>

      <div aria-live="polite" className="sr-only">
        {loading
          ? t('files.loadingFolder')
          : data
            ? t('treemap.items', { count: data.entries.length })
            : ''}
      </div>
      {toast && <Notice tone={toast.ok ? 'success' : 'warning'}>{toast.text}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {data?.error === 'permission-denied' && (
        <Notice tone="warning">
          <strong>{t('files.permissionDenied')}</strong> {restrictionHelp('permission-denied')}
        </Notice>
      )}
      {data?.error === 'not-found' && <Notice tone="warning">{t('files.notFound')}</Notice>}
      {data?.truncated && <Notice tone="info">{t('files.truncated')}</Notice>}

      {data && !data.error && (
        <div className="grid gap-3 2xl:grid-cols-[1fr_260px]">
          <section
            className="card relative min-w-0 overflow-x-auto"
            aria-label={t('files.contents')}
          >
            <div
              className="muted flex flex-wrap gap-x-4 border-b px-4 py-2 text-xs"
              style={{ borderColor: 'var(--hair)' }}
            >
              <span>
                {t('files.counts', { folders, files })}
                {showHidden ? ` · ${t('files.hiddenShown', { n: data.hiddenCount })}` : ''}
              </span>
              <span>{t('files.knownSize', { size: bytes(totalKnown) })}</span>
              {loading && <span>{t('common.loading')}</span>}
            </div>
            {rows.length === 0 ? (
              <p className="muted p-6 text-center text-sm">
                {data.entries.length === 0
                  ? data.hiddenCount > 0 && !showHidden
                    ? t('files.onlyHidden')
                    : t('files.empty')
                  : t('files.noMatch')}
              </p>
            ) : (
              <table className="data tabular" style={{ opacity: loading ? 0.6 : 1 }}>
                <thead>
                  <tr>
                    {header('name', t('projects.sortName'))}
                    {header('size', t('col.size'), 'whitespace-nowrap')}
                    {header('type', t('files.kind'))}
                    {header('modified', t('col.modified'), 'whitespace-nowrap')}
                    <th scope="col">{t('col.status')}</th>
                    <th scope="col">
                      <span className="sr-only">{t('files.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const size = sizeOf(e);
                    const cand = e.candidate ? candidateById.get(e.candidate.id) : undefined;
                    return (
                      <tr key={e.path} data-hidden={e.hidden || undefined}>
                        <td className="max-w-[340px]">
                          <div className="flex items-center gap-2">
                            <span aria-hidden="true" className="w-4 shrink-0 text-center">
                              {e.kind === 'directory' ? '▸' : e.kind === 'symlink' ? '↪' : '·'}
                            </span>
                            {e.browsable ? (
                              <button
                                className="linklike truncate font-medium"
                                onClick={() => open(e.path)}
                                aria-label={t('files.openFolder', { name: e.name })}
                              >
                                {e.name}
                              </button>
                            ) : (
                              <span
                                className={`truncate ${e.kind === 'directory' ? 'font-medium' : ''}`}
                                style={e.hidden ? { color: 'var(--ink-2)' } : undefined}
                              >
                                {e.name}
                              </span>
                            )}
                          </div>
                          {e.linkTarget && (
                            <div className="muted truncate ps-6 text-xs">
                              {/* "→" points along the reading direction. */}
                              <span aria-hidden="true" className="rtl:-scale-x-100 inline-block">
                                →
                              </span>{' '}
                              {dp(e.linkTarget)}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          {measuring.has(e.path) ? (
                            <span className="muted">{t('files.measuringOne')}</span>
                          ) : size !== null && size !== undefined ? (
                            <>
                              {bytes(size)}
                              {e.sizeSource === 'scan' && !(e.path in measured) && (
                                <span className="muted text-xs"> ({t('files.fromScan')})</span>
                              )}
                            </>
                          ) : e.browsable ? (
                            <button
                              className="linklike text-xs"
                              onClick={() => measure([e.path])}
                              aria-label={t('files.measureAria', { name: e.name })}
                            >
                              {t('files.measure')}
                            </button>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="muted whitespace-nowrap text-xs">{e.type}</td>
                        <td className="muted whitespace-nowrap text-xs">
                          {e.modifiedAt
                            ? new Date(e.modifiedAt).toLocaleDateString(intlLocale(currentLocale()))
                            : '—'}
                        </td>
                        <td className="text-xs">
                          {e.candidate ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <RiskBadge risk={e.candidate.risk} />
                              <span className="chip">
                                {e.candidate.eligible
                                  ? t('files.candidate')
                                  : t('reason.reportOnly')}
                              </span>
                            </div>
                          ) : e.restriction ? (
                            <span className="chip" title={restrictionHelp(e.restriction)}>
                              {restrictionLabel(e.restriction)}
                            </span>
                          ) : e.candidatesInside > 0 ? (
                            <span className="muted">
                              {t('files.candidatesInside', { count: e.candidatesInside })}
                            </span>
                          ) : (
                            <span className="muted">{t('files.discovered')}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-end">
                          <div className="flex justify-end gap-1">
                            {cand?.eligible && (
                              <label className="btn btn-sm" title={t('files.selectCandidate')}>
                                <input
                                  type="checkbox"
                                  aria-label={t('common.selectItem', { name: cand.displayName })}
                                  checked={selection.has(cand.id)}
                                  onChange={(ev) => toggle(cand.id, ev.target.checked)}
                                />
                                <span className="sr-only sm:not-sr-only">{t('common.select')}</span>
                              </label>
                            )}
                            {cand && (
                              <button
                                className="btn btn-sm"
                                onClick={() => onDetails(cand)}
                                aria-label={t('common.detailsFor', { name: cand.displayName })}
                              >
                                {t('common.details')}
                              </button>
                            )}
                            <RowMenu
                              entry={e}
                              reveal={Boolean(session?.revealSupported)}
                              onToast={say}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <aside className="card h-fit p-4 text-sm" aria-label={t('files.largestAria')}>
            <h3 className="mb-2 font-semibold">{t('files.largest')}</h3>
            {largest.length === 0 ? (
              <p className="muted text-xs">{t('files.noSizes')}</p>
            ) : (
              <ol className="flex flex-col gap-2">
                {largest.map((e) => {
                  const pct = totalKnown ? ((sizeOf(e) ?? 0) / totalKnown) * 100 : 0;
                  return (
                    <li key={e.path}>
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{e.name}</span>
                        <span className="tabular whitespace-nowrap">{bytes(sizeOf(e))}</span>
                      </div>
                      <div
                        className="mt-1 h-1.5 rounded-full"
                        style={{ background: 'var(--surface-2)' }}
                        aria-hidden="true"
                      >
                        <div
                          className="h-1.5 rounded-full"
                          style={{
                            width: `${Math.max(2, pct)}%`,
                            background: e.candidate ? 'var(--series-1)' : 'var(--axis)',
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="muted mt-3 text-xs">
              {t('files.barsLegend')}
              {scan &&
                ` ${t('files.categoriesHere', {
                  list:
                    [
                      ...new Set(
                        (data?.entries ?? [])
                          .filter((e) => e.candidate)
                          .map((e) => CATEGORY_LABELS[e.candidate!.category]),
                      ),
                    ].join(t('common.listSep')) || t('files.none'),
                })}`}
            </p>
          </aside>
        </div>
      )}
      {!data && loading && <p className="muted text-sm">{t('files.loadingFolderEllipsis')}</p>}
    </div>
  );
}

function RowMenu({
  entry,
  reveal,
  onToast,
}: {
  entry: BrowseEntry;
  reveal: boolean;
  onToast: (ok: boolean, m: string) => void;
}) {
  return (
    <>
      <button
        className="btn btn-sm"
        aria-label={t('files.copyPathOf', { name: entry.name })}
        title={t('files.copyTitle')}
        onClick={() =>
          copyText(entry.path).then((ok) =>
            onToast(ok, ok ? t('files.pathCopied') : t('details.copyFailed')),
          )
        }
      >
        {t('files.copy')}
      </button>
      {reveal && entry.restriction !== 'protected' && entry.restriction !== 'privacy-excluded' && (
        <button
          className="btn btn-sm"
          aria-label={t('files.revealAria', { name: entry.name })}
          onClick={() =>
            api
              .reveal(entry.path)
              .then(() => onToast(true, t('details.revealed')))
              .catch((err) => onToast(false, (err as Error).message))
          }
        >
          {t('files.reveal')}
        </button>
      )}
    </>
  );
}

/** Roots that are not inside another root (scan roots under home are reached by browsing). */
function topRoots(roots: string[]): string[] {
  return roots.filter(
    (r) => !roots.some((o) => o !== r && r.startsWith(o.endsWith('/') ? o : `${o}/`)),
  );
}
