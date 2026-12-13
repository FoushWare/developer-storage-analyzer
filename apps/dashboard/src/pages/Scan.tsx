import { useEffect, useState } from 'react';
import type { ScanMode } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { DEVELOPER_CATEGORIES, bytes, CATEGORY_LABELS, duration } from '../format';
import { Notice, Section } from '../components/ui';
import { LiveScanPanel } from '../components/LiveScan';
import { useT, type MessageKey } from '../i18n';
import { scanStatusLabel } from '../serverText';
import { scannerText } from '../i18n/scanners';

const MODES: Array<{ id: ScanMode; title: MessageKey; desc: MessageKey; icon: string }> = [
  { id: 'developer', title: 'scanMode.developer', desc: 'scanMode.developerDesc', icon: '⌘' },
  { id: 'media', title: 'scanMode.media', desc: 'scanMode.mediaDesc', icon: '▣' },
  { id: 'full', title: 'scanMode.full', desc: 'scanMode.fullDesc', icon: '◎' },
];
const MODE_KEY = 'dsa-scan-mode';

/** The mode asked for by another page (one time), else the last mode used here. */
function initialMode(): ScanMode {
  const handoff = sessionStorage.getItem(MODE_KEY);
  sessionStorage.removeItem(MODE_KEY);
  const v = handoff ?? localStorage.getItem(MODE_KEY);
  return v === 'media' || v === 'full' ? v : 'developer';
}

export function Scan() {
  const { live, startScan, scan, error, settings } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [newRoot, setNewRoot] = useState('');
  const [cats, setCats] = useState<string[]>([]);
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
  const canStart = (!developer || roots.length > 0) && (!personal || (media?.length ?? 0) > 0);

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('scanMode.title')} description={t('scanMode.desc')}>
        <fieldset disabled={running}>
          <legend className="sr-only">{t('scanMode.title')}</legend>
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" data-testid="scan-modes">
            {MODES.map((m) => (
              <label
                key={m.id}
                className="card flex cursor-pointer flex-col gap-1 p-4 text-sm"
                data-selected={mode === m.id}
                style={
                  mode === m.id
                    ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px var(--accent)' }
                    : undefined
                }
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="scan-mode"
                    value={m.id}
                    checked={mode === m.id}
                    onChange={() => setMode(m.id)}
                  />
                  <span aria-hidden="true">{m.icon}</span>
                  {t(m.title)}
                </span>
                <span className="muted">{t(m.desc)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {personal && <p className="muted mt-3 text-xs">{t('scanMode.personalRules')}</p>}
      </Section>

      {personal && <MediaLocations disabled={running} onChange={setMedia} />}

      {developer && (
        <Section title={t('scanPage.locations')} description={t('scanPage.locationsDesc')}>
          <ul className="flex flex-col gap-2">
            {roots.map((r) => (
              <li
                key={r}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--hair)' }}
              >
                <code className="truncate" dir="ltr">
                  {dp(r)}
                </code>
                <button
                  className="btn"
                  disabled={running}
                  onClick={() => setRoots(roots.filter((x) => x !== r))}
                  aria-label={t('scanPage.removeAria', { path: dp(r) })}
                >
                  {t('common.remove')}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mt-3 flex gap-2"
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
              {t('scanPage.addFolder')}
            </button>
          </form>
        </Section>
      )}

      {developer && (
        <Section title={t('scanPage.categories')} description={t('scanPage.categoriesDesc')}>
          <fieldset
            className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3 lg:grid-cols-5"
            disabled={running}
          >
            <legend className="sr-only">{t('col.category')}</legend>
            {DEVELOPER_CATEGORIES.filter((c) => c !== 'other').map((c) => (
              <label key={c} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cats.includes(c)}
                  onChange={(e) =>
                    setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))
                  }
                />
                {CATEGORY_LABELS[c]}
              </label>
            ))}
          </fieldset>
        </Section>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <Section
        title={running ? t('scanPage.scanning') : t('scanPage.run')}
        description={t('scanPage.readOnly')}
        actions={
          running ? null : (
            <button
              className="btn btn-primary"
              onClick={() =>
                startScan(developer ? roots : [], developer ? cats : [], {
                  mode,
                  mediaRoots: personal ? (media ?? []) : undefined,
                })
              }
              disabled={!canStart}
              data-testid="start-scan"
            >
              {t('scanPage.start')}
            </button>
          )
        }
      >
        {live ? (
          <LiveScanPanel />
        ) : scan ? (
          <ScanOutcome />
        ) : (
          <p className="muted text-sm">{t('scanPage.none')}</p>
        )}
      </Section>
    </div>
  );
}

/**
 * Folders the Media & Personal scan may look in. Nothing outside them is read; the home
 * folder itself, Library, the Trash and hidden folders are refused. The list is saved in
 * Settings so the next scan (and the CLI `--mode media`) uses the same folders.
 */
function MediaLocations({
  disabled,
  onChange,
}: {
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
    <Section
      title={t('scanMode.locations')}
      description={t('scanMode.locationsDesc')}
      actions={
        <button className="btn" onClick={save} disabled={disabled}>
          {saved ? t('scanMode.saved') : t('scanMode.save')}
        </button>
      }
    >
      <fieldset disabled={disabled} className="flex flex-col gap-2 text-sm">
        <legend className="sr-only">{t('scanMode.locations')}</legend>
        <ul className="grid gap-2 md:grid-cols-2" data-testid="media-locations">
          {suggestions.map((p) => (
            <li key={p}>
              <label
                className="flex items-center gap-2 rounded-lg border px-3 py-2"
                style={{ borderColor: 'var(--hair)' }}
              >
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
            placeholder="~/Videos/Archive or /Volumes/Photos"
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
    </Section>
  );
}

function ScanOutcome() {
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
        })}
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
    </div>
  );
}
