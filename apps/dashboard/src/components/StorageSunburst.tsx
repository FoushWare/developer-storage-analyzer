import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Candidate } from '@dsa/contracts';
import { outermostOnly } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { bytes, CATEGORY_LABELS, FAMILIES, familyOf } from '../format';
import { useDisplayPath } from '../privacy';
import { riskIcon } from './ui';
import { useI18n, type MessageKey } from '../i18n';
import { mediaKindLabel } from './mediaLabels';

/**
 * Interactive storage map (#101): a sunburst of everything the latest scan discovered,
 * with a synchronised list beside it. Rings, from the centre: storage family → category
 * (or media kind) → item. Click a ring to drill in, use the breadcrumbs to go back.
 *
 * Why a sunburst here (the Explorer keeps its treemap): it shows the hierarchy and the
 * drill-down path at once, and the list carries exact sizes, so precise comparison does
 * not depend on reading angles. Colour = family (fixed slots); hatching = report-only or
 * protected; an outline = selected for cleanup. Navigating never selects anything:
 * selection only happens through the explicit checkboxes in the list.
 *
 * Only discovered storage is drawn, and each byte once: items nested in another selected
 * item are dropped (outermostOnly), personal files are their own family.
 */

export interface MapNode {
  id: string;
  label: string;
  bytes: number;
  color: string;
  kind: 'root' | 'family' | 'category' | 'item' | 'rest';
  candidate?: Candidate;
  children?: MapNode[];
  /** Leaf candidates under this node (for status and group selection). */
  leaves: Candidate[];
}

const MAX_ITEMS = 12;
const PERSONAL_COLOR = 'var(--cat-personal)';

/** Group checkbox scope: eligible developer items that are not high risk (never personal). */
export function bulkSelectable(c: Candidate): boolean {
  return c.eligible && !c.personalData && c.risk !== 'high' && c.risk !== 'protected';
}

