import { useMemo, useState } from 'react';
import {
  CATEGORY_GROUP,
  storageAccounting,
  type ScanResult,
  type StorageCategory,
  type StorageGroup,
} from '@dsa/contracts';
import { bytes } from '../format';
import { useStore } from '../store';
import { useI18n, type MessageKey } from '../i18n';
import { GROUPS } from './StorageFigures';
import { Icon, type IconName } from './Icon';

const GROUP_ICON: Record<StorageGroup, IconName> = {
  developer: 'projects',
  media: 'media',
  personal: 'file',
  applications: 'applications',
  system: 'cpu',
  other: 'folder',
};

/**
 * Storage map of the comprehensive inventory (deep scan and full disk analysis): rings,
 * from the centre, storage group → category. The centre is the same "discovered" total as
 * the KPI and the coverage card, so every figure on the Overview adds up. Report-only:
 * nothing here can be selected; cleanup candidates have their own view.
 */
interface Node {
  id: string;
  label: string;
  bytes: number;
  files: number | null;
  color: string;
  category?: StorageCategory;
  icon: IconName;
  children?: Node[];
}

const SIZE = 400;
const C = SIZE / 2;
const R0 = 70;
const RING = 58;
const GAP = 0.004;

function arc(r1: number, r2: number, a0: number, a1: number): string {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
  const p = (r: number, a: number) => `${C + r * Math.sin(a)},${C - r * Math.cos(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r2, a0)} A${r2},${r2} 0 ${large} 1 ${p(r2, a1)} L${p(r1, a1)} A${r1},${r1} 0 ${large} 0 ${p(r1, a0)} Z`;
}

export function buildInventoryTree(
  scan: ScanResult,
  t: (k: MessageKey, v?: Record<string, string | number>) => string,
): Node {
  const a = storageAccounting(scan);
  const inv = scan.inventory!;
  const groups: Node[] = GROUPS.map((g) => {
    const cats: Node[] = Object.entries(inv.categories)
      .filter(
        ([k, v]) =>
          (CATEGORY_GROUP[k as StorageCategory] ?? 'other') === g.id && v.allocatedBytes > 0,
      )
      .map(([k, v]) => ({
        id: `cat:${k}`,
        label: t(`scat.${k}` as MessageKey),
        bytes: v.allocatedBytes,
        files: v.files,
        color: g.color,
        icon: GROUP_ICON[g.id],
        category: k as StorageCategory,
      }));
    const inCats = cats.reduce((s, c) => s + c.bytes, 0);
    const extra = a.byGroup[g.id] - inCats;
    // Cleanup items the scanners found outside the inventory's reach (other volumes).
    if (extra > 0)
      cats.push({
        id: `extra:${g.id}`,
        label: t('imap.outside'),
        bytes: extra,
        files: null,
        color: g.color,
        icon: GROUP_ICON[g.id],
      });
    cats.sort((x, y) => y.bytes - x.bytes);
    return {
      id: `group:${g.id}`,
      label: t(`sgroup.${g.id}` as MessageKey),
      bytes: a.byGroup[g.id as StorageGroup],
      files: null,
      color: g.color,
      icon: GROUP_ICON[g.id],
      children: cats,
    };
  })
    .filter((g) => g.bytes > 0)
    .sort((x, y) => y.bytes - x.bytes);
  return {
    id: 'root',
    label: t('imap.root'),
    bytes: a.discoveredBytes,
    files: a.discoveredFiles,
    color: 'var(--ink)',
    icon: 'layers',
    children: groups,
  };
}

