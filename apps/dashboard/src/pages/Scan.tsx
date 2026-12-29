import { suggestedProjects } from '../storageModel';
import { CATEGORY_ICON } from '../components/categoryIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ScanMode, ScanResult } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { DEVELOPER_CATEGORIES, ago, bytes, CATEGORY_LABELS, duration, familyOf } from '../format';
import { Disclosure, Notice, ProgressBar } from '../components/ui';
import { Icon, type IconName } from '../components/Icon';
import { useT, type MessageKey } from '../i18n';
import { scanStatusLabel } from '../serverText';
import { scannerText } from '../i18n/scanners';
import { ScanCoverage } from '../components/ScanSummary';
import { CoverageDetails, SizeDefinitions } from '../components/StorageCoverage';
import { LaunchScope } from '../components/LaunchScope';
import { PHASES } from '../components/LiveScan';
import { scanKind } from '../scanStatus';
import {
  accessComparison,
  categoryColor,
  openExplorer,
  scanFigures,
  scanOutcome,
  type OutcomeKind,
  type ScanOutcome,
} from '../storageModel';
import { groupSmall } from '../treemapLayout';
import type { LiveScan } from '../liveScan';

const MODES: Array<{
  id: ScanMode;
  title: MessageKey;
  desc: MessageKey;
  icon: IconName;
  time: MessageKey;
}> = [
  {
    id: 'full',
    title: 'scanMode.full',
    desc: 'scanMode.fullDesc',
    icon: 'sparkle',
    time: 'scan.time.full',
  },
  {
    id: 'developer',
    title: 'scanMode.developer',
    desc: 'scanMode.developerDesc',
    icon: 'projects',
    time: 'scan.time.developer',
  },
  {
    id: 'media',
    title: 'scanMode.media',
    desc: 'scanMode.mediaDesc',
    icon: 'media',
    time: 'scan.time.media',
  },
  // Advanced and explicit: never the default, never remembered as the next default.
  {
    id: 'disk',
    title: 'scanMode.disk',
    desc: 'scanMode.diskDesc',
    icon: 'disk',
    time: 'scan.time.disk',
  },
];
const MODE_KEY = 'dsa-scan-mode';
const FOCUS_KEY = 'dsa-scan-focus';
/** Every developer category the Scan page offers (Other is always part of an unfiltered scan). */
const PICKABLE = DEVELOPER_CATEGORIES.filter((c) => c !== 'other');

/** The mode asked for by another page (one time), else the last mode used here, else Smart Scan. */
function initialMode(): { mode: ScanMode; handoff: boolean } {
  const handoff = sessionStorage.getItem(MODE_KEY);
  sessionStorage.removeItem(MODE_KEY);
  const v = handoff ?? localStorage.getItem(MODE_KEY);
  const mode: ScanMode =
    v === 'disk' ? (handoff ? 'disk' : 'full') : v === 'media' || v === 'developer' ? v : 'full';
  return { mode, handoff: handoff !== null };
}