export function buildStorageTree(
  candidates: readonly Candidate[],
  t: (k: MessageKey, v?: Record<string, string | number>) => string,
): MapNode {
  const items = outermostOnly(candidates).filter((c) => (c.sizes.allocatedBytes ?? 0) > 0);
  const sum = (l: Candidate[]) => l.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const itemNodes = (list: Candidate[], color: string, parent: string): MapNode[] => {
    const sorted = [...list].sort(
      (a, b) => (b.sizes.allocatedBytes ?? 0) - (a.sizes.allocatedBytes ?? 0),
    );
    const top = sorted.slice(0, MAX_ITEMS).map<MapNode>((c) => ({
      id: c.id,
      label: c.displayName,
      bytes: c.sizes.allocatedBytes ?? 0,
      color,
      kind: 'item',
      candidate: c,
      leaves: [c],
    }));
    const rest = sorted.slice(MAX_ITEMS);
    if (rest.length)
      top.push({
        id: `${parent}:rest`,
        label: t('map.smaller', { count: rest.length }),
        bytes: sum(rest),
        color,
        kind: 'rest',
        leaves: rest,
      });
    return top;
  };
  const group = <K extends string>(
    list: Candidate[],
    key: (c: Candidate) => K,
    label: (k: K) => string,
    color: string,
    prefix: string,
  ): MapNode[] => {
    const m = new Map<K, Candidate[]>();
    for (const c of list) m.set(key(c), [...(m.get(key(c)) ?? []), c]);
    return [...m.entries()]
      .map(([k, l]) => ({
        id: `${prefix}:${k}`,
        label: label(k),
        bytes: sum(l),
        color,
        kind: 'category' as const,
        leaves: l,
        children: itemNodes(l, color, `${prefix}:${k}`),
      }))
      .sort((a, b) => b.bytes - a.bytes);
  };

  const dev = items.filter((c) => !c.personalData);
  const personal = items.filter((c) => c.personalData);
  const families: MapNode[] = FAMILIES.map((f) => {
    const own = dev.filter((c) => familyOf(c.category).id === f.id);
    return {
      id: `family:${f.id}`,
      label: f.label,
      bytes: sum(own),
      color: f.color,
      kind: 'family' as const,
      leaves: own,
      children: group(
        own,
        (c) => c.category,
        (k) => CATEGORY_LABELS[k],
        f.color,
        f.id,
      ),
    };
  });
  if (personal.length)
    families.push({
      id: 'family:personal',
      label: t('map.personal'),
      bytes: sum(personal),
      color: PERSONAL_COLOR,
      kind: 'family',
      leaves: personal,
      children: group(
        personal,
        (c) => c.media?.kind ?? c.category,
        (k) =>
          k === 'backups' || k === 'large-files'
            ? CATEGORY_LABELS[k]
            : mediaKindLabel(k as Parameters<typeof mediaKindLabel>[0]),
        PERSONAL_COLOR,
        'personal',
      ),
    });
  const kids = families.filter((f) => f.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  return {
    id: 'root',
    label: t('map.discovered'),
    bytes: sum(items),
    color: 'var(--surface-2)',
    kind: 'root',
    leaves: items,
    children: kids,
  };
}

function findPath(node: MapNode, id: string): MapNode[] | null {
  if (node.id === id) return [node];
  for (const c of node.children ?? []) {
    const p = findPath(c, id);
    if (p) return [node, ...p];
  }
  return null;
}

/** Status of a node's leaves, for colour treatment and the legend. */
function statusOf(n: MapNode): 'removable' | 'report' | 'protected' | 'mixed' {
  const l = n.leaves;
  if (l.length && l.every((c) => c.risk === 'protected')) return 'protected';
  if (l.length && l.every((c) => !c.eligible)) return 'report';
  if (l.every((c) => c.eligible)) return 'removable';
  return 'mixed';
}

// ------------------------------------------------------------------ geometry

const SIZE = 440;
const C = SIZE / 2;
const R0 = 74;
/** Rings share the space between the centre and the edge, so every depth fits the box. */
const ringFor = (depths: number) => (C - R0 - 6) / Math.max(1, depths);
const GAP = 0.004;

function arc(r1: number, r2: number, a0: number, a1: number): string {
  const full = a1 - a0 >= Math.PI * 2 - 1e-6;
  if (full) a1 = a0 + Math.PI * 2 - 1e-4;
  const p = (r: number, a: number) => `${C + r * Math.sin(a)},${C - r * Math.cos(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return [
    `M${p(r2, a0)}`,
    `A${r2},${r2} 0 ${large} 1 ${p(r2, a1)}`,
    `L${p(r1, a1)}`,
    `A${r1},${r1} 0 ${large} 0 ${p(r1, a0)}`,
    'Z',
  ].join(' ');
}

interface Seg {
  node: MapNode;
  depth: number;
  a0: number;
  a1: number;
}

function layout(focus: MapNode): Seg[] {
  const out: Seg[] = [];
  const walk = (n: MapNode, depth: number, a0: number, a1: number) => {
    if (depth > 3 || !n.children?.length || n.bytes <= 0) return;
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
}

// ------------------------------------------------------------------ component

export function StorageSunburst({
  candidates,
  onDetails,
}: {
  candidates: readonly Candidate[];
  onDetails: (c: Candidate) => void;
}) {
  const { t, locale } = useI18n();
  const { selection, toggle, setSelection } = useStore();
  const dp = useDisplayPath();
  const tree = useMemo(() => buildStorageTree(candidates, t), [candidates, t, locale]);
  const [focusId, setFocusId] = useState('root');
  const [hover, setHover] = useState<{ id: string; x: number; y: number; list?: boolean } | null>(
    null,
  );
  const box = useRef<HTMLDivElement>(null);
  const path = findPath(tree, focusId) ?? [tree];
  const focus = path.at(-1)!;
  const segs = useMemo(() => layout(focus), [focus]);
  const RING = ringFor(Math.max(0, ...segs.map((s) => s.depth)));
  const hovered = hover ? (findPath(tree, hover.id)?.at(-1) ?? null) : null;
  const highlight = hovered ? (findPath(focus, hovered.id) ?? []).map((n) => n.id) : [];

  const drill = (n: MapNode) => {
    if (n.children?.length) setFocusId(n.id);
    else if (n.candidate) onDetails(n.candidate);
  };

  /** Group selection: adds or removes only the bulk-selectable items of the group. */
  const groupState = (n: MapNode) => {
    const pick = n.leaves.filter(bulkSelectable);
    const on = pick.filter((c) => selection.has(c.id)).length;
    return { pick, state: on === 0 ? 'off' : on === pick.length ? 'on' : 'mixed' } as const;
  };
  const setGroup = (n: MapNode, on: boolean) => {
    const pick = groupState(n).pick.map((c) => c.id);
    const next = new Set(selection);
    for (const id of pick) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelection(next);
  };

  if (tree.bytes === 0) return <p className="muted text-sm">{t('map.empty')}</p>;

  const center = hovered ?? focus;
  return (
    <div
      className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]"
      data-testid="storage-map"
    >
      <div className="min-w-0">
        <nav
          aria-label={t('map.breadcrumbs')}
          className="mb-2 flex flex-wrap items-center gap-1 text-sm"
        >
          {path.map((n, i) => (
            <span key={n.id} className="flex items-center gap-1">
              {i > 0 && (
                <span aria-hidden="true" className="muted">
                  ›
                </span>
              )}
              {i < path.length - 1 ? (
                <button className="linklike" onClick={() => setFocusId(n.id)}>
                  {n.label}
                </button>
              ) : (
                <span aria-current="location" className="font-semibold">
                  {n.label}
                </span>
              )}
            </span>
          ))}
        </nav>
        <div ref={box} className="relative mx-auto max-w-[440px]">
          <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            className="h-auto w-full"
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
            <defs>
              <pattern
                id="map-hatch"
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--surface)" strokeWidth="2.5" />
              </pattern>
            </defs>
            {segs.map((s) => {
              const st = statusOf(s.node);
              const selected =
                s.node.kind === 'item' && s.node.candidate && selection.has(s.node.candidate.id);
              const dim = highlight.length > 0 && !highlight.includes(s.node.id);
              const r1 = R0 + (s.depth - 1) * RING + 2;
              const r2 = R0 + s.depth * RING;
              const d = arc(r1, r2, s.a0 + GAP, s.a1 - GAP);
              return (
                <g
                  key={s.node.id}
                  style={{ cursor: s.node.children?.length ? 'zoom-in' : 'pointer' }}
                  onClick={() => drill(s.node)}
                  onMouseMove={(e) => {
                    const r = box.current?.getBoundingClientRect();
                    if (r) setHover({ id: s.node.id, x: e.clientX - r.left, y: e.clientY - r.top });
                  }}
                  data-node={s.node.id}
                >
                  <path
                    d={d}
                    fill={st === 'protected' ? 'var(--protected)' : s.node.color}
                    fillOpacity={
                      (dim ? 0.25 : 1) *
                      (st === 'report' || st === 'protected' ? 0.5 : 0.92 - (s.depth - 1) * 0.12)
                    }
                    stroke={selected ? 'var(--ink)' : 'var(--surface)'}
                    strokeWidth={selected ? 2.5 : 1}
                  />
                  {(st === 'report' || st === 'protected') && (
                    <path d={d} fill="url(#map-hatch)" pointerEvents="none" />
                  )}
                </g>
              );
            })}
            <circle
              cx={C}
              cy={C}
              r={R0 - 4}
              fill="var(--surface-2)"
              style={{ cursor: path.length > 1 ? 'zoom-out' : 'default' }}
              onClick={() => path.length > 1 && setFocusId(path.at(-2)!.id)}
            />
            {centerLines(center.label).map((line, i, all) => (
              <text
                key={i}
                x={C}
                y={C - 8 - (all.length - 1 - i) * 14}
                textAnchor="middle"
                fill="var(--ink-2)"
                fontSize="12"
              >
                {line}
              </text>
            ))}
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
            {path.length > 1 && !hovered && (
              <text x={C} y={C + 32} textAnchor="middle" fill="var(--ink-2)" fontSize="10">
                {t('map.back')}
              </text>
            )}
          </svg>
          {hovered && hover && !hover.list && (
            <div
              className="card pointer-events-none absolute z-10 max-w-[260px] p-3 text-xs shadow-lg"
              style={{ insetInlineStart: Math.min(hover.x + 12, 260), top: hover.y + 12 }}
              role="status"
            >
              <Tip node={hovered} parent={findPath(tree, hovered.id)?.at(-2) ?? null} dp={dp} />
            </div>
          )}
        </div>
        <Legend />
      </div>

      <div className="min-w-0">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('map.listTitle', { name: focus.label })}</h3>
          <span className="muted text-xs">{bytes(focus.bytes)}</span>
        </div>
        <ul className="flex flex-col" data-testid="map-list">
          {(focus.children ?? []).map((n) => {
            const pct = focus.bytes ? (n.bytes / focus.bytes) * 100 : 0;
            const st = statusOf(n);
            const active = hover?.id === n.id;
            const c = n.candidate;
            const g = !c ? groupState(n) : null;
            return (
              <li
                key={n.id}
                className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5"
                style={active ? { background: 'var(--surface-2)' } : undefined}
                onMouseEnter={() => setHover({ id: n.id, x: 0, y: 0, list: true })}
                onMouseLeave={() => setHover(null)}
              >
                <span className="flex items-center justify-center">
                  {c ? (
                    <input
                      type="checkbox"
                      checked={selection.has(c.id)}
                      disabled={!c.eligible}
                      onChange={(e) => toggle(c.id, e.target.checked)}
                      aria-label={t('common.selectItem', { name: c.displayName })}
                      title={c.eligible ? undefined : t('details.reportOnly')}
                    />
                  ) : (
                    <TriState
                      state={g!.state}
                      disabled={g!.pick.length === 0}
                      label={t('map.selectGroup', { name: n.label, count: g!.pick.length })}
                      onChange={(on) => setGroup(n, on)}
                    />
                  )}
                </span>
                <span className="min-w-0">
                  <button
                    className="flex w-full min-w-0 items-center gap-2 text-start"
                    onClick={() => drill(n)}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ background: st === 'protected' ? 'var(--protected)' : n.color }}
                    />
                    {(() => {
                      // Visible label plus screen-reader-only words around it, so the
                      // accessible name contains the visible text (WCAG 2.5.3).
                      const [pre = '', post = ''] = t(
                        n.children?.length ? 'map.openGroup' : 'common.detailsFor',
                        { name: '\u0001' },
                      ).split('\u0001');
                      return (
                        <>
                          {pre.trim() && <span className="sr-only">{pre.trim()} </span>}
                          <span className="truncate text-sm font-medium">{n.label}</span>
                          {post.trim() && <span className="sr-only"> {post.trim()}</span>}
                        </>
                      );
                    })()}
                    {st !== 'removable' && (
                      <span className="chip muted shrink-0">
                        {st === 'protected'
                          ? t('map.protected')
                          : st === 'report'
                            ? t('map.reportOnly')
                            : t('map.mixed')}
                      </span>
                    )}
                    {n.children?.length ? (
                      <span aria-hidden="true" className="muted ms-auto">
                        ›
                      </span>
                    ) : null}
                  </button>
                  <span
                    className="mt-1 block h-1 rounded-full"
                    style={{ background: 'var(--surface-2)' }}
                    aria-hidden="true"
                  >
                    <span
                      className="block h-1 rounded-full"
                      style={{ width: `${Math.max(pct, 0.5)}%`, background: n.color }}
                    />
                  </span>
                  {c?.path && (
                    <span className="muted block truncate text-xs" dir="ltr" title={dp(c.path)}>
                      {dp(c.path)}
                    </span>
                  )}
                </span>
                <span className="tabular text-end text-sm">
                  {bytes(n.bytes)}
                  <span className="muted block text-xs">{pct.toFixed(pct < 10 ? 1 : 0)}%</span>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="muted mt-2 text-xs">{t('map.groupNote')}</p>
      </div>
    </div>
  );
}

/** The centre label on one line, or two balanced lines when long (never cut mid-phrase). */
function centerLines(label: string): string[] {
  if (label.length <= 16) return [label];
  const words = label.split(' ');
  if (words.length < 2) return [truncate(label, 18)];
  let best = 1;
  let diff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (d < diff) [best, diff] = [i, d];
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')].map((l) => truncate(l, 20));
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function Tip({
  node,
  parent,
  dp,
}: {
  node: MapNode;
  parent: MapNode | null;
  dp: (p: string | null) => string;
}) {
  const { t } = useI18n();
  const st = statusOf(node);
  const c = node.candidate;
  const reclaim = node.leaves
    .filter((x) => x.eligible)
    .reduce((a, x) => a + (x.sizes.reclaimableBytes ?? 0), 0);
  return (
    <>
      <div className="mb-1 text-sm font-semibold">{node.label}</div>
      {c?.path && (
        <div className="muted mb-1 break-all" dir="ltr">
          {dp(c.path)}
        </div>
      )}
      <div>
        {bytes(node.bytes)}
        {parent && parent.bytes > 0 && (
          <span className="muted"> · {((node.bytes / parent.bytes) * 100).toFixed(1)}%</span>
        )}
      </div>
      <div className="muted">{t('treemap.estReclaimable', { size: bytes(reclaim) })}</div>
      <div className="muted">
        {c ? `${riskIcon(c.risk)} ` : ''}
        {st === 'protected'
          ? t('map.protected')
          : st === 'report'
            ? t('map.reportOnly')
            : st === 'mixed'
              ? t('map.mixed')
              : t('map.removable')}
      </div>
      <div className="muted mt-1">
        {node.children?.length ? t('treemap.clickZoom') : t('treemap.clickDetails')}
      </div>
    </>
  );
}

function Legend() {
  const { t } = useI18n();
  const item = (sw: ReactNode, label: string) => (
    <li className="flex items-center gap-1.5">
      {sw}
      {label}
    </li>
  );
  return (
    <ul
      className="muted mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs"
      aria-label={t('treemap.legend')}
    >
      {item(
        <span
          className="inline-block h-2.5 w-2.5 rounded-sm"
          style={{ background: 'var(--cat-1)' }}
        />,
        t('map.removable'),
      )}
      {item(
        <svg width="12" height="10" aria-hidden="true">
          <rect width="12" height="10" rx="2" fill="var(--axis)" />
          <rect width="12" height="10" rx="2" fill="url(#map-hatch)" />
        </svg>,
        t('map.reportOnly'),
      )}
      {item(
        <span
          className="inline-block h-2.5 w-2.5 rounded-sm"
          style={{ background: 'var(--protected)' }}
        />,
        t('map.protected'),
      )}
      {item(
        <span
          className="inline-block h-2.5 w-2.5 rounded-sm border-2"
          style={{ borderColor: 'var(--ink)' }}
        />,
        t('map.selectedLegend'),
      )}
    </ul>
  );
}

/** Checkbox with a real indeterminate state (checked, unchecked, mixed). */
export function TriState({
  state,
  onChange,
  label,
  disabled,
}: {
  state: 'on' | 'off' | 'mixed';
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      ref={(el) => {
        if (el) el.indeterminate = state === 'mixed';
      }}
      checked={state === 'on'}
      aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
      disabled={disabled}
      onChange={() => onChange(state !== 'on')}
      aria-label={label}
      title={label}
    />
  );
}
