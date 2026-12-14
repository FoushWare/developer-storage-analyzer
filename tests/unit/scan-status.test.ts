import { describe, expect, it } from 'vitest';
import type { ScanResult } from '@dsa/contracts';
import { statusLine } from '../../apps/dashboard/src/scanStatus.ts';
import { en } from '../../apps/dashboard/src/i18n/en.ts';

/** The Overview's one-line scan status: every state, and never "the whole disk". */
function scan(over: Partial<ScanResult> = {}): ScanResult {
  return {
    scanId: 's1',
    scanners: [],
    warnings: [],
    candidates: [],
    projects: [],
    mode: 'developer',
    status: 'completed',
    partial: false,
    warningCount: 0,
    durationMs: 2400,
    finishedAt: new Date().toISOString(),
    ...over,
  } as unknown as ScanResult;
}
const base = { scan: null, live: null, error: null };
const words = (key: string) => (en as Record<string, string>)[key];

describe('scan status line', () => {
  it('not scanned yet', () => {
    expect(statusLine(base)).toMatchObject({ state: 'none', key: 'status.none', report: false });
  });

  it('running, with or without a known kind', () => {
    expect(statusLine({ ...base, scan: scan(), live: { kind: 'media' } })).toMatchObject({
      state: 'running',
      kind: 'media',
      key: 'status.running.media',
      warnings: 0,
      report: false,
    });
    expect(statusLine({ ...base, live: { kind: 'unknown' } }).key).toBe('status.runningAny');
  });

  it('a complete scan shows no warnings, even with informational notes', () => {
    const s = scan({ warningCount: 4, warnings: [{ code: 'other', message: 'n' }] as never });
    expect(statusLine({ ...base, scan: s }).warnings).toBe(0);
  });

  it('completed: kind, timing and a report link', () => {
    expect(statusLine({ ...base, scan: scan() })).toMatchObject({
      state: 'completed',
      kind: 'developer',
      key: 'status.completed.developer',
      timing: true,
      report: true,
    });
    expect(statusLine({ ...base, scan: scan({ mode: 'media' }) }).kind).toBe('media');
  });

  it('partial and cancelled scans say so and keep their warnings', () => {
    const denied = { code: 'permission-denied', message: 'x', path: '/a' };
    const p = statusLine({
      ...base,
      scan: scan({
        partial: true,
        warningCount: 5,
        warnings: [denied, denied, { code: 'other', message: 'counted once' }] as never,
        scanners: [{ id: 'x', status: 'error' }] as never,
      }),
    });
    // Two unreadable folders and one failed scanner; the "counted once" note is not a problem.
    expect(p).toMatchObject({ state: 'partial', warnings: 3, key: 'status.partial.developer' });
    expect(words(p.key)).toMatch(/Partial/);
    const c = statusLine({
      ...base,
      scan: scan({ status: 'cancelled', partial: true, warningCount: 1 }),
    });
    expect(c).toMatchObject({ state: 'cancelled', warnings: 1 });
    expect(words(c.key)).toMatch(/cancelled \(partial results\)/);
  });

  it('failed scans and scans that could not start', () => {
    expect(statusLine({ ...base, scan: scan({ status: 'failed' }) })).toMatchObject({
      state: 'failed',
      key: 'status.failed.developer',
      timing: false,
      age: true,
      report: true,
    });
    expect(statusLine({ ...base, error: 'boom' })).toMatchObject({
      state: 'failed',
      key: 'status.couldNotRun',
      report: true,
    });
  });

  it('no status wording claims the whole disk or computer', () => {
    for (const [k, v] of Object.entries(en))
      if (k.startsWith('status.'))
        expect(v).not.toMatch(/\b(entire|whole|all files|disk|computer)\b/i);
  });
});
