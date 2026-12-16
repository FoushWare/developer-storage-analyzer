/**
 * Squarified treemap layout (Bruls, Huizing & van Wijk). Every tile's area is proportional
 * to its value: a folder twice as large gets twice the area. Pure and allocation-light so
 * it can lay out a few hundred tiles on every resize.
 */
export interface TreemapInput {
  id: string;
  value: number;
}
export interface TreemapRect {
  id: string;
  value: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(row: number[], side: number, scale: number): number {
  let sum = 0;
  let max = 0;
  let min = Infinity;
  for (const v of row) {
    const a = v * scale;
    sum += a;
    if (a > max) max = a;
    if (a < min) min = a;
  }
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

export function squarify(
  items: readonly TreemapInput[],
  width: number,
  height: number,
): TreemapRect[] {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((a, i) => a + i.value, 0);
  const out: TreemapRect[] = [];
  if (!list.length || width <= 0 || height <= 0 || total <= 0) return out;
  const scale = (width * height) / total;
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let i = 0;
  while (i < list.length) {
    const side = Math.min(w, h);
    const row: number[] = [list[i]!.value];
    let j = i + 1;
    while (j < list.length) {
      const next = [...row, list[j]!.value];
      if (worst(next, side, scale) > worst(row, side, scale)) break;
      row.push(list[j]!.value);
      j++;
    }
    const rowArea = row.reduce((a, v) => a + v, 0) * scale;
    if (w >= h) {
      // Lay the row out as a column on the left.
      const cw = rowArea / h;
      let cy = y;
      for (let k = i; k < j; k++) {
        const ch = (list[k]!.value * scale) / cw;
        out.push({ id: list[k]!.id, value: list[k]!.value, x, y: cy, w: cw, h: ch });
        cy += ch;
      }
      x += cw;
      w -= cw;
    } else {
      const rh = rowArea / w;
      let cx = x;
      for (let k = i; k < j; k++) {
        const cw = (list[k]!.value * scale) / rh;
        out.push({ id: list[k]!.id, value: list[k]!.value, x: cx, y, w: cw, h: rh });
        cx += cw;
      }
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}

/**
 * Keep the largest items and group the rest into one "smaller" item when there are many
 * small ones: each grouped item is below `minShare` of the total. Returns the kept items and
 * the grouped ones (empty when nothing was grouped).
 */
export function groupSmall<T extends { value: number }>(
  items: readonly T[],
  minShare = 0.02,
  minGroup = 3,
): { kept: T[]; small: T[] } {
  const total = items.reduce((a, i) => a + i.value, 0);
  if (total <= 0) return { kept: [...items], small: [] };
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const small = sorted.filter((i) => i.value / total < minShare);
  if (small.length < minGroup) return { kept: sorted, small: [] };
  return { kept: sorted.filter((i) => i.value / total >= minShare), small };
}
