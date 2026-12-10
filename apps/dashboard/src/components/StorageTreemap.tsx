import { useMemo, useState } from 'react';
import { ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import type { Candidate } from '@dsa/contracts';
import { bytes, CATEGORY_LABELS, FAMILIES, familyOf, type FamilyId } from '../format';
import { useDisplayPath } from '../privacy';
import { riskIcon } from './ui';

interface Node {
  name: string;
  size?: number;
  familyId: FamilyId;
  color: string;
  candidateId?: string;
  eligible?: boolean;
  children?: Node[];
  [k: string]: unknown;
}

const RISK_LABEL = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
  protected: 'Protected',
};

/**
 * Treemap of storage by family and item. Colour = storage family (fixed slots,
 * never rank); hatching = report-only (not cleanable). Click a family to zoom in,
 * click an item for its details. The table view lists the same data.
 */
export function StorageTreemap({
  items,
  onDetails,
}: {
  items: Candidate[];
  onDetails: (c: Candidate) => void;
}) {
  const dp = useDisplayPath();
  const [focus, setFocus] = useState<FamilyId | null>(null);
  const byId = useMemo(() => new Map(items.map((c) => [c.id, c])), [items]);

  const families = useMemo(() => {
    return FAMILIES.map((f) => {
      const own = items.filter(
        (c) => familyOf(c.category).id === f.id && (c.sizes.allocatedBytes ?? 0) > 0,
      );
      return {
        ...f,
        items: own,
        bytes: own.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0),
        reclaimable: own
          .filter((c) => c.eligible)
          .reduce((a, c) => a + (c.sizes.reclaimableBytes ?? 0), 0),
      };
    }).filter((f) => f.items.length > 0);
  }, [items]);

  const leaf = (c: Candidate, f: (typeof families)[number]): Node => ({
    name: c.displayName,
    size: c.sizes.allocatedBytes ?? 0,
    familyId: f.id,
    color: f.color,
    candidateId: c.id,
    eligible: c.eligible,
  });
  const focused = families.find((f) => f.id === focus) ?? null;
  const data: Node[] = focused
    ? focused.items.map((c) => leaf(c, focused))
    : families.map((f) => ({
        name: f.label,
        familyId: f.id,
        color: f.color,
        children: f.items.map((c) => leaf(c, f)),
      }));
  const total = families.reduce((a, f) => a + f.bytes, 0);

  if (families.length === 0)
    return (
      <section className="card p-4" aria-label="Treemap">
        <p className="muted text-sm">Nothing with a known size matches these filters.</p>
      </section>
    );

  return (
    <section className="card p-4" aria-label="Treemap">
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <defs>
          <pattern
            id="dsa-hatch"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="var(--surface)" fillOpacity="0" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--surface)" strokeWidth="2.5" />
          </pattern>
        </defs>
      </svg>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Storage map</h2>
          <nav aria-label="Treemap level" className="muted mt-0.5 text-sm">
            {focused ? (
              <>
                <button className="linklike" onClick={() => setFocus(null)}>
                  All storage
                </button>{' '}
                / <span style={{ color: 'var(--ink)' }}>{focused.label}</span> ·{' '}
                {bytes(focused.bytes)}
              </>
            ) : (
              <>Area = size on disk · {bytes(total)} · click a group to zoom in</>
            )}
          </nav>
        </div>
      </div>
      <ul className="mb-3 flex flex-wrap gap-2" aria-label="Legend: storage families">
        {families.map((f) => (
          <li key={f.id}>
            <button
              className="chip"
              aria-pressed={focus === f.id}
              onClick={() => setFocus(focus === f.id ? null : f.id)}
              style={
                focus === f.id ? { background: 'var(--surface-2)', borderColor: 'var(--axis)' } : {}
              }
              title={`${f.label}: ${f.categories.map((c) => CATEGORY_LABELS[c]).join(', ')}`}
            >
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ background: f.color }}
              />
              {f.label}
              <span className="muted tabular">{bytes(f.bytes)}</span>
            </button>
          </li>
        ))}
        <li className="chip muted" aria-label="Hatched tiles are report-only">
          <svg width="12" height="10" aria-hidden="true">
            <rect width="12" height="10" rx="2" fill="var(--axis)" />
            <rect width="12" height="10" rx="2" fill="url(#dsa-hatch)" />
          </svg>
          Hatched = report only
        </li>
      </ul>
      <div
        style={{ height: 460 }}
        role="img"
        aria-label={`Treemap of ${focused ? focused.label : 'developer storage'}: ${families
          .map((f) => `${f.label} ${bytes(f.bytes)}`)
          .join(', ')}. The table view lists the same items.`}
      >
        <ResponsiveContainer>
          <Treemap
            key={focus ?? 'all'}
            data={data}
            dataKey="size"
            isAnimationActive={false}
            content={
              <Cell
                nested={!focused}
                onFamily={(id) => setFocus(id)}
                onItem={(id) => {
                  const c = byId.get(id);
                  if (c) onDetails(c);
                }}
              />
            }
          >
            <Tooltip
              wrapperStyle={{ outline: 'none' }}
              content={({ active, payload }) => {
                const node = payload?.[0]?.payload as Node | undefined;
                if (!active || !node) return null;
                const c = node.candidateId ? byId.get(node.candidateId) : undefined;
                const fam = families.find((f) => f.id === node.familyId);
                return (
                  <div
                    className="card max-w-xs p-3 text-xs shadow-lg"
                    style={{ color: 'var(--ink)' }}
                  >
                    {c ? (
                      <>
                        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
                          <span
                            aria-hidden="true"
                            className="inline-block h-2.5 w-2.5 rounded-sm"
                            style={{ background: node.color }}
                          />
                          {c.displayName}
                        </div>
                        <div className="muted mb-1 break-all">{dp(c.path ?? c.resourceId)}</div>
                        <div>
                          {bytes(c.sizes.allocatedBytes)} on disk ·{' '}
                          {c.eligible
                            ? `${bytes(c.sizes.reclaimableBytes)} est. reclaimable`
                            : 'report only'}
                        </div>
                        <div className="muted">
                          {CATEGORY_LABELS[c.category]} · {riskIcon(c.risk)} {RISK_LABEL[c.risk]}
                        </div>
                        <div className="muted mt-1">Click for details</div>
                      </>
                    ) : fam ? (
                      <>
                        <div className="mb-1 text-sm font-semibold">{fam.label}</div>
                        <div>
                          {fam.items.length} items · {bytes(fam.bytes)} on disk
                        </div>
                        <div className="muted">{bytes(fam.reclaimable)} est. reclaimable</div>
                        <div className="muted mt-1">Click to zoom in</div>
                      </>
                    ) : null}
                  </div>
                );
              }}
            />
          </Treemap>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function Cell(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  name?: string;
  size?: number;
  color?: string;
  familyId?: FamilyId;
  candidateId?: string;
  eligible?: boolean;
  nested: boolean;
  onFamily: (id: FamilyId) => void;
  onItem: (id: string) => void;
}) {
  const { x = 0, y = 0, width = 0, height = 0, depth, name = '', size, color, nested } = props;
  const groupDepth = nested ? 1 : -1;
  const itemDepth = nested ? 2 : 1;
  if (depth === groupDepth) {
    return (
      <g
        style={{ cursor: 'zoom-in' }}
        onClick={() => props.familyId && props.onFamily(props.familyId)}
      >
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          fill="none"
          stroke="var(--surface)"
          strokeWidth={4}
        >
          <title>{name}</title>
        </rect>
      </g>
    );
  }
  if (depth !== itemDepth) return null;
  const report = props.eligible === false;
  const fits = width > 64 && height > 40;
  const maxChars = Math.max(3, Math.floor((width - 16) / 6.4));
  const shown = name.length > maxChars ? `${name.slice(0, maxChars - 1)}…` : name;
  const top = y + 6;
  return (
    <g
      style={{ cursor: 'pointer' }}
      onClick={() => props.candidateId && props.onItem(props.candidateId)}
    >
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={color}
        fillOpacity={report ? 0.45 : 0.9}
        stroke="var(--surface)"
        strokeWidth={2}
      />
      {report && <rect x={x} y={y} width={width} height={height} rx={4} fill="url(#dsa-hatch)" />}
      {fits && (
        <g pointerEvents="none">
          <rect
            x={x + 5}
            y={top}
            width={Math.min(width - 10, Math.max(shown.length, 9) * 6.4 + 10)}
            height={32}
            rx={4}
            fill="var(--surface)"
            fillOpacity={0.9}
          />
          <text x={x + 10} y={top + 13} fill="var(--ink)" fontSize={11} fontWeight={600}>
            {shown}
          </text>
          <text x={x + 10} y={top + 26} fill="var(--ink-2)" fontSize={11}>
            {bytes(size ?? 0)}
            {report ? ' · report only' : ''}
          </text>
        </g>
      )}
    </g>
  );
}
