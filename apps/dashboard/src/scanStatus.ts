import type { ScanResult } from '@dsa/contracts';
import { scanCoverage } from './scanCoverage.ts';

export type ScanState = 'none' | 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';
/**
 * developer: quick developer scan · media: media locations only · mixed: developer + media
 * without a storage inventory (0.4.0 "full" scans) · full: deep user storage scan ·
 * disk: full disk analysis.
 */
export type ScanKind = 'developer' | 'media' | 'mixed' | 'full' | 'disk';

/** Which kind of scan this was: developer storage, media only, or both. */
export function scanKind(scan: ScanResult): ScanKind {
  if (scan.mode === 'media') return 'media';
  if (scan.inventory) return scan.mode === 'disk' ? 'disk' : 'full';
  return scanCoverage(scan).mediaScanned ? 'mixed' : 'developer';
}

/** The state of a finished scan. A completed scan with unreadable folders is partial. */
export function scanState(scan: ScanResult): Exclude<ScanState, 'none' | 'running'> {
  if (scan.status === 'failed') return 'failed';
  if (scan.status === 'cancelled') return 'cancelled';
  return scan.partial ? 'partial' : 'completed';
}

export interface StatusInput {
  scan: ScanResult | null;
  live: { kind: ScanKind | 'unknown' } | null;
  error: string | null;
}
export interface StatusLine {
  state: ScanState;
  kind: ScanKind | null;
  /** Message key of the main words. */
  key: string;
  /** Duration and age of the scan are shown (a finished scan that is not failed). */
  timing: boolean;
  /** Age only (failed scan). */
  age: boolean;
  warnings: number;
  /** "View report" is offered: there is a finished scan or a failure to explain. */
  report: boolean;
}

/**
 * What the Overview's one-line scan status says. It names the kind of scan (never "the whole
 * disk"), and a partial, cancelled or failed scan always says so.
 */
export function statusLine({ scan, live, error }: StatusInput): StatusLine {
  if (live) {
    const kind = live.kind === 'unknown' ? null : live.kind;
    return {
      state: 'running',
      kind,
      key: kind ? `status.running.${kind}` : 'status.runningAny',
      timing: false,
      age: false,
      warnings: 0,
      report: false,
    };
  }
  if (!scan) {
    return error
      ? {
          state: 'failed',
          kind: null,
          key: 'status.couldNotRun',
          timing: false,
          age: false,
          warnings: 0,
          report: true,
        }
      : {
          state: 'none',
          kind: null,
          key: 'status.none',
          timing: false,
          age: false,
          warnings: 0,
          report: false,
        };
  }
  const state = scanState(scan);
  const kind = scanKind(scan);
  return {
    state,
    kind,
    key: `status.${state}.${kind}`,
    timing: state !== 'failed',
    age: state === 'failed',
    warnings: problemCount(scan),
    report: true,
  };
}

/**
 * Warnings that made the scan partial: folders that could not be read and scanners that
 * failed. Notes such as "counted once" do not count, and a complete scan shows none.
 */
export function problemCount(scan: ScanResult): number {
  if (!scan.partial) return 0;
  const n =
    scan.warnings.filter((w) => w.code === 'permission-denied').length +
    (scan.inventory?.unscannedCount['permission-denied'] ?? 0) +
    scan.scanners.filter((s) => s.status === 'error').length;
  return n || scan.warningCount;
}
