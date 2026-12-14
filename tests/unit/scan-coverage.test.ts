import { describe, expect, it } from 'vitest';
import type { ScanResult } from '@dsa/contracts';
import { mainTech, scanCoverage, techLabel } from '../../apps/dashboard/src/scanCoverage.ts';

/** What a scan covered (#110, #111): found, scanned but empty, or not scanned. */
function scan(over: Partial<ScanResult>): ScanResult {
  return {
    scanners: [],
    candidates: [],
    projects: [],
    mode: 'developer',
    ...over,
  } as unknown as ScanResult;
}
const sc = (id: string, category: string, status = 'ok') => ({
  id,
  name: id,
  category,
  status,
  message: null,
  candidateCount: 0,
  durationMs: 1,
});
const cand = (category: string, bytes: number, personalData = false) => ({
  category,
  personalData,
  sizes: { allocatedBytes: bytes },
});

describe('scan coverage', () => {
  it('tells found, empty and not scanned apart, with the reason', () => {
    const cov = scanCoverage(
      scan({
        scanners: [
          sc('node-projects', 'node'),
          sc('js-build-artifacts', 'build-artifacts'),
          sc('xcode', 'xcode', 'unsupported'),
          sc('android', 'android', 'unsupported'),
          sc('mobile-tooling', 'mobile', 'unsupported'),
          sc('ide-caches', 'ide', 'disabled'),
          sc('test-tools', 'test-tools', 'disabled'),
          sc('browser-caches', 'browser-caches', 'disabled'),
          sc('design-tools', 'design', 'disabled'),
        ] as never,
        candidates: [cand('node', 300), cand('node', 200)] as never,
      }),
    );
    const by = Object.fromEntries(cov.families.map((f) => [f.id, f]));
    expect(by.js).toMatchObject({ state: 'found', count: 2, bytes: 500 });
    expect(by.build).toMatchObject({ state: 'empty', count: 0 });
    expect(by.mobile).toMatchObject({ state: 'not-scanned', reason: 'unavailable' });
    expect(by.tools).toMatchObject({ state: 'not-scanned', reason: 'off' });
    expect(by.caches).toMatchObject({ state: 'not-scanned', reason: 'not-in-scan' });
    expect(by.other).toBeUndefined(); // the catch-all group only shows when it holds something
    expect(cov.mediaScanned).toBe(false);
  });

  it('counts media separately, and knows when media was scanned', () => {
    const dev = scanCoverage(
      scan({ scanners: [sc('large-files', 'large-files', 'disabled')] as never }),
    );
    expect(dev.mediaScanned).toBe(false);
    const full = scanCoverage(
      scan({
        mode: 'full',
        scanners: [sc('large-files', 'large-files')] as never,
        candidates: [cand('large-files', 9, true), cand('node', 1)] as never,
      }),
    );
    expect(full.mediaScanned).toBe(true);
    expect(full.mediaCount).toBe(1);
    expect(full.mediaBytes).toBe(9);
    expect(full.families.find((f) => f.id === 'js')!.count).toBe(1);
    // A media scan that found nothing is scanned and empty, not "not scanned".
    expect(scanCoverage(scan({ mode: 'media' })).mediaScanned).toBe(true);
  });

  it('groups projects by their main technology', () => {
    const cov = scanCoverage(
      scan({
        projects: [
          { technologies: ['javascript', 'next.js', 'typescript'] },
          { technologies: ['javascript'] },
          { technologies: ['dart'] },
          { technologies: ['javascript', 'vite'] },
        ] as never,
      }),
    );
    expect(cov.projects).toBe(4);
    expect(cov.projectTech[0]).toBeDefined();
    expect(cov.projectTech.map((p) => p.tech).sort()).toEqual([
      'dart',
      'javascript',
      'next.js',
      'vite',
    ]);
    expect(mainTech(['javascript', 'next.js'])).toBe('next.js');
    expect(techLabel('dart')).toBe('Flutter/Dart');
  });
});
