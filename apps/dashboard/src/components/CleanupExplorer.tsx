import { CheckoutReview } from './CheckoutReview';
import { developerCoverage } from '../developerModel';
import { useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react';
import { type Candidate, type ScanResult, type BrowseResult, RISK_LEVELS } from '@dsa/contracts';
import { isCleanupOpportunity } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { useI18n } from '../i18n';
import { api } from '../api';
import { bytes } from '../format';
import { useDisplayPath } from '../privacy';
import { labels, treeRows, selectable, estimateText, type Group, type Row } from '../cleanupTree';
import { openExplorer } from '../storageModel';
import { scatLabel } from './StorageBrowser';
import { CandidateDetails } from './CandidateDetails';
import { RevealButton } from './RevealButton';
import { RiskBadge } from './ui';
import { Icon } from './Icon';

export function CleanupExplorer({
  jump,
  scan,
  open,
  close,
  go,
}: {
  jump: number;
  scan: ScanResult;
  open: boolean;
  close: () => void;
  go: (p: string) => void;
}) {
  const { selection, setSelection, excluded, toggle, selectNone, live, openReview, session } =
    useStore();
  const { t, dir } = useI18n(),
    dp = useDisplayPath();
  const ar = dir === 'rtl',
    m = (en: string, arab: string) => (ar ? arab : en);
  const modal = useRef<HTMLDialogElement>(null),
    body = useRef<HTMLDivElement>(null),
    scroll = useRef(0);
  const [query, search] = useState(''),
    [risk, filter] = useState(''),
    [cat, category] = useState(''),
    [sort, order] = useState('size'),
    [tab, view] = useState(0);
  const [expanded, expand] = useState<Set<string>>(new Set());
  useLayoutEffect(() => {
    if (jump) {
      category('projects');
      view(0);
      search('');
      filter('');
      expand((old) => new Set([...old, 'group:projects']));
      scroll.current = 0;
    }
  }, [jump]);
  const [limit, more] = useState(80);
  const [detail, inspect] = useState<Candidate | null>(null);
  const [folders, load] = useState<Record<string, BrowseResult | null>>({});
  const rows = useMemo(() => treeRows(scan), [scan]);
  const chosen = scan.candidates.filter((c) => selection.has(c.id) && selectable(c));
  const unknown = m('Unavailable', 'غير متاح');
  const estimate = (cs: Candidate[]) => estimateText(cs, bytes, unknown);
  const selected = estimate(chosen);
  const groupName = (g: Group) => labels[g][ar ? 1 : 0];
  const name = (r: Row) => (r.category ? scatLabel(t, r.category) : r.name);
  const title = m('Review & cleanup', 'المراجعة والتنظيف');
  const groups = Object.keys(labels) as Group[];
  const byPath = useMemo(() => new Map(rows.map((r) => [r.path, r])), [rows]);
  const visible = (open ? rows : [])
    .filter(
      (r) =>
        (!cat || cat === r.group) &&
        (!risk || (r.c?.risk ?? 'protected') === risk) &&
        (!tab || (tab === 1 ? selection.has(r.id) : !selectable(r.c) || excluded.has(r.id))) &&
        [name(r), r.path, r.project, r.c?.project?.name, groupName(r.group)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'size'
        ? (b.size ?? -1) - (a.size ?? -1)
        : sort === 'risk'
          ? RISK_LEVELS.indexOf(b.c?.risk ?? 'protected') -
            RISK_LEVELS.indexOf(a.c?.risk ?? 'protected')
          : name(a).localeCompare(name(b)),
    );
  useLayoutEffect(() => {
    const d = modal.current;
    if (!d) return;
    if (open) {
      d.showModal();
      body.current!.scrollTop = scroll.current;
    } else d.close();
  }, [open]);
  useEffect(() => {
    if (live && open) {
      inspect(null);
      close();
    }
  }, [live, open, close]);
  const leave = () => {
    scroll.current = body.current?.scrollTop ?? 0;
    modal.current?.close();
    close();
  };
  function flip(id: string) {
    expand((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function browse(r: Row) {
    leave();
    if (r.path) {
      const path = r.folder ? r.path : r.path.slice(0, r.path.lastIndexOf('/'));
      sessionStorage.setItem('dsa-browse-path', path);
      openExplorer(go, { scope: 'files' });
    } else if (r.category) openExplorer(go, { scope: 'all', category: r.category });
    else openExplorer(go, { scope: 'candidates', candidateCategory: r.c?.category });
  }
  function render(r: Row, depth = 0): React.ReactNode {
    const c = r.c,
      can = selectable(c),
      path = r.path;
    const folder = path && r.folder && !session?.presentation;
    const checkout =
      r.group === 'projects' && path && folder
        ? scan.inventory?.checkouts?.find((x) => x.root === path)
        : undefined;
    const project = path && (checkout || scan.projects.some((x) => x.root === path));
    const generated = project
      ? rows.filter((x) => x.project === path && x.c && !x.c.personalData)
      : [];
    const isOpen = expanded.has(r.id);
    const children = folders[r.id];
    const status = c
      ? !can
        ? c.reason
        : excluded.has(c.id)
          ? m('Excluded by you', 'مستبعد باختيارك')
          : c.personalData
            ? t('personal.trashOnly')
            : m('Eligible', 'مؤهل')
      : r.reason
        ? m('Not fully analyzed', 'غير مكتمل التحليل') + ' · ' + r.reason
        : m(
            'Inventory only · no verified cleanup target',
            'للعرض فقط · لم يتم التحقق من إمكانية التنظيف',
          );
    return (
      <div key={r.id}>
        <div className="ce-row" style={{ paddingInlineStart: 12 + Math.min(depth, 3) * 12 }}>
          <div className="flex min-w-0 items-center gap-2">
            {folder && (
              <button
                className="ce-toggle"
                aria-expanded={isOpen}
                aria-label={name(r)}
                onClick={() => {
                  flip(r.id);
                  if (!isOpen && !children)
                    api
                      .browse(path!, false)
                      .then((data) => load((old) => ({ ...old, [r.id]: data })))
                      .catch(() => load((old) => ({ ...old, [r.id]: null })));
                }}
              >
                {isOpen ? '▾' : '▸'}
              </button>
            )}
            <input
              type="checkbox"
              aria-label={name(r)}
              disabled={!can || !!live || session?.cleanupSupported === false}
              checked={can && selection.has(r.id)}
              onChange={(e) => toggle(r.id, e.target.checked)}
            />
            <div className="min-w-0">
              <strong className="block truncate">{name(r)}</strong>
              <small className="muted block truncate" dir="ltr">
                {dp(path) || c?.resourceId || status}
              </small>
            </div>
          </div>
          <span>
            {r.size == null ? unknown : bytes(r.size)}
            <small className="muted block">
              {m('Estimate', 'التقدير')} ·{' '}
              {can && c?.sizes.reclaimableBytes != null ? bytes(c.sizes.reclaimableBytes) : '—'}
            </small>
          </span>
          <div>
            <RiskBadge risk={c?.risk ?? 'protected'} />
            <small className="muted block">{can ? status : m('Read only', 'للقراءة فقط')}</small>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button className="linklike" onClick={() => (c ? inspect(c) : flip('info:' + r.id))}>
              {project ? m('Review project', 'مراجعة المشروع') : m('Details', 'التفاصيل')}
            </button>
            <button className="linklike" onClick={() => browse(r)}>
              {t('nav.explorer')}
            </button>
            {path && <RevealButton compact path={path} name={name(r)} />}
          </div>
        </div>
        {project && path && expanded.has('info:' + r.id) ? (
          <>
            <CheckoutReview root={path} c={checkout} scan={scan} close={leave} />
            {generated.length > 0 && (
              <details>
                <summary>{m('Clean generated files only', 'تنظيف الملفات المولدة فقط')}</summary>
                {generated.map((x) => render(x, depth + 1))}
              </details>
            )}
          </>
        ) : (
          !c &&
          expanded.has('info:' + r.id) && (
            <p className="panel-quiet break-all p-3">
              {dp(path)} · {status} · {r.size == null ? unknown : bytes(r.size)}
            </p>
          )
        )}
        {folder && isOpen && (
          <div className="ps-2">
            {!children || children.error ? (
              <p>{children === undefined ? t('capacity.loading') : unknown}</p>
            ) : (
              <>
                {children.entries.slice(0, limit).map((e) => {
                  const match = byPath.get(e.path);
                  if (
                    (risk && (match?.c?.risk ?? 'protected') !== risk) ||
                    (tab === 1 && (!match || !selection.has(match.id))) ||
                    (tab === 2 && match && selectable(match.c) && !excluded.has(match.id))
                  )
                    return null;
                  return render(
                    match ?? {
                      id: 'child:' + e.path,
                      name: e.name,
                      path: e.path,
                      folder: e.browsable,
                      group: r.group,
                      size: e.sizeBytes,
                      reason: e.restriction ?? undefined,
                    },
                    depth + 1,
                  );
                })}
                {children.entries.length > limit && loadMore()}
                {(children.truncated || !children.entries.length) && (
                  <p className="muted">
                    {children.truncated
                      ? m('Partial listing', 'قائمة جزئية')
                      : m('No entries', 'لا توجد عناصر')}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  function loadMore() {
    return (
      <button className="btn btn-sm" onClick={() => more((n) => n + 80)}>
        {m('Load more', 'عرض المزيد')}
      </button>
    );
  }
  if (!open) return null;
  const summaries = [
    t('kpi.savings'),
    m('Selected estimate', 'التقدير المحدد'),
    m('Selected items', 'عدد العناصر'),
  ];
  const counts = [estimate(scan.candidates.filter(isCleanupOpportunity)), selected, chosen.length];
  return (
    <>
      <dialog
        ref={modal}
        className="card cleanup-explorer"
        data-testid="cleanup-explorer"
        aria-label={title}
        onCancel={(e) => {
          e.preventDefault();
          leave();
        }}
      >
        <header className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">{title}</h2>
            {developerCoverage(scan) !== 'broad' && (
              <small className="muted me-auto ms-3">{t('cov.partial')}</small>
            )}
            <button className="icon-btn" aria-label={t('common.closeDialog')} onClick={leave}>
              <Icon name="x" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {summaries.map((label, i) => (
              <div key={label} className="panel-quiet min-w-0 p-2 text-xs">
                {label}
                <strong className="block text-base">{counts[i]}</strong>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <input
              className="input min-w-0 flex-1"
              type="search"
              aria-label={m('Search', 'بحث')}
              placeholder={m('Search files and categories', 'بحث في الملفات والفئات')}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              className="input"
              aria-label={m('Risk', 'المخاطر')}
              value={risk}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">{m('All risks', 'كل المخاطر')}</option>
              {RISK_LEVELS.map((r, i) => (
                <option key={r} value={r}>
                  {ar ? ['منخفض', 'متوسط', 'مرتفع', 'محمي'][i] : r}
                </option>
              ))}
            </select>
            <select
              className="input"
              aria-label={m('Category', 'الفئة')}
              value={cat}
              onChange={(e) => category(e.target.value)}
            >
              <option value="">{m('All categories', 'كل الفئات')}</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {groupName(g)}
                </option>
              ))}
            </select>
            <select
              className="input"
              aria-label={m('Sort', 'ترتيب')}
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              {['size', 'name', 'risk'].map((s, i) => (
                <option key={s} value={s}>
                  {ar ? ['الحجم', 'الاسم', 'المخاطر'][i] : s}
                </option>
              ))}
            </select>
            {[
              m('All', 'الكل'),
              t('metric.selected'),
              m('Protected / excluded', 'محمي / مستبعد'),
            ].map((l, i) => (
              <button
                key={l}
                className={'btn btn-sm ' + (tab === i ? 'btn-primary' : '')}
                aria-pressed={tab === i}
                onClick={() => view(i)}
              >
                {l}
              </button>
            ))}
          </div>
        </header>
        <div ref={body} className="ce-body">
          <div className="ce-row ce-head">
            <span>{m('Item', 'العنصر')}</span>
            <span>{m('Allocated', 'المساحة')}</span>
            <span>{m('Risk', 'المخاطر')}</span>
            <span>{m('Actions', 'الإجراءات')}</span>
          </div>
          {!visible.length && (
            <p className="muted p-4">{m('No matching items', 'لا توجد عناصر مطابقة')}</p>
          )}
          {groups.map((g) => {
            const list = visible.filter((r) => r.group === g);
            if (!list.length) return null;
            const cs = list.flatMap((r) => (r.c && isCleanupOpportunity(r.c) ? [r.c] : []));
            const id = 'group:' + g;
            const active = expanded.has(id);
            const bulk = list.filter(
              (r) =>
                r.c &&
                selectable(r.c) &&
                !r.c.personalData &&
                r.c.risk === 'low' &&
                r.c.cleanup.method === 'trash' &&
                isCleanupOpportunity(r.c),
            );
            const checked = bulk.filter((r) => selection.has(r.id)).length;
            const projectMap = new Map<string, Row[]>();
            for (const r of list.slice(0, limit)) {
              const p = r.project ?? '';
              if (!projectMap.has(p)) projectMap.set(p, []);
              projectMap.get(p)!.push(r);
            }
            return (
              <section key={g}>
                <div className="flex items-center gap-2">
                  {bulk.length > 0 && (
                    <label className="flex shrink-0 flex-col items-center text-xs">
                      <input
                        type="checkbox"
                        aria-label={
                          groupName(g) + ' · ' + m('Low risk Trash only', 'منخفض المخاطر للسلة فقط')
                        }
                        disabled={!!live || !session?.cleanupSupported}
                        checked={checked === bulk.length}
                        ref={(e) => {
                          if (e) e.indeterminate = checked > 0 && checked < bulk.length;
                        }}
                        onChange={(e) => {
                          const next = new Set(selection);
                          for (const x of bulk) {
                            if (e.target.checked) next.add(x.id);
                            else next.delete(x.id);
                          }
                          setSelection(next);
                        }}
                      />
                      {m('Low', 'منخفض')} {checked}/{bulk.length}
                    </label>
                  )}
                  <button
                    className="ce-row ce-group min-w-0"
                    aria-expanded={active}
                    onClick={() => flip(id)}
                  >
                    <span className="flex items-center gap-2">
                      {active ? '▾' : '▸'} <Icon name="folder" size={17} />
                      {groupName(g)} ({list.length})
                    </span>
                    <span>{cs.length ? estimate(cs) : '—'}</span>
                    <small>
                      {cs.length
                        ? m('Potential', 'التوفير المحتمل')
                        : m('Review only', 'للمراجعة فقط')}
                    </small>
                  </button>
                </div>
                {active && (
                  <>
                    {[...projectMap].map(([p, rs]) =>
                      p ? (
                        <div key={p}>
                          <button
                            className="linklike p-2"
                            aria-expanded={expanded.has(id + p)}
                            onClick={() => flip(id + p)}
                          >
                            {expanded.has(id + p) ? '▾' : '▸'} {dp(p)}
                          </button>
                          {expanded.has(id + p) && rs.map((r) => render(r, 1))}
                        </div>
                      ) : (
                        rs.map((r) => render(r))
                      ),
                    )}
                    {list.length > limit && loadMore()}
                  </>
                )}
              </section>
            );
          })}
        </div>
        <footer className="flex flex-wrap items-center gap-2">
          <div className="me-auto text-sm">
            <strong>
              {chosen.length} · {selected}
            </strong>
            <small className="muted block">{t('overview.recNever')}</small>
          </div>
          <button className="btn" onClick={leave}>
            {t('common.cancel')}
          </button>
          <button className="btn" onClick={selectNone} disabled={!chosen.length}>
            {t('bar.clear')}
          </button>
          <button
            data-testid="ce-review"
            className="btn btn-primary"
            disabled={
              !chosen.length ||
              !!live ||
              session?.cleanupSupported === false ||
              chosen.length !== selection.size
            }
            onClick={() => {
              leave();
              openReview();
            }}
          >
            {m('Review selection', 'مراجعة التحديد')} <Icon name="arrowRight" size={16} />
          </button>
        </footer>
      </dialog>
      <CandidateDetails candidate={detail} onClose={() => inspect(null)} />
    </>
  );
}