export function InventoryMap({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const { t, locale } = useI18n();
  const { disk } = useStore();
  const tree = useMemo(
    () => buildInventoryTree({ ...scan, disk: disk ?? scan.disk }, t),
    [scan, disk, t, locale],
  );
  const [focusId, setFocusId] = useState('root');
  const [hover, setHover] = useState<string | null>(null);
  const focus = focusId === 'root' ? tree : (tree.children?.find((g) => g.id === focusId) ?? tree);
  const segs = useMemo(() => {
    const out: Array<{ node: Node; depth: number; a0: number; a1: number }> = [];
    const walk = (n: Node, depth: number, a0: number, a1: number) => {
      if (depth > 2 || !n.children?.length || n.bytes <= 0) return;
      let a = a0;
      for (const c of n.children) {
        const span = ((a1 - a0) * c.bytes) / n.bytes;
        if (span > 0.002) out.push({ node: c, depth, a0: a, a1: a + span });
        walk(c, depth + 1, a, a + span);
        a += span;
      }
    };
    walk(focus, 1, 0, Math.PI * 2);
    return out;
  }, [focus]);
  const hovered = hover
    ? (segs.find((s) => s.node.id === hover)?.node ??
      focus.children?.find((c) => c.id === hover) ??
      null)
    : null;
  const center = hovered ?? focus;
  const openCategory = (n: Node) => {
    if (n.category) sessionStorage.setItem('dsa-inv-category', n.category);
    localStorage.setItem('dsa-explorer-tab', 'storage');
    go('explorer');
  };
  const activate = (n: Node) => {
    if (n.children?.length) setFocusId(n.id);
    else openCategory(n);
  };

  if (tree.bytes === 0) return <p className="muted text-sm">{t('map.empty')}</p>;
  return (
    <div
      className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]"
      data-testid="inventory-map"
    >
      <div className="min-w-0">
        <nav aria-label={t('map.breadcrumbs')} className="mb-2 flex items-center gap-1 text-sm">
          {focus === tree ? (
            <span aria-current="location" className="muted text-xs">
              {tree.label}
            </span>
          ) : (
            <>
              <button className="linklike" onClick={() => setFocusId('root')}>
                {tree.label}
              </button>
              <span aria-hidden="true" className="muted">
                ›
              </span>
              <span aria-current="location" className="font-semibold">
                {focus.label}
              </span>
            </>
          )}
        </nav>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="mx-auto h-auto w-full max-w-[400px]"
          role="img"
          aria-label={t('map.aria', {
            what: focus.label,
            size: bytes(focus.bytes),
            list: (focus.children ?? [])
              .slice(0, 6)
              .map((c) => `${c.label} ${bytes(c.bytes)}`)
              .join(t('common.listSep')),
          })}
          onMouseLeave={() => setHover(null)}
        >
          {segs.map((s) => {
            const dim = hover !== null && hover !== s.node.id;
            const r1 = R0 + (s.depth - 1) * RING + 2;
            const r2 = R0 + s.depth * RING;
            return (
              <path
                key={s.node.id}
                d={arc(r1, r2, s.a0 + GAP, s.a1 - GAP)}
                fill={s.node.color}
                fillOpacity={(dim ? 0.3 : 1) * (s.depth === 1 ? 0.92 : 0.62)}
                stroke="var(--surface)"
                strokeWidth={1}
                style={{ cursor: s.node.children?.length ? 'zoom-in' : 'pointer' }}
                onClick={() => activate(s.node)}
                onMouseEnter={() => setHover(s.node.id)}
                data-node={s.node.id}
              />
            );
          })}
          <circle
            cx={C}
            cy={C}
            r={R0 - 4}
            fill="var(--surface-2)"
            style={{ cursor: focus !== tree ? 'zoom-out' : 'default' }}
            onClick={() => focus !== tree && setFocusId('root')}
          />
          <text x={C} y={C - 8} textAnchor="middle" fill="var(--ink-2)" fontSize="12">
            {center.label.length > 22 ? `${center.label.slice(0, 21)}…` : center.label}
          </text>
          <text
            x={C}
            y={C + 14}
            textAnchor="middle"
            fill="var(--ink)"
            fontSize="18"
            fontWeight="600"
          >
            {bytes(center.bytes)}
          </text>
        </svg>
      </div>
      <div className="min-w-0">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {focus === tree ? '' : t('map.listTitle', { name: focus.label })}
          </h3>
          <span className="muted tabular text-xs" data-testid="inventory-map-total">
            {bytes(focus.bytes)}
          </span>
        </div>
        <ul className="flex flex-col" data-testid="inventory-map-list">
          {(focus.children ?? []).map((n) => {
            const pct = focus.bytes ? (n.bytes / focus.bytes) * 100 : 0;
            return (
              <li key={n.id}>
                <button
                  className="grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-lg px-2 py-1.5 text-start hover:bg-[var(--surface-2)]"
                  style={hover === n.id ? { background: 'var(--surface-2)' } : undefined}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => activate(n)}
                  title={t(n.children?.length ? 'map.openGroup' : 'imap.openCategory', {
                    name: n.label,
                  })}
                >
                  <span
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-lg"
                    style={{
                      background: `color-mix(in srgb, ${n.color} 18%, transparent)`,
                      color: n.color,
                    }}
                  >
                    <Icon name={n.icon} size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{n.label}</span>
                    <span className="meter mt-1 block" style={{ height: 4 }} aria-hidden="true">
                      <span style={{ width: `${pct}%`, minWidth: 2, background: n.color }} />
                    </span>
                  </span>
                  <span className="tabular text-end text-sm">
                    {bytes(n.bytes)}
                    <span className="muted block text-xs">
                      {pct.toFixed(pct < 1 ? 1 : 0)}%
                      {n.files !== null &&
                        ` · ${t('cov.files', { count: n.files.toLocaleString() })}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
