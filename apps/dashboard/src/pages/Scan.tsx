import { useEffect, useState } from 'react';
import type { ScanMode } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { DEVELOPER_CATEGORIES, ago, bytes, CATEGORY_LABELS, duration } from '../format';
import { Disclosure, Notice } from '../components/ui';
import { Icon, type IconName } from '../components/Icon';
import { LiveScanPanel } from '../components/LiveScan';
import { useT, type MessageKey } from '../i18n';
import { scanStatusLabel } from '../serverText';
import { scannerText } from '../i18n/scanners';
import { ScanCoverage } from '../components/ScanSummary';
import { CoverageDetails, SizeDefinitions } from '../components/StorageCoverage';
import { LaunchScope } from '../components/LaunchScope';

const MODES: Array<{ id: ScanMode; title: MessageKey; desc: MessageKey; icon: IconName }> = [
  { id: 'full', title: 'scanMode.full', desc: 'scanMode.fullDesc', icon: 'layers' },
  {
    id: 'developer',
    title: 'scanMode.developer',
    desc: 'scanMode.developerDesc',
    icon: 'projects',
  },
  { id: 'media', title: 'scanMode.media', desc: 'scanMode.mediaDesc', icon: 'media' },
  // Advanced and explicit: never the default, never remembered as the next default.
  { id: 'disk', title: 'scanMode.disk', desc: 'scanMode.diskDesc', icon: 'disk' },
];
const MODE_KEY = 'dsa-scan-mode';
const FOCUS_KEY = 'dsa-scan-focus';
/** Every developer category the Scan page offers (Other is always part of an unfiltered scan). */
const PICKABLE = DEVELOPER_CATEGORIES.filter((c) => c !== 'other');

/** The mode asked for by another page (one time), else the last mode used here, else full. */
function initialMode(): ScanMode {
  const handoff = sessionStorage.getItem(MODE_KEY);
  sessionStorage.removeItem(MODE_KEY);
  const v = handoff ?? localStorage.getItem(MODE_KEY);
  if (v === 'disk') return handoff ? 'disk' : 'full';
  return v === 'media' || v === 'developer' ? v : 'full';
}

