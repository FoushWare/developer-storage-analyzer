import { useMemo, useState } from 'react';
import {
  CATEGORY_GROUP,
  CATEGORY_POSTURE,
  storageAccounting,
  type CleanupPosture,
  type ScanResult,
  type StorageCategory,
  type StorageInventory,
} from '@dsa/contracts';
import { useStore } from '../store';
import { bytes, ago } from '../format';
import { useDisplayPath } from '../privacy';
import { t as tr, useT, type MessageKey } from '../i18n';
import { Empty, Notice, SearchField, Section, ToolbarSelect } from './ui';
import { RevealButton } from './RevealButton';
import { Icon } from './Icon';

type View = 'all' | 'developer' | 'personal' | 'applications' | 'media' | 'protected';
const VIEWS: View[] = ['all', 'developer', 'personal', 'applications', 'media', 'protected'];

export const categoryLabel = (c: StorageCategory) => tr(`scat.${c}` as MessageKey);
const postureLabel = (p: CleanupPosture) => tr(`posture.${p}` as MessageKey);

/** Does a category belong to the chosen view? */
export function inView(c: StorageCategory, v: View): boolean {
  if (v === 'all') return true;
  if (v === 'protected')
    return CATEGORY_POSTURE[c] === 'protected' || CATEGORY_POSTURE[c] === 'report-only';
  return CATEGORY_GROUP[c] === v;
}

const MIN_SIZES = [0, 100e6, 1e9, 5e9];
const AGES = [0, 6, 12, 24];
const sep = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
const parentOf = (p: string) => {
  const s = sep(p);
  const i = p.lastIndexOf(s);
  return i <= 0 ? (i === 0 ? s : null) : p.slice(0, i);
};
const baseName = (p: string) => p.slice(p.lastIndexOf(sep(p)) + 1) || p;

/**
 * Storage explorer for the deep scan's inventory (report-only): categories with a view
 * switch, a folder tree with breadcrumbs (folder totals include everything below; the
 * remainder of a folder is shown as one row, so nested totals are never added twice),
 * and the largest files with filters and Reveal in Finder.
 */
export function InventoryExplorer({ go }: { go: (p: string) => void }) {
  const { scan, rescan, live } = useStore();
  const t = useT();
  if (!scan?.inventory)
    return (
      <Empty
        icon="layers"
        title={t('inv.none')}
        action={
          <button
            className="btn btn-primary mt-2"
            disabled={Boolean(live)}
            onClick={() => {
              void rescan('full');
              go('overview');
            }}
          >
            {t('cov.targetedAction')}
          </button>
        }
      >
        {null}
      </Empty>
    );
  return <InventoryBody scan={scan} inv={scan.inventory} />;
}

