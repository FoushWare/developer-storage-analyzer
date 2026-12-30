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
  AutoScanStatus,
  Candidate,
  CleanupPlan,
  DiskUsage,
  ExecutionReport,
  History,
  ScanEvent,
  ScannerInfo,
  ScanResult,
  ScanMode,
  Settings,
} from '@dsa/contracts';
import { t, useI18n } from './i18n';
import { arabicItemName } from './i18n/itemNames';
import { api, ApiError, type SessionInfo } from './api';
import { connectLiveEvents } from './events';
import { newLive, reduceLive, replayLive, type LiveKind, type LiveScan } from './liveScan';

export type { LiveScan } from './liveScan';

/** Where a selected item came from: the recommendation, or the user's own choice. */
export type SelectionOrigin = 'recommended' | 'user';

/** How often the live panel re-checks that its scan is still running. */
const LIVE_RECHECK_MS = 2000;

const EXCLUDED_KEY = 'dsa-excluded-recommendations';
const SELECTION_KEY = 'dsa-selection';

function loadExcluded(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(EXCLUDED_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveExcluded(s: Set<string>) {
  // Only deliberate exclusions are remembered across scans, never a permission to delete.
  localStorage.setItem(EXCLUDED_KEY, JSON.stringify([...s].slice(-2000)));
}

function loadSessionSelection(scanId: string): Set<string> | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(SELECTION_KEY) ?? 'null');
    if (v && v.scanId === scanId && Array.isArray(v.ids)) return new Set(v.ids);
  } catch {
    /* ignore */
  }
  return null;
}

/** Items the recommendation policy picked for this scan (no exclusions applied). */
export function recommendedIds(scan: ScanResult | null): Set<string> {
  return new Set(
    scan?.candidates
      .filter((c: Candidate) => c.recommendation?.recommended && c.eligible)
      .map((c) => c.id) ?? [],
  );
}

interface Store {
  session: SessionInfo | null;
  authError: string | null;
  settings: Settings | null;
  scanners: ScannerInfo[];
  disk: DiskUsage | null;
  updateDisk: (disk: DiskUsage | null) => void;
  scan: ScanResult | null;
  history: History | null;
  live: LiveScan | null;
  /** Result of the scan this dashboard started on launch (null until asked). */
  launch: AutoScanStatus | null;
  selection: Set<string>;
  /** Recommended items for the current scan, and those the user deliberately excluded. */
  recommended: Set<string>;
  excluded: Set<string>;
  originOf(id: string): SelectionOrigin | null;
  selectRecommended(): void;
  selectNone(): void;
  plan: CleanupPlan | null;
  report: ExecutionReport | null;
  error: string | null;
  theme: 'light' | 'dark';
  /** The user's choice, including "system" (follow macOS). */
  themePref: 'system' | 'light' | 'dark';
  setTheme(t: 'system' | 'light' | 'dark'): void;
  setError(e: string | null): void;
  refresh(): Promise<Settings>;
  startScan(
    roots: string[],
    categories: string[],
    opts?: { mode?: ScanMode; mediaRoots?: string[] },
  ): Promise<void>;
  /** The cleanup review dialog (opened from the selection bar or the Cleanup page). */
  reviewOpen: boolean;
  openReview(): void;
  closeReview(): void;
  /** Selected items a newer scan no longer found or no longer allows (dropped from the selection). */
  staleDropped: number;
  dismissStale(): void;
  /** Start a new scan: a full storage scan of the launch scope (default), developer only or media only. */
  rescan(mode?: ScanMode): Promise<void>;
  cancelScan(): Promise<void>;
  /** Scan ids whose Cancel arrived after the scanning had finished (not applied). */
  lateCancel: string | null;
  toggle(id: string, on?: boolean): void;
  setSelection(ids: Iterable<string>): void;
  setPlan(p: CleanupPlan | null): void;
  setReport(r: ExecutionReport | null): void;
  /** Record a finished execution: drop cleaned items and refresh totals and history. */
  applyExecution(r: ExecutionReport): Promise<void>;
  saveSettings(s: Partial<Settings>, opts?: { confirmRoots?: boolean }): Promise<void>;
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
  const [launch, setLaunch] = useState<AutoScanStatus | null>(null);
  const [lateCancel, setLateCancel] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(loadExcluded);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [staleDropped, setStaleDropped] = useState(0);
  const settingsRef = useRef<Settings | null>(null);
  settingsRef.current = settings;
  const [themeOverride, setThemeOverride] = useState(false);
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [report, setReport] = useState<ExecutionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [themePref, setThemePref] = useState<'system' | 'light' | 'dark'>(
    () => (localStorage.getItem('dsa-theme') as 'system' | 'light' | 'dark') ?? 'system',
  );
  const [sys, setSys] = useState(systemTheme());
  // Recording preset: dark unless the user picks a theme in this tab; saved prefs untouched.
  const theme =
    session?.presentation && !themeOverride ? 'dark' : themePref === 'system' ? sys : themePref;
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

