import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  formatBytes,
  isWithin,
  Limiter,
  normalizeAbsolute,
  parseHumanSize,
  redactHome,
  ScannerRegistry,
  stableId,
  dedupe,
} from '@dsa/core';
import type { RawCandidate } from '@dsa/core';

describe('paths', () => {
  it('normalises absolute paths and rejects traversal, NUL and relative input', () => {
    expect(normalizeAbsolute('/a/b/')).toBe('/a/b');
    expect(normalizeAbsolute('/a//b')).toBe('/a/b');
    expect(() => normalizeAbsolute('a/b')).toThrow();
    expect(() => normalizeAbsolute('/a/../etc')).toThrow(/traversal/);
    expect(() => normalizeAbsolute('/a/\0b')).toThrow(/NUL/);
    expect(() => normalizeAbsolute('')).toThrow();
  });
  it('isWithin is segment-aware', () => {
    expect(isWithin('/a/b', '/a')).toBe(true);
    expect(isWithin('/a', '/a')).toBe(true);
    expect(isWithin('/ab', '/a')).toBe(false);
    expect(isWithin('/', '/a')).toBe(false);
  });
  it('redacts the home directory', () => {
    expect(redactHome('/Users/me/Projects/x', '/Users/me')).toBe('~/Projects/x');
    expect(redactHome('/Users/meow/x', '/Users/me')).toBe('/Users/meow/x');
  });
});

describe('ids and hashing', () => {
  it('stable ids are deterministic 16-hex strings', () => {
    expect(stableId('a', '/x')).toBe(stableId('a', '/x'));
    expect(stableId('a', '/x')).not.toBe(stableId('b', '/x'));
    expect(stableId('a', '/x')).toMatch(/^[a-f0-9]{16}$/);
  });
  it('canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: undefined, c: 3 }] })).toBe('{"a":[2,{"c":3}],"b":1}');
  });
});

describe('sizes', () => {
  it('parses tool size strings', () => {
    expect(parseHumanSize('1.5GB')).toBe(1_500_000_000);
    expect(parseHumanSize('512kB')).toBe(512_000);
    expect(parseHumanSize('2GiB')).toBe(2 * 1024 ** 3);
    expect(parseHumanSize('0B')).toBe(0);
    expect(parseHumanSize('lots')).toBeNull();
  });
  it('formats bytes with decimal units and explicit unknown', () => {
    expect(formatBytes(1_234_567)).toBe('1.2 MB');
    expect(formatBytes(null)).toBe('unknown');
    expect(formatBytes(999)).toBe('999 B');
  });
});

describe('Limiter', () => {
  it('never exceeds the configured concurrency', async () => {
    const l = new Limiter(3);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 20 }, () =>
        l.run(async () => {
          peak = Math.max(peak, ++active);
          await new Promise((r) => setTimeout(r, 2));
          active--;
        }),
      ),
    );
    expect(peak).toBe(3);
  });
  it('rejects invalid limits', () => expect(() => new Limiter(0)).toThrow());
});

describe('registry', () => {
  it('rejects duplicate or malformed scanners', () => {
    const r = new ScannerRegistry();
    const def = {
      id: 'x',
      name: 'x',
      category: 'other' as const,
      description: '',
      platforms: ['darwin' as const],
      detection: '',
      permissions: '',
      riskPolicy: '',
      cleanupStrategy: '',
      regeneration: '',
      cancellation: '',
      errorHandling: '',
      scan: async () => [],
    };
    r.register(def);
    expect(() => r.register(def)).toThrow(/Duplicate/);
    expect(() => r.register({ ...def, id: 'Bad Id' })).toThrow(/Invalid/);
    expect(() => r.register({ ...def, id: 'y', scan: undefined })).toThrow(/detection/);
  });
});

describe('dedupe', () => {
  const raw = (p: string): RawCandidate => ({
    scannerId: 's',
    category: 'other',
    kind: 'directory',
    path: p,
    resourceId: null,
    displayName: p,
    proposedRisk: 'low',
    method: 'trash',
    reason: '',
    evidence: [],
    regeneration: '',
  });
  it('drops duplicates and nested candidates', () => {
    const out = dedupe([raw('/a/b/c'), raw('/a/b'), raw('/a/b'), raw('/a/bc')]);
    expect(out.map((r) => r.path).sort()).toEqual(['/a/b', '/a/bc']);
  });
});