function InventoryBody({ scan, inv }: { scan: ScanResult; inv: StorageInventory }) {
  const t = useT();
  const [view, setView] = useState<View>('all');
  const acct = useMemo(() => storageAccounting(scan), [scan]);
  const cats = acct.byCategory.filter((c) => inView(c.category, view));
  const max = Math.max(1, ...cats.map((c) => c.allocatedBytes));
  const viewTotal = cats.reduce((a, c) => a + c.allocatedBytes, 0);
  return (
    <div className="flex flex-col gap-4" data-testid="inventory-explorer">
      <div className="flex flex-wrap items-center gap-3">
        <div className="seg" role="tablist" aria-label={t('inv.view')}>
          {VIEWS.map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              data-testid={`inv-view-${v}`}
            >
              {t(`inv.group.${v}` as MessageKey)}
            </button>
          ))}
        </div>
        <span className="muted tabular text-sm">{bytes(viewTotal)}</span>
      </div>
      <Notice tone="info">{t('inv.reportOnly')}</Notice>
      <Section title={t('inv.categories')} description={t('inv.categoriesDesc')}>
        <ul className="flex flex-col gap-1.5" data-testid="inv-categories">
          {cats.map((c) => (
            <li
              key={c.category}
              className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm"
              data-category={c.category}
            >
              <span className="truncate">{categoryLabel(c.category)}</span>
              <span className="meter" style={{ height: 8 }} aria-hidden="true">
                <span style={{ width: `${(c.allocatedBytes / max) * 100}%` }} />
              </span>
              <span className="tabular whitespace-nowrap text-end">
                {bytes(c.allocatedBytes)}{' '}
                <span className="subtle text-xs">
                  {t('cov.files', { count: c.files.toLocaleString() })} ·{' '}
                  {postureLabel(CATEGORY_POSTURE[c.category])}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <FolderTree inv={inv} view={view} />
      <LargestFiles inv={inv} view={view} />
    </div>
  );
}

function FolderTree({ inv, view }: { inv: StorageInventory; view: View }) {
  const t = useT();
  const dp = useDisplayPath();
  const roots = inv.roots.filter((r) => r.status === 'scanned' || r.status === 'partial');
  const [cwd, setCwd] = useState<string | null>(null);
  const byPath = useMemo(() => new Map(inv.directories.map((d) => [d.path, d])), [inv]);
  const children = useMemo(() => {
    const m = new Map<string, StorageInventory['directories']>();
    for (const d of inv.directories) {
      const p = parentOf(d.path);
      if (!p) continue;
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push(d);
    }
    for (const l of m.values()) l.sort((a, b) => b.allocatedBytes - a.allocatedBytes);
    return m;
  }, [inv]);
  const current = cwd ? byPath.get(cwd) : null;
  const rows = cwd
    ? (children.get(cwd) ?? []).filter((d) => !d.topCategory || inView(d.topCategory, view))
    : roots.map((r) => byPath.get(r.path)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  const listed = (cwd ? (children.get(cwd) ?? []) : []).reduce((a, d) => a + d.allocatedBytes, 0);
  const rest = current ? Math.max(0, current.allocatedBytes - listed) : 0;
  const max = Math.max(1, ...rows.map((r) => r.allocatedBytes), rest);
  // Breadcrumbs from the root that contains cwd.
  const crumbs: string[] = [];
  if (cwd) {
    const root = roots.find((r) => cwd === r.path || cwd.startsWith(r.path + sep(cwd)));
    for (let p: string | null = cwd; p; p = parentOf(p)) {
      crumbs.unshift(p);
      if (!root || p === root.path) break;
    }
  }
  return (
    <Section title={t('inv.folders')} description={t('inv.foldersDesc')}>
      <nav
        aria-label={t('inv.rootsLabel')}
        className="mb-2 flex flex-wrap items-center gap-1 text-sm"
      >
        <button className="linklike" onClick={() => setCwd(null)} data-testid="inv-crumb-root">
          {t('inv.rootsLabel')}
        </button>
        {crumbs.map((c) => (
          <span key={c} className="flex items-center gap-1">
            <span aria-hidden="true" className="subtle">
              ›
            </span>
            <button
              className="linklike"
              onClick={() => setCwd(c)}
              aria-current={c === cwd ? 'location' : undefined}
            >
              <bdi dir="ltr">{c === crumbs[0] ? dp(c) : baseName(c)}</bdi>
            </button>
          </span>
        ))}
      </nav>
      <table className="data tabular w-full table-fixed" data-testid="inv-folders">
        <thead>
          <tr>
            <th scope="col">{t('inv.colName')}</th>
            <th scope="col" className="w-40">
              {t('inv.colSize')}
            </th>
            <th scope="col" className="hidden w-44 md:table-cell">
              {t('inv.colCategory')}
            </th>
            <th scope="col" className="w-24" />
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 200).map((d) => {
            const hasKids = (children.get(d.path)?.length ?? 0) > 0;
            return (
              <tr key={d.path} data-path={d.path}>
                <td className="truncate">
                  <button
                    className="linklike inline-flex max-w-full items-center gap-1.5 text-start"
                    onClick={() => setCwd(d.path)}
                    disabled={!hasKids}
                    title={dp(d.path)}
                  >
                    <Icon name="folder" size={14} />
                    <span className="truncate" dir="ltr">
                      {cwd ? baseName(d.path) : dp(d.path)}
                    </span>
                  </button>
                  {d.incomplete && (
                    <span
                      className="chip ms-2 text-[11px]"
                      title={t('inv.incomplete')}
                      style={{ color: 'var(--warning-ink)' }}
                    >
                      ≥
                    </span>
                  )}
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <span className="meter flex-1" style={{ height: 6 }} aria-hidden="true">
                      <span style={{ width: `${(d.allocatedBytes / max) * 100}%` }} />
                    </span>
                    <span className="whitespace-nowrap">
                      {d.incomplete ? '≥' : ''}
                      {bytes(d.allocatedBytes)}
                    </span>
                  </div>
                </td>
                <td className="muted hidden truncate text-xs md:table-cell">
                  {d.topCategory ? categoryLabel(d.topCategory) : ''}
                </td>
                <td className="text-end">
                  <RevealButton path={d.path} name={baseName(d.path)} compact />
                </td>
              </tr>
            );
          })}
          {cwd && rest > 0 && (
            <tr className="muted" data-testid="inv-rest">
              <td className="italic">{t('inv.rest')}</td>
              <td>
                <div className="flex items-center gap-2">
                  <span className="meter flex-1" style={{ height: 6 }} aria-hidden="true">
                    <span
                      style={{ width: `${(rest / max) * 100}%`, background: 'var(--cat-other)' }}
                    />
                  </span>
                  <span className="whitespace-nowrap">{bytes(rest)}</span>
                </div>
              </td>
              <td className="hidden md:table-cell" />
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </Section>
  );
}

function LargestFiles({ inv, view }: { inv: StorageInventory; view: View }) {
  const t = useT();
  const dp = useDisplayPath();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(() => {
    // A category picked on the Overview storage map (one time).
    const v = sessionStorage.getItem('dsa-inv-category') ?? '';
    sessionStorage.removeItem('dsa-inv-category');
    return v;
  });
  const [minSize, setMinSize] = useState(0);
  const [age, setAge] = useState(0);
  const [posture, setPosture] = useState('');
  const present = useMemo(
    () => [...new Set(inv.largestFiles.map((f) => f.category))].sort(),
    [inv],
  );
  const now = Date.now();
  const files = inv.largestFiles.filter((f) => {
    if (!inView(f.category, view)) return false;
    if (cat && f.category !== cat) return false;
    if (posture && CATEGORY_POSTURE[f.category] !== posture) return false;
    if (f.allocatedBytes < minSize) return false;
    if (age && (!f.modifiedAt || now - Date.parse(f.modifiedAt) < age * 30.44 * 86_400_000))
      return false;
    if (q && !f.path.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });
  return (
    <Section
      title={t('inv.files')}
      description={t('inv.filesDesc')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <SearchField value={q} onChange={setQ} label={t('inv.search')} />
          <ToolbarSelect label={t('inv.category')} value={cat} onChange={setCat}>
            <option value="">{t('inv.anyCategory')}</option>
            {present.map((c) => (
              <option key={c} value={c}>
                {categoryLabel(c)}
              </option>
            ))}
          </ToolbarSelect>
          <ToolbarSelect label={t('inv.posture')} value={posture} onChange={setPosture}>
            <option value="">{t('inv.anyPosture')}</option>
            {(
              [
                'reproducible-cache',
                'potential-candidate',
                'manual-review',
                'protected',
                'report-only',
                'unknown',
              ] as CleanupPosture[]
            ).map((p) => (
              <option key={p} value={p}>
                {postureLabel(p)}
              </option>
            ))}
          </ToolbarSelect>
          <ToolbarSelect
            label={t('inv.minSize')}
            value={minSize}
            onChange={(v) => setMinSize(Number(v))}
          >
            {MIN_SIZES.map((s) => (
              <option key={s} value={s}>
                {s ? `≥ ${bytes(s)}` : t('inv.anySize')}
              </option>
            ))}
          </ToolbarSelect>
          <ToolbarSelect label={t('inv.modified')} value={age} onChange={(v) => setAge(Number(v))}>
            {AGES.map((a) => (
              <option key={a} value={a}>
                {a ? t('inv.olderThan', { n: a }) : t('inv.anyTime')}
              </option>
            ))}
          </ToolbarSelect>
        </div>
      }
    >
      {files.length === 0 ? (
        <p className="muted text-sm">{t('inv.noFiles')}</p>
      ) : (
        <table className="data tabular w-full table-fixed" data-testid="inv-files">
          <thead>
            <tr>
              <th scope="col">{t('inv.colName')}</th>
              <th scope="col" className="w-24 text-end">
                {t('inv.colSize')}
              </th>
              <th scope="col" className="hidden w-48 md:table-cell">
                {t('inv.colCategory')}
              </th>
              <th scope="col" className="hidden w-28 lg:table-cell">
                {t('inv.colModified')}
              </th>
              <th scope="col" className="w-24" />
            </tr>
          </thead>
          <tbody>
            {files.slice(0, 300).map((f) => (
              <tr key={f.path} data-category={f.category}>
                <td className="truncate" title={dp(f.path)}>
                  <span className="block truncate font-medium" dir="ltr">
                    {baseName(f.path)}
                  </span>
                  <span className="subtle block truncate text-xs" dir="ltr">
                    {dp(parentOf(f.path))}
                  </span>
                </td>
                <td className="text-end">{bytes(f.allocatedBytes)}</td>
                <td className="hidden text-xs md:table-cell">
                  <span className="block truncate">{categoryLabel(f.category)}</span>
                  <span className="subtle block truncate">
                    {f.productionRole
                      ? t(`inv.role.${f.productionRole}` as MessageKey)
                      : postureLabel(CATEGORY_POSTURE[f.category])}
                  </span>
                </td>
                <td className="muted hidden text-xs lg:table-cell">{ago(f.modifiedAt)}</td>
                <td className="text-end">
                  <RevealButton path={f.path} name={baseName(f.path)} compact />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