  /**
   * Show a scan. The same scan again (refresh, reconnect) keeps the selection exactly as
   * it was. A new scan starts from the recommendation minus the items the user excluded
   * before; nothing the user deselected is ever selected again by an update.
   */
  const scanRef = useRef<ScanResult | null>(null);
  // Scans whose "finished" event already arrived. A fast scan can finish before the request
  // that started it returns; its progress panel must not reappear afterwards.
  const finishedRef = useRef(new Set<string>());
  // A scan this page started: show a fresh progress panel for it (never the panel of an
  // earlier scan), unless its "finished" event already arrived (#112).
  const showLive = useCallback((scanId: string, kind?: LiveKind) => {
    if (!finishedRef.current.has(scanId))
      setLive((l) =>
        l && l.scanId === scanId
          ? kind && l.kind === 'unknown'
            ? { ...l, kind }
            : l
          : newLive(scanId, Date.now(), kind),
      );
  }, []);
  const applyScan = useCallback((r: ScanResult | null, recommend?: boolean) => {
    const prev = scanRef.current;
    scanRef.current = r;
    setScan(r);
    const present = new Set(r?.candidates.map((c) => c.id) ?? []);
    if (r && prev && prev.scanId === r.scanId) {
      setSel((sel) => {
        const kept = [...sel].filter((id) => present.has(id));
        if (kept.length < sel.size) setStaleDropped(sel.size - kept.length);
        return kept.length === sel.size ? sel : new Set(kept);
      });
      return;
    }
    const stored = r ? loadSessionSelection(r.scanId) : null;
    if (stored) {
      setSel(new Set([...stored].filter((id) => present.has(id))));
    } else {
      const on = recommend ?? settingsRef.current?.recommendSelection ?? true;
      const ex = loadExcluded();
      const base = on ? [...recommendedIds(r)].filter((id) => !ex.has(id)) : [];
      // Items the user added by hand stay selected when a newer scan (a rescan, or a scan
      // from another tab) arrives, as long as the new scan still finds them eligible.
      const prevRec = recommendedIds(prev);
      const eligible = new Set(r?.candidates.filter((c) => c.eligible).map((c) => c.id) ?? []);
      setSel((sel) => {
        const mine = [...sel].filter((id) => !prevRec.has(id));
        const kept = mine.filter((id) => eligible.has(id));
        // Revalidated against the new scan: hand-picked items it no longer finds (or no
        // longer allows) leave the selection, and the selection bar says how many.
        if (kept.length < mine.length) setStaleDropped(mine.length - kept.length);
        return new Set([...base, ...kept]);
      });
    }
    setPlan(null); // a new scan invalidates any plan made from the previous one
  }, []);

  useEffect(() => {
    if (scan)
      sessionStorage.setItem(
        SELECTION_KEY,
        JSON.stringify({ scanId: scan.scanId, ids: [...selection] }),
      );
  }, [scan, selection]);

  const recommended = useMemo(() => recommendedIds(scan), [scan]);

