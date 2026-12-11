import { useEffect, useState } from 'react';
import type { Settings } from '@dsa/contracts';
import { useStore } from '../store';
import { tildify } from '../format';
import { Notice, Section } from '../components/ui';
import { LanguageSwitch, useT } from '../i18n';

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export function SettingsPage() {
  const { settings, scanners, saveSettings, setTheme, session } = useStore();
  const [draft, setDraft] = useState<Settings | null>(settings);
  const [roots, setRoots] = useState('');
  const [excl, setExcl] = useState('');
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const home = session?.homeDir ?? '';
  const t = useT();
  useEffect(() => {
    setDraft(settings);
    setRoots(settings?.scanRoots.map((r) => tildify(r, home)).join('\n') ?? '');
    setExcl(settings?.exclusions.map((r) => tildify(r, home)).join('\n') ?? '');
  }, [settings, home]);
  if (!draft) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });
  const scannerList = (list: typeof scanners) => (
    <ul className="grid gap-2 md:grid-cols-2">
      {list.map((s) => (
        <li
          key={s.id}
          className="rounded-lg border p-3 text-sm"
          style={{ borderColor: 'var(--hair)' }}
        >
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              disabled={!s.supported}
              checked={
                s.optIn
                  ? draft.enabledScanners.includes(s.id)
                  : !draft.disabledScanners.includes(s.id)
              }
              onChange={(e) =>
                s.optIn
                  ? set(
                      'enabledScanners',
                      e.target.checked
                        ? [...draft.enabledScanners, s.id]
                        : draft.enabledScanners.filter((x) => x !== s.id),
                    )
                  : set(
                      'disabledScanners',
                      e.target.checked
                        ? draft.disabledScanners.filter((x) => x !== s.id)
                        : [...draft.disabledScanners, s.id],
                    )
              }
            />
            <span>
              <strong>{s.name}</strong>{' '}
              {s.optIn && <span className="muted">{t('settings.optInOff')}</span>}{' '}
              {!s.supported && <span className="muted">({t('personal.notSupported')})</span>}
              <span className="muted block text-xs">{s.description}</span>
              <span className="muted block text-xs">
                {t('settings.riskPolicy')} {s.riskPolicy}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const { schemaVersion: _s, ...rest } = draft;
          await saveSettings({ ...rest, scanRoots: lines(roots), exclusions: lines(excl) });
          setTheme(draft.theme);
          setStatus({ tone: 'success', text: t('settings.saved') });
        } catch (err) {
          setStatus({ tone: 'error', text: (err as Error).message });
        }
      }}
    >
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
      <Section title={t('settings.language')} description={t('settings.languageDesc')}>
        <div className="max-w-xs">
          <LanguageSwitch />
        </div>
      </Section>
      <Section title={t('scanPage.locations')}>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t('settings.roots')}</span>
            <textarea
              className="input min-h-28 font-mono text-xs"
              dir="ltr"
              value={roots}
              onChange={(e) => setRoots(e.target.value)}
              placeholder="~/Projects"
            />
            <span className="muted text-xs">{t('settings.rootsHint')}</span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t('settings.excluded')}</span>
            <textarea
              className="input min-h-28 font-mono text-xs"
              dir="ltr"
              value={excl}
              onChange={(e) => setExcl(e.target.value)}
              placeholder="~/Projects/archive"
            />
            <span className="muted text-xs">{t('settings.excludedHint')}</span>
          </label>
        </div>
      </Section>
      <Section title={t('settings.devScanners')}>
        {scannerList(scanners.filter((s) => !s.optIn))}
      </Section>
      <Section title={t('settings.personal')} description={t('settings.personalDesc')}>
        {scannerList(scanners.filter((s) => s.optIn))}
      </Section>
      <Section title={t('settings.behaviour')}>
        <div className="grid gap-4 text-sm md:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.riskPreference')}</span>
            <select
              aria-label={t('settings.riskPreference')}
              className="input"
              value={draft.riskPreference}
              onChange={(e) => set('riskPreference', e.target.value as Settings['riskPreference'])}
            >
              <option value="conservative">{t('settings.conservative')}</option>
              <option value="balanced">{t('settings.balanced')}</option>
            </select>
            <span className="muted text-xs">
              {t('settings.appliesTo')} <code dir="ltr">dsa clean</code>
              {t('settings.appliesToEnd')}
            </span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.defaultMode')}</span>
            <select
              aria-label={t('settings.defaultMode')}
              className="input"
              value={draft.defaultCleanupMode}
              onChange={(e) =>
                set('defaultCleanupMode', e.target.value as Settings['defaultCleanupMode'])
              }
            >
              <option value="trash">{t('details.moveToTrash')}</option>
              <option value="permanent">{t('settings.permanentAsks')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.concurrency')}</span>
            <input
              aria-label={t('settings.concurrency')}
              className="input"
              type="number"
              min={1}
              max={32}
              value={draft.concurrency}
              onChange={(e) => set('concurrency', Number(e.target.value))}
            />
            <span className="muted text-xs">{t('settings.concurrencyHint')}</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.theme')}</span>
            <select
              aria-label={t('settings.theme')}
              className="input"
              value={draft.theme}
              onChange={(e) => {
                set('theme', e.target.value as Settings['theme']);
                setTheme(e.target.value as Settings['theme']); // preview immediately
              }}
            >
              <option value="system">{t('settings.system')}</option>
              <option value="light">{t('theme.light')}</option>
              <option value="dark">{t('theme.dark')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.retention')}</span>
            <input
              aria-label={t('settings.retention')}
              className="input"
              type="number"
              min={1}
              max={3650}
              value={draft.historyRetentionDays}
              onChange={(e) => set('historyRetentionDays', Number(e.target.value))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('settings.port')}</span>
            <input
              aria-label={t('settings.port')}
              className="input"
              type="number"
              min={1024}
              max={65535}
              value={draft.port}
              onChange={(e) => set('port', Number(e.target.value))}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.autoOpenBrowser}
              onChange={(e) => set('autoOpenBrowser', e.target.checked)}
            />
            <span className="font-medium">{t('settings.autoOpen')}</span>
          </label>
        </div>
      </Section>
      <Section title={t('settings.scanning')} description={t('settings.scanningDesc')}>
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.autoScanOnLaunch}
              onChange={(e) => set('autoScanOnLaunch', e.target.checked)}
            />
            <span>
              <span className="font-medium">{t('settings.autoScan')}</span>
              <span className="muted block text-xs">{t('settings.autoScanDesc')}</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.recommendSelection}
              onChange={(e) => set('recommendSelection', e.target.checked)}
            />
            <span>
              <span className="font-medium">{t('settings.preselect')}</span>
              <span className="muted block text-xs">{t('settings.preselectDesc')}</span>
            </span>
          </label>
        </div>
      </Section>
      <Section title={t('privacy.label')} description={t('settings.privacyDesc')}>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.privacyMode}
            onChange={(e) => set('privacyMode', e.target.checked)}
          />
          <span>
            <span className="font-medium">{t('settings.privacyMode')}</span>
            <span className="muted block text-xs">{t('settings.privacyModeDesc')}</span>
          </span>
        </label>
      </Section>
      <div>
        <button className="btn btn-primary" type="submit">
          {t('settings.save')}
        </button>
      </div>
    </form>
  );
}