function Step({
  n,
  title,
  description,
  actions,
  children,
  testId,
}: {
  n: number;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section className="card p-4 md:p-5" aria-label={title} data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <span
          aria-hidden="true"
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
        >
          {n}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="t-section">{title}</h2>
          {description && <p className="muted mt-0.5 text-sm">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Scan({ go }: { go: (p: string) => void }) {
  const { live, startScan, scan, error, settings, scanners } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [newRoot, setNewRoot] = useState('');
  // Every category starts ticked: what is ticked is exactly what runs (#redesign).
  const [cats, setCats] = useState<string[]>(() => [...PICKABLE]);
  const [mode, setMode] = useState<ScanMode>(initialMode);
  const [media, setMedia] = useState<string[] | null>(null);
  const dp = useDisplayPath();
  const t = useT();

  useEffect(() => {
    api.defaultRoots().then((r) => setRoots(r.roots));
  }, [settings]);
  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode]);

  const running = Boolean(live);
  const developer = mode !== 'media';
  const personal = mode !== 'developer';
  // How many enabled scanners each category has (disabled ones are configured in Settings).
  const enabledIn = (c: string) =>
    scanners.filter(
      (s) =>
        s.category === c &&
        s.supported &&
        (s.optIn
          ? (settings?.enabledScanners ?? []).includes(s.id)
          : !(settings?.disabledScanners ?? []).includes(s.id)),
    ).length;
  // A category whose scanners are all off in Settings is shown unticked and disabled, never
  // as selected: ticking it would scan nothing.
  const available = PICKABLE.filter((c) => scanners.length === 0 || enabledIn(c) > 0);
  const effective = cats.filter((c) => (available as readonly string[]).includes(c));
  const allCats = available.every((c) => cats.includes(c));
  const canStart =
    (!developer || (roots.length > 0 && effective.length > 0)) &&
    (!personal || (media?.length ?? 0) > 0);
  const disabledScanners = scanners.filter(
    (s) => !s.optIn && (settings?.disabledScanners ?? []).includes(s.id),
  );
  const start = () =>
    startScan(developer ? roots : [], developer && !allCats ? effective : [], {
      mode,
      mediaRoots: personal ? (media ?? []) : undefined,
    });
  const blocker = !canStart
    ? developer && roots.length === 0
      ? t('scanPage.needFolder')
      : developer && effective.length === 0
        ? t('scanPage.needCategory')
        : t('scanMode.noneChosen')
    : null;

  // "View report" on the Overview opens this page at the report.
  useEffect(() => {
    if (sessionStorage.getItem(FOCUS_KEY) !== 'report') return;
    sessionStorage.removeItem(FOCUS_KEY);
    // After the page change has moved focus to the page and scrolled to the top.
    const id = requestAnimationFrame(() => {
      const el = document.getElementById('scan-report');
      if (!el) return;
      el.scrollIntoView({ block: 'start' });
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);
  const chooseFolders = () => {
    setMode('full');
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Step n={1} title={t('scanMode.title')} description={t('scanMode.desc')}>
            <fieldset disabled={running}>
              <legend className="sr-only">{t('scanMode.title')}</legend>
              <div
                className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"
                role="radiogroup"
                data-testid="scan-modes"
              >
                {MODES.map((m) => (
                  <label key={m.id} className="option-card text-sm" data-selected={mode === m.id}>
                    <span className="flex items-center gap-2 font-semibold">
                      <input
                        type="radio"
                        name="scan-mode"
                        value={m.id}
                        checked={mode === m.id}
                        onChange={() => setMode(m.id)}
                      />
                      <Icon
                        name={m.icon}
                        size={16}
                        className="shrink-0"
                        style={{ color: 'var(--accent)' }}
                      />
                      {t(m.title)}
                      {m.id === 'disk' && (
                        <span className="chip" data-testid="scan-mode-advanced">
                          {t('rescan.advanced')}
                        </span>
                      )}
                    </span>
                    <span className="muted text-xs">{t(m.desc)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {personal && <p className="muted mt-3 text-xs">{t('scanMode.personalRules')}</p>}
          </Step>

          {developer && (
            <Step n={2} title={t('scanPage.locations')} description={t('scanPage.locationsDesc')}>
              <ul className="flex flex-col gap-1.5">
                {roots.map((r) => (
                  <li
                    key={r}
                    className="panel-quiet flex items-center justify-between gap-2 px-3 py-1.5 text-sm"
                  >
                    <Icon name="folder" size={15} className="subtle shrink-0" />
                    <code className="min-w-0 flex-1 truncate" dir="ltr">
                      {dp(r)}
                    </code>
                    <button
                      className="icon-btn"
                      disabled={running}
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
                className="mt-2 flex gap-2"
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
                  className="input flex-1"
                  dir="ltr"
                  placeholder="~/Projects or /Volumes/Work/code"
                  value={newRoot}
                  onChange={(e) => setNewRoot(e.target.value)}
                  disabled={running}
                />
                <button className="btn" type="submit" disabled={running || !newRoot.trim()}>
                  <Icon name="plus" size={14} />
                  {t('scanPage.addFolder')}
                </button>
              </form>
            </Step>
          )}

          {personal && (
            <MediaLocations n={developer ? 3 : 2} disabled={running} onChange={setMedia} />
          )}

          {developer && (
            <Step
              n={personal ? 4 : 3}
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
                    disabled={running || allCats}
                    onClick={() => setCats([...PICKABLE])}
                  >
                    {t('scanPage.selectAll')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={running || effective.length === 0}
                    onClick={() => setCats([])}
                  >
                    {t('scanPage.deselectAll')}
                  </button>
                </div>
              }
            >
              <Disclosure
                summary={t('scanPage.chooseCategories')}
                defaultOpen={!allCats}
                testId="scan-categories-list"
              >
                <fieldset
                  className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
                  disabled={running}
                >
                  <legend className="sr-only">{t('col.category')}</legend>
                  {PICKABLE.map((c) => {
                    const off = !available.includes(c);
                    return (
                      <label key={c} className="check-tile" data-off={off || undefined}>
                        <input
                          type="checkbox"
                          disabled={off || running}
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
              </Disclosure>
              {effective.length === 0 && (
                <p className="mt-2 text-xs" style={{ color: 'var(--warning-ink)' }} role="status">
                  {t('scanPage.needCategory')}
                </p>
              )}
              <Disclosure summary={t('scanPage.advanced')} className="mt-4" testId="scan-advanced">
                <p className="muted text-sm">{t('scanPage.advancedDesc')}</p>
                {disabledScanners.length > 0 ? (
                  <p className="mt-2 text-sm">
                    {t('scanPage.disabledList', {
                      list: disabledScanners
                        .map((s) => scannerText(s).name)
                        .join(t('common.listSep')),
                    })}
                  </p>
                ) : (
                  <p className="mt-2 text-sm">{t('scanPage.allEnabled')}</p>
                )}
                <a
                  className="linklike mt-2 inline-flex items-center gap-1 text-sm"
                  href="#/settings"
                >
                  {t('scanPage.configure')}
                  <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
                </a>
              </Disclosure>
            </Step>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-0">
          {error && <Notice tone="error">{error}</Notice>}
          <section
            className="card flex flex-col gap-3 p-4 md:p-5"
            aria-label={running ? t('scanPage.scanning') : t('scanPage.run')}
          >
            <h2 className="t-section">{running ? t('scanPage.scanning') : t('scanPage.run')}</h2>
            {live ? (
              <LiveScanPanel compact />
            ) : (
              <>
                <ul className="flex flex-col gap-1.5 text-sm" data-testid="scan-plan">
                  <li className="flex items-center gap-2">
                    <Icon
                      name={MODES.find((m) => m.id === mode)!.icon}
                      size={15}
                      className="subtle"
                    />
                    {t(MODES.find((m) => m.id === mode)!.title)}
                  </li>
                  {developer && (
                    <li className="flex items-center gap-2">
                      <Icon name="folder" size={15} className="subtle" />
                      {t('scanPage.planFolders', { count: roots.length })}
                    </li>
                  )}
                  {developer && (
                    <li className="flex items-center gap-2">
                      <Icon name="list" size={15} className="subtle" />
                      {allCats
                        ? t('scanPage.planAllCategories')
                        : t('scanPage.planCategories', { count: effective.length })}
                    </li>
                  )}
                  {personal && (
                    <li className="flex items-center gap-2">
                      <Icon name="media" size={15} className="subtle" />
                      {t('scanPage.planMedia', { count: media?.length ?? 0 })}
                    </li>
                  )}
                </ul>
                <button
                  className="btn btn-primary btn-lg w-full"
                  onClick={start}
                  disabled={!canStart}
                  data-testid="start-scan"
                >
                  <Icon name="scan" size={15} />
                  {t('scanPage.start')}
                </button>
                {blocker && (
                  <p className="text-xs" style={{ color: 'var(--warning-ink)' }}>
                    {blocker}
                  </p>
                )}
                <p className="subtle flex items-center gap-1.5 text-xs">
                  <Icon name="lock" size={13} />
                  {t('scanPage.readOnly')}
                </p>
              </>
            )}
          </section>
        </aside>
      </div>
      {!live && (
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
          {scan ? (
            <ScanReport go={go} onChooseFolders={chooseFolders} />
          ) : (
            <p className="muted text-sm">{t('scanPage.none')}</p>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * Folders the Media & Personal scan may look in. Nothing outside them is read; the home
 * folder itself, Library, the Trash and hidden folders are refused. The list is saved in
 * Settings so the next scan (and the CLI `--mode media`) uses the same folders.
 */
function MediaLocations({
  n,
  disabled,
  onChange,
}: {
  n: number;
  disabled: boolean;
  onChange: (roots: string[]) => void;
}) {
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
    <Step
      n={n}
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
    </Step>
  );
}

function ScanReport({
  go,
  onChooseFolders,
}: {
  go: (p: string) => void;
  onChooseFolders: () => void;
}) {
  const { scan, lateCancel } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  if (!scan) return null;
  const permission = scan.warnings.filter((w) => w.code === 'permission-denied');
  const errors = scan.scanners.filter((s) => s.status === 'error');
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Notice tone={scan.status === 'completed' && !scan.partial ? 'success' : 'warning'}>
        {t(scan.partial ? 'scanPage.outcomePartial' : 'scanPage.outcome', {
          status: scanStatusLabel(scan.status),
          duration: duration(scan.durationMs),
          count: scan.totals.candidateCount,
          size: bytes(scan.totals.allocatedBytes),
          reclaimable: bytes(scan.totals.reclaimableBytes),
        })}{' '}
        {scan.partial &&
          (scan.status === 'cancelled'
            ? t('overview.partialCancelled', { count: scan.warningCount })
            : t('overview.partial', { count: scan.warningCount }))}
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
