/** Parse selection expressions like "1,3-5 8" into zero-based indexes. */
export function parseSelection(input: string, count: number): number[] | null {
  const out = new Set<number>();
  for (const part of input.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b > count) return null;
    for (let i = a; i <= b; i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}