/** A titled block inside Advanced options. */
function SubSection({
  title,
  description,
  actions,
  children,
  testId,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section
      className="flex flex-col gap-2 border-t pt-4 first:border-t-0 first:pt-0"
      style={{ borderColor: 'var(--hair)' }}
      aria-label={title}
      data-testid={testId}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          {description && <p className="muted text-xs">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/**
 * Scan page (v0.5.1), driven by the scan's state:
 * - Ready: four scan modes, one Start button, everything else in Advanced options;
 * - Scanning: a focused progress view (no fabricated percentage);
 * - Finished: the results, with clear next steps; the technical report one click away.
 * When a scan ends the page moves to its results by itself.
 */
export function Scan({ go }: { go: (p: string) => void }) {
  const { live, scan } = useStore();
  const [initial] = useState(initialMode);
  const [view, setView] = useState<'ready' | 'results'>(() =>
    initial.handoff || !scan ? 'ready' : 'results',
  );
  const [showReport, setShowReport] = useState(
    () => sessionStorage.getItem(FOCUS_KEY) === 'report',
  );
  // A scan that just finished: show its results.
  const wasLive = useRef(Boolean(live));
  useEffect(() => {
    if (wasLive.current && !live) {
      setView('results');
      setShowReport(false);
    }
    wasLive.current = Boolean(live);
  }, [live]);
  useEffect(() => {
    if (!scan && !live) setView('ready');
  }, [scan, live]);
  // Opened before the last scan had loaded: show its results once it arrives,
  // unless the person has already chosen to set up a new scan.
  const chose = useRef(initial.handoff);
  const [setup, setSetup] = useState<{ mode: ScanMode } | null>(null);
  const hasScan = Boolean(scan);
  useEffect(() => {
    if (hasScan && !chose.current) setView('results');
  }, [hasScan]);
  // A new result arrived (also for a scan so quick that no progress was shown): show it.
  const scanId = scan?.scanId;
  const lastId = useRef(scanId);
  useEffect(() => {
    if (scanId && lastId.current && scanId !== lastId.current) {
      setView('results');
      setShowReport(false);
    }
    lastId.current = scanId;
  }, [scanId]);

  // "View report" elsewhere opens this page at the technical report.
  useEffect(() => {
    if (sessionStorage.getItem(FOCUS_KEY) !== 'report') return;
    sessionStorage.removeItem(FOCUS_KEY);
    const id = requestAnimationFrame(() => {
      const el = document.getElementById('scan-report');
      if (!el) return;
      el.scrollIntoView({ block: 'start' });
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);

  if (live) return <Scanning live={live} go={go} />;
  if (view === 'results' && scan)
    return (
      <Results
        scan={scan}
        go={go}
        showReport={showReport}
        onToggleReport={() => setShowReport((v) => !v)}
        onNewScan={(next) => {
          chose.current = true;
          setSetup(next ?? null);
          setView('ready');
          window.scrollTo({ top: 0 });
        }}
      />
    );
  return (
    <Ready
      key={setup ? `${setup.mode}-adv` : 'ready'}
      initialMode={setup?.mode ?? initial.mode}
      // "Change folders" on the Media page, or "Choose media folders" in the report,
      // land here to change them: the folders are in Advanced options.
      openAdvanced={
        Boolean(setup) ||
        (initial.handoff && initial.mode === 'media') ||
        (initial.handoff && initial.mode === 'developer')
      }
      onBack={scan ? () => setView('results') : undefined}
    />
  );
}

// ------------------------------------------------------------------ State A: ready

function Ready({
  initialMode,
  openAdvanced,
  onBack,
}: {
  initialMode: ScanMode;
  openAdvanced: boolean;
  onBack?: () => void;
}) {
  const { scan, startScan, error, settings, scanners, session } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [rootsLoaded, setRootsLoaded] = useState(false);
  const suggestions = useMemo(
    () =>
      suggestedProjects(scan?.inventory?.directories ?? [], roots, session?.homeDir).slice(0, 5),
    [scan, roots, session?.homeDir],
  );
  const [newRoot, setNewRoot] = useState('');
  // Every category starts ticked: what is ticked is exactly what runs.
  const [cats, setCats] = useState<string[]>(() => [...PICKABLE]);
  const [mode, setMode] = useState<ScanMode>(initialMode);
  const [media, setMedia] = useState<string[] | null>(null);
  const [starting, setStarting] = useState(false);
  const dp = useDisplayPath();
  const t = useT();

  useEffect(() => {
    let active = true;
    setRootsLoaded(false);
    api.defaultRoots().then((r) => {
      if (!active) return;
      setRoots(r.roots);
      setRootsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [settings]);
  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode]);

  const developer = mode !== 'media';
  const personal = mode !== 'developer';
  const enabledIn = (c: string) =>
    scanners.filter(
      (s) =>
        s.category === c &&
        s.supported &&
        (s.optIn
          ? (settings?.enabledScanners ?? []).includes(s.id)
          : !(settings?.disabledScanners ?? []).includes(s.id)),
    ).length;
  const available = PICKABLE.filter((c) => scanners.length === 0 || enabledIn(c) > 0);
  const effective = cats.filter((c) => (available as readonly string[]).includes(c));
  const allCats = available.every((c) => cats.includes(c));
  const canStart =
    (!developer || (roots.length > 0 && effective.length > 0)) &&
    (!personal || (media?.length ?? 0) > 0);
  const disabledScanners = scanners.filter(
    (s) => !s.optIn && (settings?.disabledScanners ?? []).includes(s.id),
  );
  const exclusions = settings?.exclusions ?? [];
  const extraRoots = settings?.inventoryRoots ?? [];
  const start = async () => {
    setStarting(true);
    try {
      await startScan(developer ? roots : [], developer && !allCats ? effective : [], {
        mode,
        mediaRoots: personal ? (media ?? []) : undefined,
      });
    } finally {
      setStarting(false);
    }
  };
  const blocker = !canStart
    ? developer && roots.length === 0
      ? t('scanPage.needFolder')
      : developer && effective.length === 0
        ? t('scanPage.needCategory')
        : t('scanMode.noneChosen')
    : null;
  const customised =
    !allCats || exclusions.length > 0 || disabledScanners.length > 0 || extraRoots.length > 0;

  return (
    <div className="flex flex-col gap-4" data-testid="scan-ready">
      {error && <Notice tone="error">{error}</Notice>}
      <section className="card flex flex-col gap-4 p-4 md:p-6" aria-labelledby="scan-ready-h">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="scan-ready-h" className="t-section">
              {t('scan.ready.title')}
            </h2>
            <p className="muted text-sm">{t('scan.ready.desc')}</p>
          </div>
          {onBack && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={onBack}
              data-testid="scan-back-results"
            >
              {t('scan.backToResults')}
            </button>
          )}
        </div>
        <div
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          role="radiogroup"
          aria-labelledby="scan-ready-h"
          data-testid="scan-modes"
        >
          {MODES.map((m) => (
            <label
              key={m.id}
              className="option-card mode-card text-sm"
              data-selected={mode === m.id}
              data-testid={`scan-mode-${m.id}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                  style={{
                    background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                    color: 'var(--accent)',
                  }}
                  aria-hidden="true"
                >
                  <Icon name={m.icon} size={20} />
                </span>
                <input
                  type="radio"
                  name="scan-mode"
                  value={m.id}
                  checked={mode === m.id}
                  onChange={() => setMode(m.id)}
                />
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-base font-semibold">
                {t(m.title)}
                {m.id === 'full' && (
                  <span className="chip chip-accent" data-testid="scan-mode-recommended">
                    {t('scan.recommended')}
                  </span>
                )}
                {m.id === 'disk' && (
                  <span className="chip" data-testid="scan-mode-advanced">
                    {t('rescan.advanced')}
                  </span>
                )}
              </span>
              <span className="muted text-xs">{t(m.desc)}</span>
              <span className="subtle mt-auto flex items-center gap-1 text-xs">
                <Icon name="clock" size={12} />
                {t(m.time)}
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          <button
            className="btn btn-primary btn-lg sm:min-w-56"
            onClick={() => void start()}
            disabled={!canStart || starting}
            data-testid="start-scan"
          >
            <Icon name="scan" size={16} />
            {t('scan.startMode', { mode: t(MODES.find((m) => m.id === mode)!.title) })}
          </button>
          <p className="subtle flex items-center gap-1.5 text-xs">
            <Icon name="lock" size={13} />
            {t('scan.readOnlyShort')}
          </p>
        </div>
        {blocker && (
          <p className="text-xs" style={{ color: 'var(--warning-ink)' }} role="status">
            {blocker}
          </p>
        )}
        {personal && <p className="muted text-xs">{t('scanMode.personalRules')}</p>}
      </section>

      <details
        className="card disclosure p-4 md:p-5"
        data-testid="scan-advanced-options"
        open={openAdvanced || undefined}
      >
        <summary className="text-sm font-semibold">
          <Icon name="chevron" size={14} className="chev subtle" />
          <Icon name="sliders" size={15} />
          {t('scan.advanced')}
          <span className="muted ms-1 text-xs font-normal">
            {customised ? t('scan.advancedCustom') : t('scan.advancedDefault')}
          </span>
        </summary>
        <div className="mt-4 flex flex-col gap-4">
          <p className="muted text-xs">{t('scan.advancedDesc')}</p>
          {developer && (
            <SubSection
              title={t('scanPage.locations')}
              description={t('scanPage.locationsDesc')}
              testId="scan-project-locations"
            >
              <ul className="flex flex-col gap-1.5">
                {roots.map((r) => (
                  <li
                    key={r}
                    className="panel-quiet flex min-w-0 items-center justify-between gap-2 px-3 py-1.5 text-sm"
                  >
                    <Icon name="folder" size={15} className="subtle shrink-0" />
                    <code className="min-w-0 flex-1 truncate" dir="ltr">
                      {dp(r)}
                    </code>
                    <button
                      className="icon-btn"
                      onClick={() => setRoots(roots.filter((x) => x !== r))}
                      aria-label={t('scanPage.removeAria', { path: dp(r) })}
                      title={t('common.remove')}
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = newRoot.trim();
                  if (v && !roots.includes(v)) setRoots([...roots, v]);
                  setNewRoot('');
                }}
              >
                <label htmlFor="new-root" className="sr-only">
                  {t('scanPage.addLabel')}
                </label>
                <input
                  id="new-root"
                  className="input min-w-0 flex-1"
                  dir="ltr"
                  placeholder="~/Projects or /Volumes/Work/code"
                  value={newRoot}
                  onChange={(e) => setNewRoot(e.target.value)}
                />
                <button className="btn" type="submit" disabled={!newRoot.trim()}>
                  <Icon name="plus" size={14} />
                  {t('scanPage.addFolder')}
                </button>
              </form>
              {rootsLoaded && suggestions.length > 0 && (
                <div className="flex flex-col gap-2" data-testid="project-suggestions">
                  <p className="muted text-xs">{t('opp.suggest')}</p>
                  {suggestions.map((path) => (
                    <button
                      key={path}
                      type="button"
                      className="btn btn-sm min-w-0"
                      onClick={() => setRoots([...roots, path])}
                    >
                      <Icon name="plus" size={14} />
                      <code className="truncate" dir="ltr">
                        {dp(path)}
                      </code>
                    </button>
                  ))}
                </div>
              )}
            </SubSection>
          )}

          {personal && <MediaLocations onChange={setMedia} />}

          {developer && (
            <SubSection
              title={t('scanPage.categories')}
              description={t('scanPage.categoriesCount', {
                n: effective.length,
                total: available.length,
              })}
              testId="scan-categories"
              actions={
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={allCats}
                    onClick={() => setCats([...PICKABLE])}
                  >
                    {t('scanPage.selectAll')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={effective.length === 0}
                    onClick={() => setCats([])}
                  >
                    {t('scanPage.deselectAll')}
                  </button>
                </div>
              }
            >
              <fieldset
                className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
                data-testid="scan-categories-list"
              >
                <legend className="sr-only">{t('col.category')}</legend>
                {PICKABLE.map((c) => {
                  const off = !available.includes(c);
                  return (
                    <label key={c} className="check-tile" data-off={off || undefined}>
                      <input
                        type="checkbox"
                        disabled={off}
                        checked={!off && cats.includes(c)}
                        onChange={(e) =>
                          setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">{CATEGORY_LABELS[c]}</span>
                      {off && <span className="subtle text-xs">{t('scanPage.noneEnabled')}</span>}
                    </label>
                  );
                })}
              </fieldset>
            </SubSection>
          )}

          <SubSection
            title={t('scan.exclusions')}
            description={t('scan.exclusionsDesc')}
            testId="scan-exclusions"
          >
            {exclusions.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {exclusions.map((x) => (
                  <li key={x} className="chip">
                    <bdi dir="ltr">{dp(x)}</bdi>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted text-sm">{t('scan.noExclusions')}</p>
            )}
            {(mode === 'full' || mode === 'disk') && extraRoots.length > 0 && (
              <p className="muted text-xs">
                {t('scan.extraRoots', {
                  list: extraRoots.map((r) => dp(r)).join(t('common.listSep')),
                })}
              </p>
            )}
          </SubSection>

          <SubSection
            title={t('scanPage.advanced')}
            description={t('scanPage.advancedDesc')}
            testId="scan-advanced"
          >
            <p className="text-sm">
              {disabledScanners.length > 0
                ? t('scanPage.disabledList', {
                    list: disabledScanners
                      .map((s) => scannerText(s).name)
                      .join(t('common.listSep')),
                  })
                : t('scanPage.allEnabled')}
            </p>
            <a className="linklike inline-flex items-center gap-1 text-sm" href="#/settings">
              {t('scanPage.configure')}
              <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
            </a>
            {session?.platform === 'darwin' && <p className="muted text-xs">{t('scan.xaHint')}</p>}
          </SubSection>
        </div>
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ State B: scanning

function Scanning({ live, go }: { live: LiveScan; go: (p: string) => void }) {
  const { cancelScan } = useStore();
  const t = useT();
  const dp = useDisplayPath();
  const [now, setNow] = useState(Date.now());
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  useEffect(() => setCancelling(false), [live.scanId]);
  const elapsed = Math.max(live.elapsedMs, now - live.startedAt);
  const inv = live.inventory;
  const found = inv ? inv.allocatedBytes : live.bytesFound;
  const files = inv ? Math.max(inv.files, live.filesVisited) : live.filesVisited;
  const folders = inv
    ? Math.max(inv.directories, live.directoriesVisited)
    : live.directoriesVisited;
  const activity =
    live.status === 'finishing'
      ? t('scan.finishing')
      : live.phase
        ? (PHASES[live.phase] ?? t('scan.working'))
        : t('scan.working');
  // Categories discovered so far: storage categories (inventory) or recognised items.
  const cats: Array<{ key: string; label: string; bytes: number; color: string; icon: IconName }> =
    inv
      ? Object.entries(inv.byCategory)
          .filter(([, v]) => (v ?? 0) > 0)
          .map(([k, v]) => ({
            key: k,
            label: t(`scat.${k}` as MessageKey),
            bytes: v ?? 0,
            color: categoryColor(k as never),
            icon: CATEGORY_ICON[k as keyof typeof CATEGORY_ICON] ?? 'file',
          }))
      : Object.entries(live.byCategory).map(([k, v]) => ({
          key: k,
          label: CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k,
          bytes: v?.bytes ?? 0,
          color: familyOf(k as never).color,
          icon: 'package' as IconName,
        }));
  cats.sort((a, b) => b.bytes - a.bytes);
  const catMax = Math.max(1, ...cats.map((c) => c.bytes));
  return (
    <section
      className="card flex flex-col gap-5 p-4 md:p-6"
      aria-labelledby="scanning-h"
      data-testid="scan-scanning"
    >
      <div className="flex flex-wrap items-start justify-between gap-3" data-testid="live-scan">
        <div className="min-w-0 flex-1">
          <h2 id="scanning-h" className="t-section" data-testid="live-title">
            {t(`live.title.${live.kind}` as MessageKey)}
          </h2>
          <p className="muted mt-0.5 flex min-w-0 items-center gap-1.5 text-sm" aria-live="polite">
            <span className="motion-safe:animate-spin inline-flex" aria-hidden="true">
              <Icon name="refresh" size={14} />
            </span>
            <span className="truncate" data-testid="scan-activity">
              {activity}
              {live.currentScanner && live.status !== 'finishing' && live.phase !== 'inventory'
                ? ` · ${live.currentScanner}`
                : ''}
            </span>
          </p>
        </div>
        <button
          className="btn btn-danger"
          disabled={cancelling || live.status === 'finishing'}
          onClick={async () => {
            setCancelling(true);
            await cancelScan();
          }}
          data-testid="scan-cancel"
        >
          <Icon name="stop" size={14} />
          {cancelling ? t('live.cancelling') : t('live.cancel')}
        </button>
      </div>
      <ProgressBar indeterminate />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="scan-stats-live">
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">
            {t(inv ? 'scan.live.analysed' : 'scan.live.recognised')}
          </dt>
          <dd className="tabular truncate text-2xl font-semibold" data-testid="live-found">
            {bytes(found)}
          </dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('live.elapsed')}</dt>
          <dd className="tabular truncate text-2xl font-semibold">{duration(elapsed)}</dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('scan.live.files')}</dt>
          <dd className="tabular truncate text-2xl font-semibold">
            {files > 0 ? files.toLocaleString() : '…'}
          </dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('scan.live.folders')}</dt>
          <dd className="tabular truncate text-2xl font-semibold">{folders.toLocaleString()}</dd>
        </div>
      </dl>
      <div className="flex min-w-0 flex-col gap-2" data-testid="scan-live-categories">
        <h3 className="text-sm font-semibold">{t('scan.live.categories')}</h3>
        {cats.length === 0 ? (
          <p className="muted text-sm">{t('scan.live.noCategories')}</p>
        ) : (
          <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
            {cats.slice(0, 8).map((c) => (
              <li
                key={c.key}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-3 text-sm"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span style={{ color: c.color }} className="shrink-0" aria-hidden="true">
                    <Icon name={c.icon} size={14} />
                  </span>
                  <span className="truncate">{c.label}</span>
                </span>
                <span className="sb-bar !block" aria-hidden="true" style={{ width: '100%' }}>
                  <span
                    style={{
                      width: `${Math.max(1, (c.bytes / catMax) * 100)}%`,
                      background: c.color,
                    }}
                  />
                </span>
                <span className="tabular whitespace-nowrap text-end">{bytes(c.bytes)}</span>
              </li>
            ))}
          </ul>
        )}
        {cats.length > 8 && (
          <p className="subtle text-xs">
            {t('scan.live.moreCategories', { count: cats.length - 8 })}
          </p>
        )}
      </div>
      {live.currentPath && (
        <p className="subtle truncate text-xs" title={dp(live.currentPath)}>
          <bdi dir="ltr">{dp(live.currentPath)}</bdi>
        </p>
      )}
      {(inv?.unscanned ?? 0) > 0 && (
        <p className="muted text-xs" data-testid="live-inventory-unreadable">
          {t('scan.live.skipped', { count: inv!.unscanned })}
        </p>
      )}
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3 text-sm"
        style={{ borderColor: 'var(--hair)' }}
      >
        <span className="muted">{t('scan.live.keepUsing')}</span>
        <button className="linklike" onClick={() => go('overview')}>
          {t('nav.overview')}
        </button>
        <button className="linklike" onClick={() => go('explorer')}>
          {t('nav.explorer')}
        </button>
      </div>
      <p className="subtle text-xs">{t('scan.live.noPercent')}</p>
    </section>
  );
}

// ------------------------------------------------------------------ State C: finished

const OUTCOME: Record<OutcomeKind, { icon: IconName; color: string }> = {
  completed: { icon: 'checkCircle', color: 'var(--good)' },
  partial: { icon: 'warning', color: 'var(--warning)' },
  cancelled: { icon: 'warning', color: 'var(--warning)' },
  failed: { icon: 'x', color: 'var(--critical)' },
  empty: { icon: 'info', color: 'var(--ink-3)' },
};

function Results({
  scan,
  go,
  showReport,
  onToggleReport,
  onNewScan,
}: {
  scan: ScanResult;
  go: (p: string) => void;
  showReport: boolean;
  onToggleReport: () => void;
  onNewScan: (setup?: { mode: ScanMode }) => void;
}) {
  const { recommended, history, selectRecommended } = useStore();
  const t = useT();
  const outcome = useMemo(() => scanOutcome(scan), [scan]);
  const fig = useMemo(() => scanFigures(scan, recommended), [scan, recommended]);
  const xa = useMemo(() => accessComparison(history, scan), [history, scan]);
  const kind = scanKind(scan);
  const tone = OUTCOME[outcome.kind];
  const modeName = t(`status.completed.${kind ?? 'full'}` as MessageKey);
  const chooseFolders = () => onNewScan({ mode: 'full' });
  return (
    <div className="flex flex-col gap-4" data-testid="scan-results" data-outcome={outcome.kind}>
      <section className="card flex flex-col gap-5 p-4 md:p-6" aria-labelledby="results-h">
        <div className="flex flex-wrap items-start gap-3">
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-xl"
            style={{
              background: `color-mix(in srgb, ${tone.color} 15%, transparent)`,
              color: tone.color,
            }}
            aria-hidden="true"
          >
            <Icon name={tone.icon} size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="results-h" className="t-section text-lg" data-testid="results-title">
              {t(`scan.outcome.${outcome.kind}` as MessageKey, { mode: modeName })}
            </h2>
            <p className="muted text-sm">
              {modeName} · {duration(scan.durationMs)} · {ago(scan.finishedAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => onNewScan()} data-testid="scan-new">
              <Icon name="scan" size={14} />
              {t('scan.newScan')}
            </button>
          </div>
        </div>

        {outcome.kind === 'failed' ? (
          <Notice tone="error">{t('scan.failedBody')}</Notice>
        ) : outcome.kind === 'empty' ? (
          <Notice tone="info">{t('scan.emptyBody')}</Notice>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="results-figures">
              <Figure
                label={t(fig.inventoried ? 'terms.analysed' : 'terms.recognised')}
                value={bytes(fig.inventoried ? fig.analysedBytes : fig.recognised.bytes)}
                hint={
                  fig.inventoried && fig.analysedFiles !== null
                    ? t('scan.fig.analysedHint', { files: fig.analysedFiles.toLocaleString() })
                    : t('scan.fig.recognisedHint', { count: fig.recognised.count })
                }
                testId="fig-analysed"
                onClick={() => openExplorer(go, { scope: fig.inventoried ? 'all' : 'candidates' })}
              />
              <Figure
                label={t('terms.reclaimable')}
                value={bytes(fig.reclaimableBytes)}
                hint={t('scan.fig.reclaimableHint', { count: fig.candidates.count })}
                tone="good"
                testId="fig-reclaimable"
                onClick={() => openExplorer(go, { scope: 'candidates', opportunities: true })}
              />
              <Figure
                label={t('terms.recommended')}
                value={bytes(fig.recommended.bytes)}
                hint={t('scan.fig.recommendedHint', { count: fig.recommended.count })}
                tone="accent"
                testId="fig-recommended"
                onClick={
                  fig.recommended.count > 0
                    ? () => openExplorer(go, { scope: 'candidates', recommendedOnly: true })
                    : undefined
                }
              />
              <Figure
                label={t('trash.title')}
                value={fig.trashBytes === null ? '—' : bytes(fig.trashBytes)}
                hint={
                  fig.trashBytes === null ? t('scan.fig.trashUnknown') : t('scan.fig.trashHint')
                }
                tone="neutral"
                testId="fig-trash"
                onClick={
                  fig.trashBytes !== null ? () => openExplorer(go, { scope: 'trash' }) : undefined
                }
              />
            </dl>
            <CoverageChip scan={scan} outcome={outcome} onDetails={onToggleReport} />
            {fig.inventoried && fig.largest.length > 0 && (
              <LargestCategories
                total={fig.analysedBytes}
                items={fig.largest}
                onOpen={(c) => openExplorer(go, { scope: 'all', category: c })}
                onMore={() => openExplorer(go, { scope: 'all' })}
              />
            )}
            {fig.inventoried && fig.recognised.bytes > 0 && (
              <p className="muted text-xs" data-testid="results-recognised-note">
                {t('scan.recognisedNote', {
                  size: bytes(fig.recognised.bytes),
                  count: fig.recognised.count,
                  total: bytes(fig.analysedBytes),
                })}
              </p>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-2" data-testid="results-actions">
          {outcome.kind !== 'failed' && (
            <>
              <button
                className="btn btn-primary"
                onClick={() => openExplorer(go, { scope: fig.inventoried ? 'all' : 'candidates' })}
                data-testid="results-explore"
              >
                <Icon name="treemap" size={15} />
                {t('scan.action.explore')}
              </button>
              <button
                className="btn"
                onClick={() => {
                  if (fig.recommended.count > 0) selectRecommended();
                  openExplorer(go, { scope: 'candidates' });
                }}
                data-testid="results-review"
              >
                <Icon name="sparkle" size={15} />
                {t('scan.action.review')}
              </button>
            </>
          )}
          <button className="btn" onClick={() => go('overview')} data-testid="results-overview">
            <Icon name="overview" size={15} />
            {t('scan.action.overview')}
          </button>
          <button
            className="btn btn-ghost ms-auto"
            onClick={onToggleReport}
            aria-expanded={showReport}
            aria-controls="scan-report"
            data-testid="scan-results-report"
          >
            <Icon name="list" size={15} />
            {showReport ? t('scan.hideReport') : t('scan.showReport')}
          </button>
        </div>
      </section>

      {xa && <AccessComparisonCard xa={xa} go={go} />}

      {showReport && (
        <section
          id="scan-report"
          tabIndex={-1}
          className="card flex flex-col gap-4 p-4 outline-none md:p-5"
          aria-labelledby="scan-report-h"
          data-testid="scan-report"
        >
          <h2 id="scan-report-h" className="t-section">
            {t('scanPage.report')}
          </h2>
          <ScanReport go={go} onChooseFolders={chooseFolders} />
        </section>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  hint,
  tone = 'neutral',
  testId,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'neutral' | 'good' | 'accent';
  testId: string;
  onClick?: () => void;
}) {
  const color =
    tone === 'good' ? 'var(--good-ink)' : tone === 'accent' ? 'var(--accent-ink)' : 'var(--ink)';
  // dt/dd stay direct children of the item, so the list stays a valid definition list;
  // a clickable figure puts its button inside the dd.
  return (
    <div className="panel-quiet min-w-0 p-3" data-testid={testId}>
      <dt className="muted text-xs font-medium">{label}</dt>
      <dd className="t-figure truncate" style={{ color }}>
        {onClick ? (
          <button className="linklike t-figure text-start" style={{ color }} onClick={onClick}>
            {value}
          </button>
        ) : (
          value
        )}
      </dd>
      <dd className="subtle line-clamp-2 text-xs">{hint}</dd>
    </div>
  );
}

/** Coverage in one line: complete, or what was not analysed and why (failures vs by design). */
function CoverageChip({
  scan,
  outcome,
  onDetails,
}: {
  scan: ScanResult;
  outcome: ScanOutcome;
  onDetails: () => void;
}) {
  const t = useT();
  const parts: string[] = [];
  if (outcome.kind === 'cancelled') parts.push(t('scan.cov.cancelled'));
  if (outcome.unreadable) parts.push(t('scan.cov.unreadable', { count: outcome.unreadable }));
  if (outcome.skippedTotal) parts.push(t('scan.cov.skipped', { count: outcome.skippedTotal }));
  if (outcome.scannerErrors) parts.push(t('scan.cov.errors', { count: outcome.scannerErrors }));
  const complete = parts.length === 0 && outcome.kind === 'completed';
  const targeted = !scan.inventory;
  return (
    <p
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
      data-testid="results-coverage"
      data-complete={complete}
    >
      <Icon
        name={complete ? 'checkCircle' : 'info'}
        size={15}
        style={{ color: complete ? 'var(--good)' : 'var(--warning)' }}
      />
      <span className={complete ? 'muted' : ''}>
        {targeted
          ? t('scan.cov.targeted')
          : complete
            ? t('scan.cov.complete')
            : t('scan.cov.partial', { list: parts.join(t('common.listSep')) })}
      </span>
      {!complete && (
        <button className="linklike" onClick={onDetails} data-testid="results-coverage-details">
          {t('scan.cov.details')}
        </button>
      )}
    </p>
  );
}

/** Largest storage categories as proportional bars (share of everything analysed). */
function LargestCategories({
  total,
  items,
  onOpen,
  onMore,
}: {
  total: number;
  items: Array<{
    category: import('@dsa/contracts').StorageCategory;
    bytes: number;
    files: number;
  }>;
  onOpen: (c: import('@dsa/contracts').StorageCategory) => void;
  onMore: () => void;
}) {
  const t = useT();
  const { kept, small } = groupSmall(
    items.map((i) => ({ ...i, value: i.bytes })),
    0.03,
    2,
  );
  const shown = kept.slice(0, 6);
  const others = [...kept.slice(6), ...small];
  const othersBytes = others.reduce((a, i) => a + i.bytes, 0);
  return (
    <div className="flex flex-col gap-2" data-testid="results-largest">
      <h3 className="text-sm font-semibold">{t('scan.largest')}</h3>
      <ul className="flex flex-col gap-1">
        {shown.map((c) => {
          const share = total > 0 ? c.bytes / total : 0;
          return (
            <li key={c.category}>
              <button
                className="results-cat"
                onClick={() => onOpen(c.category)}
                data-testid="results-category"
                data-category={c.category}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span style={{ color: categoryColor(c.category) }} aria-hidden="true">
                    <Icon name={CATEGORY_ICON[c.category]} size={15} />
                  </span>
                  <span className="truncate">{t(`scat.${c.category}` as MessageKey)}</span>
                </span>
                <span className="sb-bar !block w-full" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.max(0.5, share * 100)}%`,
                      background: categoryColor(c.category),
                    }}
                  />
                </span>
                <span className="tabular whitespace-nowrap text-end">
                  {bytes(c.bytes)}{' '}
                  <span className="subtle text-xs">
                    {share >= 0.001 ? `${(share * 100).toFixed(share >= 0.1 ? 0 : 1)}%` : '<0.1%'}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {others.length > 0 && (
          <li>
            <button className="results-cat" onClick={onMore} data-testid="results-category-more">
              <span className="muted flex items-center gap-2">
                <Icon name="grid" size={15} />
                {t('scan.moreCategories', { count: others.length })}
              </span>
              <span className="sb-bar !block w-full" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.max(0.5, (othersBytes / Math.max(1, total)) * 100)}%`,
                    background: 'var(--cat-other)',
                  }}
                />
              </span>
              <span className="tabular whitespace-nowrap text-end">{bytes(othersBytes)}</span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** What Extended Storage Access changed, against the last comparable scan without it. */
function AccessComparisonCard({
  xa,
  go,
}: {
  xa: NonNullable<ReturnType<typeof accessComparison>>;
  go: (p: string) => void;
}) {
  const t = useT();
  const dp = useDisplayPath();
  return (
    <section
      className="card flex flex-col gap-4 p-4 md:p-6"
      aria-labelledby="xa-cmp-h"
      data-testid="xa-comparison"
    >
      <div>
        <h2 id="xa-cmp-h" className="t-section">
          {t('xacmp.title')}
        </h2>
        <p className="muted text-sm">{t('xacmp.desc', { ago: ago(xa.previous.startedAt) })}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('xacmp.before')}</dt>
          <dd className="t-figure truncate" data-testid="xacmp-before">
            {bytes(xa.previousBytes)}
          </dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('xacmp.after')}</dt>
          <dd className="t-figure truncate" data-testid="xacmp-after">
            {bytes(xa.currentBytes)}
          </dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('xacmp.additional')}</dt>
          <dd
            className="t-figure truncate"
            style={{ color: 'var(--accent-ink)' }}
            data-testid="xacmp-additional"
          >
            <bdi dir="ltr">
              {xa.additionalBytes > 0 ? `+${bytes(xa.additionalBytes)}` : bytes(0)}
            </bdi>
          </dd>
        </div>
        <div className="panel-quiet min-w-0 p-3">
          <dt className="muted text-xs">{t('trash.title')}</dt>
          <dd className="t-figure truncate" data-testid="xacmp-trash">
            {xa.trashBytes === null ? '—' : bytes(xa.trashBytes)}
          </dd>
          <dd className="subtle text-xs">
            {xa.trashBytes === null
              ? t('scan.fig.trashUnknown')
              : xa.previousTrashBytes === null
                ? t('xacmp.trashNew')
                : t('scan.fig.trashHint')}
          </dd>
        </div>
      </dl>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-sm font-semibold">
            {t('xacmp.newlyAccessible', { count: xa.newlyAccessible.length })}
          </h3>
          {xa.newlyAccessible.length ? (
            <ul className="muted flex flex-col gap-0.5 text-xs" data-testid="xacmp-locations">
              {xa.newlyAccessible.slice(0, 8).map((p) => (
                <li key={p} className="truncate">
                  <bdi dir="ltr">{dp(p)}</bdi>
                </li>
              ))}
              {xa.newlyAccessible.length > 8 && (
                <li>{t('xacmp.andMore', { count: xa.newlyAccessible.length - 8 })}</li>
              )}
            </ul>
          ) : (
            <p className="muted text-xs">{t('xacmp.noneNew')}</p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-sm font-semibold">{t('xacmp.remaining')}</h3>
          <p className="muted text-xs" data-testid="xacmp-remaining">
            {xa.remainingTotal
              ? t('xacmp.remainingCount', { count: xa.remainingTotal })
              : t('xacmp.remainingNone')}
          </p>
        </div>
      </div>
      <p className="subtle text-xs">{t('xacmp.notReclaimable')}</p>
      <div>
        <button className="btn btn-sm" onClick={() => openExplorer(go, { scope: 'all' })}>
          {t('scan.action.explore')}
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Advanced: media locations

/**
 * Folders the Media & Personal scan may look in. Nothing outside them is read; the home
 * folder itself, Library, the Trash and hidden folders are refused. The list is saved in
 * Settings so the next scan (and the CLI `--mode media`) uses the same folders.
 */
function MediaLocations({ onChange }: { onChange: (roots: string[]) => void }) {
  const disabled = false;
  const { saveSettings } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [extra, setExtra] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.mediaLocations().then((r) => {
      const all = [...new Set([...r.suggestions, ...r.saved])];
      setSuggestions(all);
      setChosen(r.effective);
      onChange(r.effective);
    });
  }, []);

  const update = (next: string[]) => {
    setChosen(next);
    onChange(next);
    setSaved(false);
  };
  const add = async () => {
    const v = extra.trim();
    if (!v) return;
    setProblem(null);
    const check = await api.checkMediaLocations([v]);
    const r = check.roots[0];
    if (!r || r.status !== 'ok' || !r.path) {
      setProblem(r?.message ?? t('scanMode.badFolder'));
      return;
    }
    if (!suggestions.includes(r.path)) setSuggestions([...suggestions, r.path]);
    if (!chosen.includes(r.path)) update([...chosen, r.path]);
    setExtra('');
  };
  const save = async () => {
    setProblem(null);
    try {
      await saveSettings({ mediaRoots: chosen });
      setSaved(true);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  return (
    <SubSection
      testId="scan-media-locations"
      title={t('scanMode.locations')}
      description={t('scanMode.locationsDesc')}
      actions={
        <button className="btn btn-sm" onClick={save} disabled={disabled}>
          {saved ? t('scanMode.saved') : t('scanMode.save')}
        </button>
      }
    >
      <fieldset disabled={disabled} className="flex flex-col gap-2 text-sm">
        <legend className="sr-only">{t('scanMode.locations')}</legend>
        <ul className="grid gap-2 md:grid-cols-2" data-testid="media-locations">
          {suggestions.map((p) => (
            <li key={p}>
              <label className="check-tile">
                <input
                  type="checkbox"
                  checked={chosen.includes(p)}
                  onChange={(e) =>
                    update(e.target.checked ? [...chosen, p] : chosen.filter((x) => x !== p))
                  }
                />
                <code className="truncate" dir="ltr">
                  {dp(p)}
                </code>
              </label>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label htmlFor="new-media-root" className="sr-only">
            {t('scanMode.addLabel')}
          </label>
          <input
            id="new-media-root"
            className="input flex-1"
            dir="ltr"
            placeholder="~/Videos/Archive · /Volumes/Photos"
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
          />
          <button className="btn" type="submit" disabled={!extra.trim()}>
            {t('scanPage.addFolder')}
          </button>
        </form>
        {problem && <Notice tone="warning">{problem}</Notice>}
        {chosen.length === 0 && <p className="muted text-xs">{t('scanMode.noneChosen')}</p>}
      </fieldset>
    </SubSection>
  );
}

function ScanReport({
  go,
  onChooseFolders,
}: {
  go: (p: string) => void;
  onChooseFolders: () => void;
}) {
  const { scan, lateCancel, recommended } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  if (!scan) return null;
  const fig = scanFigures(scan, recommended);
  // Partial by the same rule as the results: failures or skipped locations, not warnings alone.
  const kind = scanOutcome(scan).kind;
  const partial = kind !== 'completed' && kind !== 'empty';
  const permission = scan.warnings.filter((w) => w.code === 'permission-denied');
  const errors = scan.scanners.filter((s) => s.status === 'error');
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Notice tone={partial ? 'warning' : 'success'}>
        {t(partial ? 'scanPage.outcomePartial' : 'scanPage.outcome', {
          status: scanStatusLabel(scan.status),
          duration: duration(scan.durationMs),
          count: fig.recognised.count,
          size: bytes(fig.recognised.bytes),
          reclaimable: bytes(fig.reclaimableBytes),
        })}{' '}
        {partial && <PartialReason scan={scan} />}
      </Notice>
      {(lateCancel === scan.scanId ||
        scan.warnings.some((w) => w.message.startsWith('Cancel arrived after'))) && (
        <Notice tone="info">{t('overview.lateCancel')}</Notice>
      )}
      {permission.length > 0 && (
        <Notice tone="warning">
          {t('scanPage.permission', { count: permission.length })}
          <ul className="muted mt-1 text-xs" dir="ltr">
            {permission.slice(0, 10).map((w, i) => (
              <li key={i}>{dp(w.path)}</li>
            ))}
          </ul>
        </Notice>
      )}
      {errors.length > 0 && (
        <Notice tone="error">
          {t('scanPage.errors')} {errors.map((e) => `${e.name}: ${e.message}`).join('; ')}
        </Notice>
      )}
      <ScanCoverage scan={scan} go={go} onChooseFolders={onChooseFolders} />
      <CoverageDetails scan={scan} />
      <SizeDefinitions />
      <div className="flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: 'var(--hair)' }}>
        <LaunchScope />
        <p className="muted text-xs" data-testid="scan-stats">
          {t('overview.lastScan', { ago: ago(scan.finishedAt) })} · {duration(scan.durationMs)} ·{' '}
          {scanStatusLabel(scan.status)} ·{' '}
          {t('overview.foldersVisited', {
            n: scan.stats.directoriesVisited.toLocaleString('en'),
          })}{' '}
          · {t('nav.projects')}: {scan.projects.length} · {t('overview.candidates')}:{' '}
          {scan.candidates.filter((c) => c.eligible && !c.personalData).length} (
          {t('overview.reportOnlyCount', {
            n: scan.candidates.filter((c) => !c.eligible && !c.personalData).length,
          })}
          )
        </p>
      </div>
      <Disclosure summary={t('scanPage.scannerStatus')} testId="scanner-status">
        <table className="data">
          <caption className="sr-only">{t('scanPage.scannerStatus')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('col.scanner')}</th>
              <th scope="col">{t('col.status')}</th>
              <th scope="col">{t('col.items')}</th>
              <th scope="col">{t('col.note')}</th>
            </tr>
          </thead>
          <tbody>
            {scan.scanners.map((s) => (
              <tr key={s.id}>
                <td>{scannerText({ ...s, description: '', riskPolicy: '' }).name}</td>
                <td>{scanStatusLabel(s.status)}</td>
                <td className="tabular">{s.candidateCount}</td>
                <td className="muted">{s.message ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Disclosure>
    </div>
  );
}

/** Why a scan is partial: failures and by-design skips are counted separately. */
function PartialReason({ scan }: { scan: ScanResult }) {
  const t = useT();
  const o = scanOutcome(scan);
  const parts: string[] = [];
  if (scan.status === 'cancelled') parts.push(t('scan.cov.cancelled'));
  if (o.unreadable) parts.push(t('scan.cov.unreadable', { count: o.unreadable }));
  if (o.scannerErrors) parts.push(t('scan.cov.errors', { count: o.scannerErrors }));
  for (const [reason, n] of Object.entries(o.skipped))
    parts.push(t(`scan.skip.${reason}` as MessageKey, { count: n ?? 0 }));
  return (
    <span data-testid="partial-reason">
      {parts.length
        ? t('scan.partialBecause', { list: parts.join(t('common.listSep')) })
        : t('scan.partialUnknown')}{' '}
      {t('scan.partialTotals')}
    </span>
  );
}
