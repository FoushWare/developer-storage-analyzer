import { describe, expect, it } from 'vitest';
import { PERSONAL_CATEGORIES } from '@dsa/contracts';
import { isCleanupOpportunity, savingsSummary } from '@dsa/contracts/selection';

type C = {
  id: string;
  path: string | null;
  eligible: boolean;
  personalData: boolean;
  category: string;
  sizes: { reclaimableBytes: number | null; allocatedBytes: number | null };
};
const c = (id: string, path: string, bytes: number | null, o: Partial<C> = {}): C => ({
  id,
  path,
  eligible: true,
  personalData: false,
  category: 'dependencies',
  sizes: { reclaimableBytes: bytes, allocatedBytes: bytes ?? 100 },
  ...o,
});

describe('potential savings and recommended cleanup (v0.5.1)', () => {
  const items = [
    c('a', '/h/p/node_modules', 1000),
    c('a2', '/h/p/node_modules/.cache', 200), // nested: counted once, inside a
    c('b', '/h/cache', 500),
    c('x', '/h/archives', 4000, { eligible: false }),
    c('m', '/h/Movies/big.mov', 9000, { personalData: true, category: 'large-files' }),
    c('u', '/h/unknown', null),
  ];
  it('counts eligible, non-personal items once and reports unknown sizes', () => {
    const s = savingsSummary(items, () => false);
    expect(s.opportunities.map((i) => i.id)).toEqual(['a', 'a2', 'b', 'u']);
    expect(s.potential).toEqual({ bytes: 1500, counted: 3, unknown: 1 });
  });
  it('the recommended part is always contained in potential savings', () => {
    for (const rec of [['a'], ['a2'], ['a', 'a2', 'b'], ['b', 'x', 'm'], []]) {
      const s = savingsSummary(items, (i) => rec.includes(i.id));
      expect(s.recommended.bytes).toBeLessThanOrEqual(s.potential.bytes);
      // Not eligible or personal items never count, even if flagged.
      expect(s.recommended.items.some((i) => i.id === 'x' || i.id === 'm')).toBe(false);
    }
  });
  it('uses the same personal categories as the contracts', () => {
    for (const cat of PERSONAL_CATEGORIES)
      expect(isCleanupOpportunity(c('p', '/p', 1, { category: cat }))).toBe(false);
  });
});
