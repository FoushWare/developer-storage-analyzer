import { describe, expect, it } from 'vitest';
import type { Candidate } from '@dsa/contracts';
import { outermostOnly, selectionEstimate } from '@dsa/contracts/selection';
import { NEVER_RECOMMENDED_CATEGORIES, recommendCandidates, recommendationFor } from '@dsa/safety';

let n = 0;
function cand(over: Partial<Candidate> = {}): Candidate {
  n++;
  return {
    id: n.toString(16).padStart(16, '0'),
    scannerId: 'node-projects',
    category: 'node',
    kind: 'directory',
    path: `/home/u/Projects/app${n}/node_modules`,
    resourceId: null,
    displayName: `app${n}/node_modules`,
    project: null,
    sizes: {
      logicalBytes: 1000,
      allocatedBytes: 1000,
      reclaimableBytes: 1000,
      sharedBytes: 0,
      fileCount: 3,
      unreadableEntries: 0,
      accuracy: 'exact',
    },
    risk: 'low',
    eligible: true,
    reason: 'test',
    safetyNotes: [],
    evidence: [],
    modifiedAt: null,
    cleanup: { method: 'trash', native: null },
    regeneration: 'Reinstall with pnpm install',
    selectedByDefault: true,
    personalData: false,
    confidence: null,
    artifactKind: 'dependencies',
    media: null,
    recommendation: { recommended: false, reason: '' },
    ...over,
  };
}

describe('recommended cleanup policy', () => {
  it('recommends a verified low-risk, reproducible, exactly measured item', () => {
    const r = recommendationFor(cand());
    expect(r.recommended).toBe(true);
    expect(r.reason).toMatch(/Low risk and reproducible: Reinstall with pnpm install/);
  });

  it.each([
    ['medium risk', { risk: 'medium' as const }],
    ['high risk', { risk: 'high' as const }],
    ['protected', { risk: 'protected' as const, eligible: false }],
    ['ineligible (report only)', { eligible: false }],
    ['personal data', { personalData: true }],
    ['report-only method', { cleanup: { method: 'none' as const, native: null } }],
    ['permanent-only method', { cleanup: { method: 'delete' as const, native: null } }],
    [
      'a native tool command',
      {
        cleanup: {
          method: 'native' as const,
          native: {
            adapterId: 'brew-cleanup',
            params: [],
            preview: 'brew cleanup -s',
            description: 'x',
          },
        },
      },
    ],
    ['no regeneration', { regeneration: '  ' }],
    [
      'a cache under Application Support',
      { category: 'ide' as const, path: '/Users/u/Library/Application Support/Code/CachedData' },
    ],
    ['a folder under ~/.config', { path: '/home/u/.config/someapp/cache' }],
    ['medium confidence', { confidence: { score: 60, label: 'medium' as const } }],
  ])('never recommends %s', (_label, over) => {
    expect(recommendationFor(cand(over)).recommended).toBe(false);
  });

  it.each(NEVER_RECOMMENDED_CATEGORIES.map((c) => [c]))('never recommends category %s', (cat) => {
    expect(recommendationFor(cand({ category: cat })).recommended).toBe(false);
  });

  it('covers personal files, backups, app data, AI models, runtimes, Docker and other', () => {
    expect([...NEVER_RECOMMENDED_CATEGORIES].sort()).toEqual(
      [
        'ai',
        'app-leftovers',
        'backups',
        'browser-caches',
        'docker',
        'large-files',
        'other',
        'runtimes',
      ].sort(),
    );
  });

  it.each([
    ['unknown size', { accuracy: 'unknown' as const, reclaimableBytes: null }],
    ['partial size', { accuracy: 'partial' as const }],
    ['unreadable entries', { unreadableEntries: 2 }],
    ['hard-linked (shared store) files', { sharedBytes: 64 }],
    ['nothing to reclaim', { reclaimableBytes: 0 }],
  ])('treats %s conservatively', (_label, sizes) => {
    const c = cand();
    expect(recommendationFor({ ...c, sizes: { ...c.sizes, ...sizes } }).recommended).toBe(false);
  });

  it('does not recommend an item inside another recommended item', () => {
    const outer = cand({ path: '/home/u/Projects/a/node_modules', displayName: 'outer' });
    const inner = cand({ path: '/home/u/Projects/a/node_modules/.vite', displayName: 'inner' });
    const v = recommendCandidates([inner, outer]);
    expect(v.get(outer.id)!.recommended).toBe(true);
    expect(v.get(inner.id)).toEqual({ recommended: false, reason: 'Covered by "outer"' });
  });

  it('keeps a nested item recommended when its parent is not recommended', () => {
    const outer = cand({ path: '/home/u/Projects/a/build', risk: 'medium' });
    const inner = cand({ path: '/home/u/Projects/a/build/cache' });
    const v = recommendCandidates([outer, inner]);
    expect(v.get(outer.id)!.recommended).toBe(false);
    expect(v.get(inner.id)!.recommended).toBe(true);
  });
});

describe('selection estimate', () => {
  it('counts nested selections once and unknown sizes separately', () => {
    const a = cand({ path: '/x/a' });
    const b = cand({ path: '/x/a/b' });
    const c = cand({ path: '/x/c' });
    const u = cand({
      path: '/x/u',
      sizes: { ...cand().sizes, reclaimableBytes: null, allocatedBytes: null },
    });
    expect(outermostOnly([a, b, c]).map((i) => i.id)).toEqual([a.id, c.id]);
    expect(selectionEstimate([a, b, c, u])).toEqual({
      bytes: 2000,
      counted: 3,
      covered: 1,
      unknown: 1,
    });
  });

  it('does not treat a sibling with a shared prefix as nested', () => {
    expect(outermostOnly([cand({ path: '/x/app' }), cand({ path: '/x/app-2' })])).toHaveLength(2);
  });
});
