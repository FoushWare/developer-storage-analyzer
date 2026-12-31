import type {
  Approval,
  StorageAccessStatus,
  AutoScanStatus,
  CleanupPlan,
  ExecutionReport,
  ApplicationInventory,
  AppRemovalPlan,
  AppRemovalReport,
  DuplicateReport,
  History,
  ScanComparison,
  RootCheckResult,
  PlanRequest,
  ScannerInfo,
  ScanRequest,
  ScanResult,
  Settings,
  SettingsPatch,
  DiskUsage,
  BrowseResult,
  MeasureResult,
  ScanEvent,
} from '@dsa/contracts';

export interface SessionInfo {
  csrfToken: string;
  version: string;
  platform: string;
  supportLevel: 'supported' | 'experimental' | 'unsupported';
  /** False on Windows (read-only stage); older servers omit it. */
  cleanupSupported?: boolean;
  isolatedHome?: boolean;
  homeDir: string;
  trashSupported: boolean;
  revealSupported: boolean;
  /** Recording preset (`dsa dashboard --presentation`): dark theme + privacy masking. */
  presentation?: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let csrf = '';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(csrf ? { 'X-DSA-CSRF': csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'error',
      data?.error?.message ?? res.statusText,
    );
  return data as T;
}

export const api = {
  async session(): Promise<SessionInfo> {
    const s = await request<SessionInfo>('GET', '/api/session');
    csrf = s.csrfToken;
    return s;
  },
  csrf: () => csrf,
  checkout: (root: string, scanId: string, key?: string, confirm?: string) =>
    request<{
      key?: string;
      branches?: number;
      stash?: boolean;
      count?: number;
      remote?: string | null;
      moved: boolean;
    }>('POST', '/api/checkout', { root, scanId, key, confirm }),
  settings: () => request<Settings>('GET', '/api/settings'),
  saveSettings: (patch: SettingsPatch, opts: { confirmRoots?: boolean } = {}) =>
    request<Settings>('PUT', `/api/settings${opts.confirmRoots ? '?confirmRoots=1' : ''}`, patch),
  checkRoots: (roots: string[]) =>
    request<RootCheckResult>('POST', '/api/settings/check-roots', { roots }),
  scanners: () => request<ScannerInfo[]>('GET', '/api/scanners'),
  trashSnapshot: () =>
    request<{
      disk: DiskUsage | null;
      trash: {
        status: 'measured' | 'unavailable' | 'other-volume' | 'partial';
        size: number | null;
        reclaimable: number | null;
      };
    }>('GET', '/api/trash-snapshot'),
  disk: () => request<DiskUsage | null>('GET', '/api/disk'),
  /** Read-only Extended Storage Access check (macOS). */
  access: () => request<StorageAccessStatus>('GET', '/api/access'),
  autoScan: () => request<AutoScanStatus>('POST', '/api/scans/auto', {}),
  launchRoots: () => request<{ roots: string[] }>('GET', '/api/scans/launch-roots'),
  defaultRoots: () => request<{ roots: string[] }>('GET', '/api/scans/default-roots'),
  startScan: (req: ScanRequest) => request<{ scanId: string }>('POST', '/api/scans', req),
  cancelScan: () => request<{ cancelled: boolean }>('POST', '/api/scans/cancel', {}),
  /** The scan still in progress (null once it has finished, even while it is saving). */
  activeScan: () =>
    request<{
      active: { scanId: string; startedAt: string; events?: ScanEvent[] } | null;
    }>('GET', '/api/scans/active'),
  latestScan: async () => {
    try {
      return await request<ScanResult>('GET', '/api/scans/latest');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  createPlan: (req: PlanRequest) => request<CleanupPlan>('POST', '/api/plans', req),
  afterCleanup: (action: 'trash' | 'restart') =>
    request<{ opened: boolean }>('POST', '/api/after-cleanup', { action }),
  execute: (approval: Approval) => request<ExecutionReport>('POST', '/api/executions', approval),
  cancelExecution: () => request<{ cancelled: boolean }>('POST', '/api/executions/cancel', {}),
  applications: (refresh = false) =>
    request<ApplicationInventory>('GET', `/api/applications${refresh ? '?refresh=1' : ''}`),
  planAppRemoval: (appIds: string[]) =>
    request<AppRemovalPlan>('POST', '/api/applications/plan', { appIds }),
  removeApps: (planId: string, confirmation: string) =>
    request<AppRemovalReport>('POST', '/api/applications/remove', { planId, confirmation }),
  findDuplicates: (roots: string[] | undefined, minBytes: number) =>
    request<DuplicateReport>('POST', '/api/duplicates', { roots, minBytes }),
  latestDuplicates: async () => {
    try {
      return await request<DuplicateReport>('GET', '/api/duplicates/latest');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  cancelDuplicates: () => request<{ cancelled: boolean }>('POST', '/api/duplicates/cancel', {}),
  history: () => request<History>('GET', '/api/history'),
  clearHistory: () => request<{ cleared: boolean }>('DELETE', '/api/history'),
  compareScans: (before: string, after: string) =>
    request<ScanComparison>(
      'GET',
      `/api/history/compare?before=${encodeURIComponent(before)}&after=${encodeURIComponent(after)}`,
    ),
  exportHistory: (redact = false) =>
    request<unknown>('GET', `/api/history/export${redact ? '?redact=1' : ''}`),
  browse: (path: string | null, showHidden: boolean) =>
    request<BrowseResult>(
      'GET',
      `/api/fs/list?${new URLSearchParams({
        ...(path ? { path } : {}),
        ...(showHidden ? { hidden: '1' } : {}),
      })}`,
    ),
  measure: (path: string) => request<MeasureResult>('POST', '/api/fs/measure', { path }),
  reveal: (path: string) => request<{ revealed: boolean }>('POST', '/api/reveal', { path }),
  mediaLocations: () =>
    request<{ saved: string[]; suggestions: string[]; effective: string[] }>(
      'GET',
      '/api/media/locations',
    ),
  checkMediaLocations: (roots: string[]) =>
    request<RootCheckResult>('POST', '/api/media/check-locations', { roots }),
  openMedia: (id: string) => request<{ opened: boolean }>('POST', '/api/media/open', { id }),
  /** Same-origin URL for <img>/<video>/<audio>: a candidate id of the latest scan, never a path. */
  mediaUrl: (id: string) => `/api/media/content?${new URLSearchParams({ id, csrf })}`,
  appIconUrl: (id: string) => `/api/applications/icon?${new URLSearchParams({ id, csrf })}`,
};
