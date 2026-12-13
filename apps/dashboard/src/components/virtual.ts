import { useEffect, useState, type RefObject } from 'react';

/**
 * Windowing for long lists and grids: only the rows in (or near) the scroll container's
 * viewport are rendered, so thousands of files cost a few dozen DOM nodes.
 */
export function useWindow(
  ref: RefObject<HTMLElement | null>,
  rows: number,
  rowHeight: number,
  overscan = 4,
): { start: number; end: number; width: number } {
  const [state, setState] = useState({ top: 0, height: 600, width: 800 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      setState({ top: el.scrollTop, height: el.clientHeight, width: el.clientWidth });
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', read);
      ro.disconnect();
    };
  }, [ref]);
  const start = Math.max(0, Math.floor(state.top / rowHeight) - overscan);
  const end = Math.min(rows, Math.ceil((state.top + state.height) / rowHeight) + overscan);
  return { start, end, width: state.width };
}