  /** Recommended items the user removes are remembered as exclusions; re-added ones are not. */
  const excludeRecommended = useCallback(
    (before: string[], after: Iterable<string>) => {
      const now = new Set(after);
      const removed = before.filter((id) => recommended.has(id) && !now.has(id));
      const added = [...now].filter((id) => recommended.has(id));
      if (!removed.length && !added.length) return;
      setExcluded((ex) => {
        const n = new Set([...ex, ...removed].filter((id) => !added.includes(id)));
        saveExcluded(n);
        return n;
      });
    },
    [recommended],
  );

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
    applyScan(last, st.recommendSelection);
    if (!localStorage.getItem('dsa-theme')) setThemePref(st.theme);
    return st;
  }, [applyScan]);

  // bootstrap
  useEffect(() => {
    api
      .session()
      .then(async (s) => {
        setSession(s);
        await refresh();
        // Launch scan: read-only, default developer locations only, at most one per
        // dashboard process (the server joins refreshes and other tabs to it).
        try {
          const st = await api.autoScan();
          setLaunch(st);
          if ((st.state === 'started' || st.state === 'running') && st.scanId)
            showLive(st.scanId, st.personalScannersIncluded ? 'full' : 'developer');
        } catch (e) {
          setError(t('overview.autoScanFailed', { message: (e as Error).message }));
        }
      })
      .catch((e) =>
        setAuthError(
          e instanceof ApiError && e.status === 401 ? 'unauthorized' : String(e.message ?? e),
        ),
      );
  }, [refresh, showLive]);

  // live events: one stream shared by every tab of this browser (#109)
  useEffect(() => {
    if (!session) return;
    let stopped = false;
    const finished = finishedRef.current;
    // Ask the server what is running now: on start (a tab that joins while another tab
    // holds the stream gets no "hello"), and when a hidden tab is shown again.
    const resync = async () => {
      try {
        const { active } = await api.activeScan();
        if (stopped) return;
        if (active && !finished.has(active.scanId)) {
          setLive((l) =>
            l && l.scanId === active.scanId
              ? l
              : replayLive(active.scanId, active.startedAt, active.events),
          );
          return;
        }
        setLive(null);
        const [r, h, d] = await Promise.all([api.latestScan(), api.history(), api.disk()]);
        if (stopped) return;
        if (
          r?.scanId !== scanRef.current?.scanId ||
          r?.candidates.length !== scanRef.current?.candidates.length
        )
          applyScan(r);
        setHistory(h);
        setDisk(d);
      } catch {
        /* the next event or recheck corrects it */
      }
    };
    const settled = (scanId: string) => {
      finished.add(scanId);
      setLive((l) => (l && l.scanId === scanId ? null : l));
      api.latestScan().then((r) => applyScan(r));
      api.history().then(setHistory);
      api.disk().then(setDisk);
    };
    const close = connectLiveEvents({
      url: `/api/events?csrf=${encodeURIComponent(api.csrf())}`,
      onResync: () => void resync(),
      onEvent: ({ type, data }) => {
        if (type === 'cleanup') {
          window.dispatchEvent(new CustomEvent('dsa-cleanup', { detail: data }));
          return;
        }
        if (type === 'hello') {
          const { activeScan } = data as {
            activeScan: { scanId: string; startedAt: string; events?: ScanEvent[] } | null;
          };
          if (activeScan && !finished.has(activeScan.scanId))
            setLive((l) =>
              l && l.scanId === activeScan.scanId
                ? l
                : replayLive(activeScan.scanId, activeScan.startedAt, activeScan.events),
            );
          else {
            // A scan that finished before this connection opened sent its "finished" event
            // to nobody: drop the stale progress panel and show the stored result instead.
            setLive(null);
            api.latestScan().then((r) => applyScan(r));
          }
        } else if (type === 'scan') {
          const e = data as ScanEvent;
          setLive((l) => reduceLive(l, e, finished));
          if (e.type === 'scan-finished') settled(e.scanId);
        } else if (type === 'scan-settled') {
          // The scan is over and its result and history entry are saved. This also reaches
          // a page that connected after the "finished" event was sent (#52).
          settled((data as { scanId: string }).scanId);
        }
      },
    });
    void resync();
    return () => {
      stopped = true;
      close();
    };
  }, [session, applyScan]);

  // Fallback while the live panel is shown: if no event arrives (a dropped connection,
  // or a scan that ended between two requests), ask the server whether the scan is still
  // running and show the stored result once it is not (#52).
  const liveScanId = live?.scanId ?? null;
  useEffect(() => {
    if (!session || !liveScanId) return;
    let stopped = false;
    const timer = setInterval(() => {
      api
        .activeScan()
        .then(({ active }) => {
          if (stopped || active?.scanId === liveScanId) return;
          finishedRef.current.add(liveScanId);
          setLive((l) => (l && l.scanId === liveScanId ? null : l));
          api.latestScan().then((r) => applyScan(r));
          api.history().then(setHistory);
        })
        .catch(() => undefined);
    }, LIVE_RECHECK_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [session, liveScanId, applyScan]);

  // In Arabic, generic words in item names are shown translated (technology names, paths
  // and file names stay as they are). Ids, paths and sizes are untouched.
  const { locale } = useI18n();
  const shownScan = useMemo(
    () =>
      scan && locale === 'ar'
        ? {
            ...scan,
            candidates: scan.candidates.map((c) => {
              const name = arabicItemName(c.displayName);
              return name === c.displayName ? c : { ...c, displayName: name };
            }),
          }
        : scan,
    [scan, locale],
  );
  const value = useMemo<Store>(
    () => ({
      session,
      authError,
      settings,
      scanners,
      disk,
      updateDisk: setDisk,
      scan: shownScan,
      history,
      live,
      launch,
      selection,
      recommended,
      excluded,
      originOf(id) {
        if (!selection.has(id)) return null;
        return recommended.has(id) ? 'recommended' : 'user';
      },
      selectRecommended() {
        // An explicit request: re-include recommended items the user had excluded.
        setExcluded((ex) => {
          const n = new Set([...ex].filter((id) => !recommended.has(id)));
          saveExcluded(n);
          return n;
        });
        setSel((s) => new Set([...s, ...recommended]));
        setPlan(null);
      },
      selectNone() {
        // Deliberate: recommended items cleared here stay excluded on later scans too.
        excludeRecommended([...selection], []);
        setSel(new Set());
        setPlan(null);
      },
      plan,
      report,
      error,
      theme,
      themePref,
      setTheme(t) {
        localStorage.setItem('dsa-theme', t);
        setThemePref(t);
        setThemeOverride(true);
      },
      setError,
      refresh,
      reviewOpen,
      openReview() {
        setReviewOpen(true);
      },
      closeReview() {
        setReviewOpen(false);
      },
      staleDropped,
      dismissStale() {
        setStaleDropped(0);
      },
      async startScan(roots, categories, opts) {
        setError(null);
        try {
          const { scanId } = await api.startScan({
            roots: roots.length && opts?.mode !== 'media' ? roots : undefined,
            categories:
              categories.length && opts?.mode !== 'media' ? (categories as never) : undefined,
            mode: opts?.mode,
            mediaRoots: opts?.mediaRoots?.length ? opts.mediaRoots : undefined,
          });
          showLive(scanId, opts?.mode ?? 'developer');
          setReport(null);
        } catch (e) {
          setError((e as Error).message);
        }
      },
      async rescan(requested) {
        setError(null);
        // Rescan repeats the full storage scan unless a developer or media scan is asked for.
        const mode = requested ?? 'full';
        try {
          // Developer and full: the launch scope (default developer locations), plus the
          // saved media locations for a full scan. Media: the saved media locations only.
          const { scanId } = await api.startScan(
            mode === 'media'
              ? { mode: 'media' }
              : mode === 'full' || mode === 'disk'
                ? { scope: 'launch', mode }
                : { scope: 'launch' },
          );
          showLive(scanId, mode);
          setReport(null);
        } catch (e) {
          setError((e as Error).message);
        }
      },
      async cancelScan() {
        const scanId = live?.scanId ?? null;
        const { cancelled } = await api.cancelScan();
        // The server refuses a Cancel once every scanner has finished: say so on the result.
        if (!cancelled && scanId) setLateCancel(scanId);
      },
      lateCancel,
      toggle(id, on) {
        const turnOn = on ?? !selection.has(id);
        setSel((s) => {
          const n = new Set(s);
          if (turnOn) n.add(id);
          else n.delete(id);
          return n;
        });
        if (recommended.has(id))
          setExcluded((ex) => {
            const n = new Set(ex);
            if (turnOn) n.delete(id);
            else n.add(id);
            saveExcluded(n);
            return n;
          });
        setPlan(null);
      },
      setSelection(ids) {
        excludeRecommended([...selection], ids);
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
        setSel((s) => new Set([...s].filter((id) => !cleaned.has(id))));
        const [latest, h, d] = await Promise.allSettled([
          api.latestScan(),
          api.history(),
          api.disk(),
        ]);
        if (latest.status === 'fulfilled') applyScan(latest.value);
        else setError(String(latest.reason));
        if (h.status === 'fulfilled') setHistory(h.value);
        else setError(String(h.reason));
        setDisk(d.status === 'fulfilled' ? d.value : null);
      },
      async setPrivacyMode(on) {
        setSettings(await api.saveSettings({ privacyMode: on }));
      },
      async saveSettings(s, opts) {
        setSettings(await api.saveSettings(s, opts));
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
      shownScan,
      history,
      live,
      launch,
      lateCancel,
      selection,
      recommended,
      excluded,
      plan,
      report,
      error,
      theme,
      reviewOpen,
      staleDropped,
      refresh,
      refreshHistory,
      excludeRecommended,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
