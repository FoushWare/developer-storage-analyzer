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
      issues: null,
      report: false,
    });
    expect(statusLine({ ...base, live: { kind: 'unknown' } }).key).toBe('status.runningAny');
  });

  it('a complete scan shows no warnings, even with informational notes', () => {
    const s = scan({ warningCount: 4, warnings: [{ code: 'other', message: 'n' }] as never });
    expect(statusLine({ ...base, scan: s }).issues).toBeNull();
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

  it('partial and cancelled scans say why, without adding different things up', () => {
    const denied = { code: 'permission-denied', message: 'x', path: '/a' };
    const p = statusLine({
      ...base,
      scan: scan({
        partial: true,
        warningCount: 4,
        warnings: [
          denied,
          denied, // the same folder twice: one location
          { code: 'permission-denied', message: 'x', path: '/b' },
          { code: 'tool-error', message: 'docker failed', path: null },
          { code: 'other', message: 'counted once', path: null },
        ] as never,
        scanners: [{ id: 'x', status: 'error' }] as never,
        inventory: {
          unscanned: [{ path: '/b', reason: 'permission-denied' }],
          unscannedCount: { 'permission-denied': 35, 'needs-extended-access': 16 },
        } as never,
      }),
    });
    // 35 from the inventory (incl. /b) + /a once; skipped-by-design and notes are not problems.
    expect(p).toMatchObject({ state: 'partial', key: 'status.partial.full' });
    expect(p.issues).toMatchObject({
      unreadable: 36,
      skippedTotal: 16,
      scannerErrors: 1,
      otherWarnings: 1,
      notes: 1,
    });
    expect(words(p.key)).toMatch(/Partial/);
    const c = statusLine({
      ...base,
      scan: scan({ status: 'cancelled', partial: true, warningCount: 1 }),
    });
    expect(c.state).toBe('cancelled');
    expect(c.issues).not.toBeNull();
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
    // "Full Disk Scan" (formerly "Full disk analysis") is the name of a scan mode (its coverage is shown separately and
    // never claimed complete); no other status wording may mention the disk.
    for (const [k, v] of Object.entries(en))
      if (k.startsWith('status.'))
        expect(v.replace(/full disk (analysis|scan)/i, 'mode')).not.toMatch(
          /\b(entire|whole|all files|disk|computer|complete coverage)\b/i,
        );
  });

  it('names the scan kind: quick, deep, full disk analysis or targeted mixed', () => {
    const mk = scan;
    const inv = { roots: [], complete: true } as unknown as ScanResult['inventory'];
    expect(
      statusLine({ scan: mk({ mode: 'full', inventory: inv }), live: null, error: null }).key,
    ).toBe('status.completed.full');
    expect(
      statusLine({ scan: mk({ mode: 'disk', inventory: inv }), live: null, error: null }).key,
    ).toBe('status.completed.disk');
    expect(statusLine({ scan: mk({ mode: 'developer' }), live: null, error: null }).key).toBe(
      'status.completed.developer',
    );
  });
});

describe('CLI and dashboard use the same issue accounting', () => {
  it('the CLI summary names unreadable, skipped and warnings apart, with the same numbers', async () => {
    const { renderScanSummary, createStyle } = await import('../../packages/cli/src/format.ts');
    const { scanOutcome } = await import('../../apps/dashboard/src/storageModel.ts');
    const s = scan({
      partial: true,
      roots: [],
      projects: [],
      totals: { candidateCount: 0, allocatedBytes: 0, reclaimableBytes: 0, byCategory: {} },
      stats: { directoriesVisited: 1, filesVisited: 1 },
      disk: null,
      warningCount: 2,
      warnings: [
        { code: 'permission-denied', message: 'x', path: '/a' },
        { code: 'tool-error', message: 'docker failed', path: null },
      ] as never,
      inventory: {
        roots: [],
        totals: {
          files: 0,
          allocatedBytes: 0,
          logicalBytes: 0,
          cloudOnly: { files: 0, logicalBytes: 0 },
          hardLinkDuplicates: { files: 0, allocatedBytes: 0 },
        },
        categories: {},
        complete: false,
        unscanned: [],
        unscannedCount: { 'permission-denied': 35, 'needs-extended-access': 16 },
      } as never,
    } as never);
    const out = renderScanSummary(s, { style: createStyle(false), redact: false, home: '/h' });
    expect(out).toContain('scan partial');
    expect(out).toContain(
      'Not complete: 36 locations could not be read (permission denied) · 16 skipped on purpose · 1 warning',
    );
    expect(out).not.toMatch(/\d+ warning\(s\)/);
    const o = scanOutcome(s);
    expect(o.unreadable).toBe(36);
    expect(o.skippedTotal).toBe(16);
    expect(statusLine({ ...base, scan: s }).issues?.otherWarnings).toBe(1);
  });
});
