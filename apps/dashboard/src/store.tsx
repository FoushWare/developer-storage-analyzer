import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  CleanupPlan,
  DiskUsage,
  ExecutionReport,
  History,
  ScanEvent,
  ScannerInfo,
  ScanPhase,
  ScanResult,
  ScanWarning,
  Settings,
} from '@dsa/contracts';
import { api, ApiError, type SessionInfo } from './api';

export interface LiveScan {
  scanId: string;
  startedAt: number;
  phase: ScanPhase | null;
  currentScanner: string | null;
  currentPath: string | null;
  directoriesVisited: number;
  candidatesFound: number;
  elapsedMs: number;
  warnings: ScanWarning[];
  scannersDone: string[];
  recent: Array<{ name: string; size: number | null }>;
  status: 'running' | 'finishing';
}

interface Store {
  session: SessionInfo | null;
  authError: string | null;
  settings: Settings | null;
  scanners: ScannerInfo[];
  disk: DiskUsage | null;
  scan: ScanResult | null;
  history: History | null;
  live: LiveScan | null;
  selection: Set<string>;
  plan: CleanupPlan | null;
  report: ExecutionReport | null;
  error: string | null;
  theme: 'light' | 'dark';
  setTheme(t: 'system' | 'light' | 'dark'): void;
  setError(e: string | null): void;
  refresh(): Promise<void>;
  startScan(roots: string[], categories: string[]): Promise<void>;
  cancelScan(): Promise<void>;
  toggle(id: string, on?: boolean): void;
  setSelection(ids: Iterable<string>): void;
  setPlan(p: CleanupPlan | null): void;
  setReport(r: ExecutionReport | null): void;
  /** Record a finished execution: drop cleaned items and refresh totals and history. */
  applyExecution(r: ExecutionReport): Promise<void>;
  saveSettings(s: Partial<Settings>): Promise<void>;
  setPrivacyMode(on: boolean): Promise<void>;
  refreshHistory(): Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [scanners, setScanners] = useState<ScannerInfo[]>([]);
  const [disk, setDisk] = useState<DiskUsage | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [live, setLive] = useState<LiveScan | null>(null);
  const [selection, setSel] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [report, setReport] = useState<ExecutionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [themePref, setThemePref] = useState<'system' | 'light' | 'dark'>(
    () => (localStorage.getItem('dsa-theme') as 'system' | 'light' | 'dark') ?? 'system',
  );
  const [sys, setSys] = useState(systemTheme());
  const theme = themePref === 'system' ? sys : themePref;
  const liveRef = useRef<LiveScan | null>(null);
  liveRef.current = live;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const fn = () => setSys(systemTheme());
    mq?.addEventListener('change', fn);
    return () => mq?.removeEventListener('change', fn);
  }, []);

  const applyScan = useCallback((r: ScanResult | null) => {
    setScan(r);
    setSel(new Set(r?.candidates.filter((c) => c.selectedByDefault).map((c) => c.id) ?? []));
    setPlan(null);
  }, []);

  const refreshHistory = useCallback(async () => setHistory(await api.history()), []);

  const refresh = useCallback(async () => {
    const [st, sc, d, last, h] = await Promise.all([
      api.settings(),
      api.scanners(),
      api.disk(),
      api.latestScan(),
      api.history(),
    ]);
    setSettings(st);
    setScanners(sc);
    setDisk(d);
    setHistory(h);
    applyScan(last);
    if (!localStorage.getItem('dsa-theme')) setThemePref(st.theme);
  }, [applyScan]);

  // bootstrap
  useEffect(() => {
    api
      .session()
      .then(async (s) => {
        setSession(s);
        await refresh();
      })
      .catch((e) =>
        setAuthError(
          e instanceof ApiError && e.status === 401 ? 'unauthorized' : String(e.message ?? e),
        ),
      );
  }, [refresh]);

  // live events
  useEffect(() => {
    if (!session) return;
    const es = new EventSource(`/api/events?csrf=${encodeURIComponent(api.csrf())}`);
    es.addEventListener('hello', (m) => {
      const { activeScan } = JSON.parse((m as MessageEvent).data);
      if (activeScan)
        setLive((l) => l ?? newLive(activeScan.scanId, Date.parse(activeScan.startedAt)));
    });
    es.addEventListener('scan', (m) => {
      const e = JSON.parse((m as MessageEvent).data) as ScanEvent;
      setLive((l) => reduceLive(l, e));
      if (e.type === 'scan-finished') {
        api.latestScan().then(applyScan);
        api.history().then(setHistory);
        api.disk().then(setDisk);
        setTimeout(() => setLive(null), 50);
      }
    });
    es.onerror = () => {
      /* EventSource reconnects automatically */
    };
    return () => es.close();
  }, [session, applyScan]);

  const value = useMemo<Store>(
    () => ({
      session,
      authError,
      settings,
      scanners,
      disk,
      scan,
      history,
      live,
      selection,
      plan,
      report,
      error,
      theme,
      setTheme(t) {
        localStorage.setItem('dsa-theme', t);
        setThemePref(t);
      },
      setError,
      refresh,
      async startScan(roots, categories) {
        setError(null);
        try {
          const { scanId } = await api.startScan({
            roots: roots.length ? roots : undefined,
            categories: categories.length ? (categories as never) : undefined,
          });
          setLive((l) => l ?? newLive(scanId, Date.now()));
          setReport(null);
        } catch (e) {
          setError((e as Error).message);
        }
      },
      async cancelScan() {
        await api.cancelScan();
      },
      toggle(id, on) {
        setSel((s) => {
          const n = new Set(s);
          if (on ?? !n.has(id)) n.add(id);
          else n.delete(id);
          return n;
        });
        setPlan(null);
      },
      setSelection(ids) {
        setSel(new Set(ids));
        setPlan(null);
      },
      setPlan,
      setReport,
      async applyExecution(r) {
        setReport(r);
        if (r.dryRun) {
          setHistory(await api.history());
          return;
        }
        // The executed plan cannot run again; cleaned items leave the selection.
        // Failed, skipped and cancelled items stay selected so they can be reviewed.
        const cleaned = new Set(
          r.results.filter((x) => x.status === 'succeeded').map((x) => x.candidateId),
        );
        setPlan(null);
        const [latest, h, d] = await Promise.all([api.latestScan(), api.history(), api.disk()]);
        setScan(latest);
        setHistory(h);
        setDisk(d);
        const present = new Set(latest?.candidates.map((c) => c.id) ?? []);
        setSel((s) => new Set([...s].filter((id) => !cleaned.has(id) && present.has(id))));
      },
      async setPrivacyMode(on) {
        setSettings(await api.saveSettings({ privacyMode: on }));
      },
      async saveSettings(s) {
        setSettings(await api.saveSettings(s));
        setScanners(await api.scanners());
      },
      refreshHistory,
    }),
    [
      session,
      authError,
      settings,
      scanners,
      disk,
      scan,
      history,
      live,
      selection,
      plan,
      report,
      error,
      theme,
      refresh,
      refreshHistory,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function newLive(scanId: string, startedAt: number): LiveScan {
  return {
    scanId,
    startedAt,
    phase: null,
    currentScanner: null,
    currentPath: null,
    directoriesVisited: 0,
    candidatesFound: 0,
    elapsedMs: 0,
    warnings: [],
    scannersDone: [],
    recent: [],
    status: 'running',
  };
}

function reduceLive(l: LiveScan | null, e: ScanEvent): LiveScan | null {
  const cur = l ?? newLive(e.scanId, Date.now());
  switch (e.type) {
    case 'scan-started':
      return newLive(e.scanId, Date.parse(e.startedAt));
    case 'phase':
      return { ...cur, phase: e.phase };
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
        candidatesFound: e.candidatesFound,
        currentPath: e.currentPath,
        currentScanner: e.currentScanner ?? cur.currentScanner,
      };
    case 'warning':
      return cur.warnings.length >= 200 ? cur : { ...cur, warnings: [...cur.warnings, e.warning] };
    case 'candidate':
      return {
        ...cur,
        recent: [
          { name: e.candidate.displayName, size: e.candidate.sizes.allocatedBytes },
          ...cur.recent,
        ].slice(0, 8),
      };
    case 'scan-finished':
      return { ...cur, status: 'finishing' };
    default:
      return cur;
  }
}
