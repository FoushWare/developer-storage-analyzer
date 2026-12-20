import { useEffect, useMemo, useRef, useState } from 'react';
import { squarify } from '../treemapLayout';
import { bytes } from '../format';
import { useI18n } from '../i18n';
import { Icon, type IconName } from './Icon';

export interface SizeMapItem {
  id: string;
  label: string;
  value: number;
  color: string;
  icon?: IconName;
  /** Remainder tiles ("smaller items") are drawn quieter and are not buttons. */
  quiet?: boolean;
  sub?: string;
}

/**
 * Proportional storage map: a squarified treemap whose tile areas are exactly proportional
 * to measured sizes. Tiles are real buttons (keyboard and screen reader friendly, largest
 * first in reading order); a click opens the tile's contents. Mirrored in right-to-left.
 */
export function SizeMap({
  items,
  onOpen,
  height = 360,
  label,
  testId = 'size-map',
}: {
  items: SizeMapItem[];
  onOpen: (id: string) => void;
  height?: number;
  label: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { dir } = useI18n();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const total = items.reduce((a, i) => a + Math.max(0, i.value), 0);
  const rects = useMemo(
    () =>
      width > 0
        ? squarify(
            items.map((i) => ({ id: i.id, value: i.value })),
            width,
            height,
          )
        : [],
    [items, width, height],
  );
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  return (
    <div
      ref={ref}
      className="size-map"
      style={{ height }}
      role="group"
      aria-label={label}
      data-testid={testId}
    >
      {rects.map((r) => {
        const it = byId.get(r.id)!;
        const share = total > 0 ? it.value / total : 0;
        const big = r.w > 84 && r.h > 44;
        const mid = r.w > 46 && r.h > 24;
        const left = dir === 'rtl' ? width - r.x - r.w : r.x;
        const style = {
          left,
          top: r.y,
          width: Math.max(0, r.w),
          height: Math.max(0, r.h),
          '--tile': it.color,
        } as React.CSSProperties;
        const pct = share >= 0.001 ? `${(share * 100).toFixed(share >= 0.1 ? 0 : 1)}%` : '<0.1%';
        const name = `${it.label}, ${bytes(it.value)}, ${pct}`;
        const body = (
          <>
            {mid && (
              <span className="size-tile-label">
                {big && it.icon && <Icon name={it.icon} size={14} className="shrink-0" />}
                <span className="truncate">{it.label}</span>
              </span>
            )}
            {big && (
              <span className="size-tile-value tabular">
                {bytes(it.value)}
                <span className="opacity-90"> · {pct}</span>
              </span>
            )}
            {/* The name comes from the content, so what is read matches what is shown. */}
            {!mid && <span className="sr-only">{name}</span>}
            {mid && !big && <span className="sr-only">{`, ${bytes(it.value)}, ${pct}`}</span>}
            {it.sub && <span className="sr-only">{`. ${it.sub}`}</span>}
          </>
        );
        return it.quiet ? (
          <div
            key={r.id}
            className="size-tile size-tile-quiet"
            style={style}
            title={name}
            data-testid="sb-tile-rest"
          >
            {body}
          </div>
        ) : (
          <button
            key={r.id}
            type="button"
            className="size-tile"
            style={style}
            title={name}
            onClick={() => onOpen(r.id)}
            data-testid="sb-tile"
            data-id={r.id}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}
