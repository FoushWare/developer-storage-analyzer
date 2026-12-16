import type { Category, ScanEvent, ScanPhase, ScanWarning } from '@dsa/contracts';

/** Scanners that list personal files (photos, videos, documents, backups). Opt-in only. */
export const PERSONAL_SCANNER_IDS: readonly string[] = ['large-files', 'device-backups'];

/** What a running scan covers, from the scanners it started with. */
export type LiveKind = 'developer' | 'media' | 'full' | 'disk' | 'unknown';

export interface LiveScan {
  scanId: string;
  startedAt: number;
  kind: LiveKind;
  phase: ScanPhase | null;
  /** Phases this scan has reached, in order (the step list shows them as done). */
  phasesSeen: ScanPhase[];
  currentScanner: string | null;
  currentPath: string | null;
  directoriesVisited: number;
  filesVisited: number;
  candidatesFound: number;
  elapsedMs: number;
  warnings: ScanWarning[];
  scannersDone: string[];
  recent: Array<{ name: string; size: number | null }>;
  /** Running totals of items found so far (allocated bytes; unknown sizes not added). */
  bytesFound: number;
  byCategory: Partial<Record<Category, { count: number; bytes: number }>>;
  /** Storage found so far by the inventory (deep and full disk scans), else null. */
  inventory: Extract<ScanEvent, { type: 'progress' }>['inventory'] | null;
  /** When the inventory step started (this page's clock), for the files-per-second figure. */
  inventoryStartedAt: number | null;
  status: 'running' | 'finishing';
}

/** The steps a scan goes through, in order, for the progress step list. */
export const SCAN_STEPS: readonly ScanPhase[] = [
  'preparing',
  'known-locations',
  'projects',
  'native-tools',
  'sizing',
  'classifying',
  'inventory',
];

export function kindOf(scanners: readonly string[]): LiveKind {
  if (!scanners.length) return 'unknown';
  const personal = scanners.filter((s) => PERSONAL_SCANNER_IDS.includes(s)).length;
  if (personal === 0) return 'developer';
  return personal === scanners.length ? 'media' : 'full';
}

/** An empty progress state for one scan. Nothing from any earlier scan is carried over. */
export function newLive(scanId: string, startedAt: number, kind: LiveKind = 'unknown'): LiveScan {
  return {
    scanId,
    startedAt,
    kind,
    phase: null,
    phasesSeen: [],
    currentScanner: null,
    currentPath: null,
    directoriesVisited: 0,
    filesVisited: 0,
    candidatesFound: 0,
    elapsedMs: 0,
    warnings: [],
    scannersDone: [],
    recent: [],
    bytesFound: 0,
    byCategory: {},
    inventory: null,
    inventoryStartedAt: null,
    status: 'running',
  };
}

/**
 * Apply one scan event to the progress state.
 *
 * Each scan has its own state: an event for another scan id never changes the panel of
 * the current one, a new scan always starts from an empty state, and an event of a scan
 * that has already finished (`finished`) never brings its panel back (#112).
 */
export function reduceLive(
  l: LiveScan | null,
  e: ScanEvent,
  finished: ReadonlySet<string> = new Set(),
): LiveScan | null {
  if (e.type === 'scan-started') {
    if (finished.has(e.scanId)) return l;
    return newLive(e.scanId, Date.parse(e.startedAt), kindOf(e.scanners));
  }
  if (l && l.scanId !== e.scanId) return l;
  if (!l) {
    // A late event of a finished scan, or one for a scan this page never saw start.
    if (finished.has(e.scanId) || e.type === 'scan-finished') return null;
  }
  const cur = l ?? newLive(e.scanId, Date.now());
  switch (e.type) {
    case 'phase':
      return {
        ...cur,
        phase: e.phase,
        inventoryStartedAt:
          e.phase === 'inventory' && cur.inventoryStartedAt === null
            ? Date.now()
            : cur.inventoryStartedAt,
        phasesSeen: cur.phasesSeen.includes(e.phase)
          ? cur.phasesSeen
          : [...cur.phasesSeen, e.phase],
      };
    case 'scanner-started':
      return { ...cur, currentScanner: e.name };
    case 'scanner-finished':
      return {
        ...cur,
        scannersDone: [...cur.scannersDone, `${e.status.name}: ${e.status.status}`],
      };
    case 'progress':
      return {
        ...cur,
        elapsedMs: e.elapsedMs,
        directoriesVisited: e.directoriesVisited,
        filesVisited: e.filesVisited ?? cur.filesVisited,
        candidatesFound: e.candidatesFound,
        currentPath: e.currentPath,
        currentScanner: e.currentScanner ?? cur.currentScanner,
        inventory: e.inventory ?? cur.inventory,
      };
    case 'warning':
      return cur.warnings.length >= 200 ? cur : { ...cur, warnings: [...cur.warnings, e.warning] };
    case 'candidate': {
      const b = e.candidate.sizes.allocatedBytes;
      const prev = cur.byCategory[e.candidate.category] ?? { count: 0, bytes: 0 };
      return {
        ...cur,
        bytesFound: cur.bytesFound + (b ?? 0),
        byCategory: {
          ...cur.byCategory,
          [e.candidate.category]: { count: prev.count + 1, bytes: prev.bytes + (b ?? 0) },
        },
        recent: [
          { name: e.candidate.displayName, size: e.candidate.sizes.allocatedBytes },
          ...cur.recent,
        ].slice(0, 8),
      };
    }
    case 'scan-finished':
      return { ...cur, status: 'finishing' };
    default:
      return cur;
  }
}

/** Rebuild the progress of a running scan from the events the server kept (a page that joins late). */
export function replayLive(
  scanId: string,
  startedAt: string,
  events: readonly ScanEvent[] = [],
): LiveScan {
  let l: LiveScan | null = newLive(scanId, Date.parse(startedAt));
  for (const e of events) l = reduceLive(l, e) ?? l;
  return l ?? newLive(scanId, Date.parse(startedAt));
}

/** Step states for the progress step list. */
export function stepStates(
  l: LiveScan,
): Array<{ phase: ScanPhase; state: 'done' | 'current' | 'todo' }> {
  const cur = l.phase && l.phase !== 'done' ? SCAN_STEPS.indexOf(l.phase) : -1;
  const all = l.phase === 'done' || l.status === 'finishing';
  return SCAN_STEPS.map((phase, i) => ({
    phase,
    state: all || (cur >= 0 && i < cur) ? 'done' : i === cur ? 'current' : 'todo',
  }));
}
