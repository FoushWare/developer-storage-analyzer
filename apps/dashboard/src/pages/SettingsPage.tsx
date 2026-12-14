import { useEffect, useState } from 'react';
import type { RootCheck, RootCheckResult, Settings } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { tildify } from '../format';
import { Modal, Notice, Section } from '../components/ui';
import { LanguageSwitch, ltr, useT, type MessageKey } from '../i18n';
import { scannerText } from '../i18n/scanners';

const STATUS_KEY: Record<RootCheck['status'], MessageKey> = {
  ok: 'roots.ok',
  missing: 'roots.missing',
  'not-directory': 'roots.notDirectory',
  symlink: 'roots.symlink',
  'permission-denied': 'roots.permissionDenied',
  invalid: 'roots.invalid',
  blocked: 'roots.blocked',
};

function RootCheckList({ check, home }: { check: RootCheckResult; home: string }) {
  const t = useT();
  return (
    <ul
      className="mt-2 flex flex-col gap-1 text-xs"
      aria-label={t('roots.checkLabel')}
      data-testid="root-check"
    >
      {check.roots.map((r, i) => {
        const bad = ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status);
        const warn = r.status !== 'ok' || r.sensitivity !== 'normal' || r.overlap;
        return (
          <li key={`${i}-${r.input}`} className="flex gap-2">
            <span
              aria-hidden="true"
              style={{ color: bad ? 'var(--critical)' : warn ? 'var(--warning)' : 'var(--good)' }}
            >
              {bad ? '✗' : warn ? '!' : '✓'}
            </span>
            <span className="min-w-0">
              <span className="font-mono" dir="ltr">
                {r.path ? tildify(r.path, home) : r.input}
              </span>{' '}
              <span className="muted">· {t(STATUS_KEY[r.status])}</span>
              {r.message && <span className="muted block">{r.message}</span>}
              {r.overlap && (
                <span className="muted block">
                  {r.overlap.kind === 'duplicate'
                    ? t('roots.duplicate')
                    : r.overlap.kind === 'inside'
                      ? t('roots.inside', { path: ltr(tildify(r.overlap.other, home)) })
                      : t('roots.covers', { path: ltr(tildify(r.overlap.other, home)) })}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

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
  const [check, setCheck] = useState<RootCheckResult | null>(null);
  const [consent, setConsent] = useState<{ open: boolean; agreed: boolean }>({
    open: false,
    agreed: false,
  });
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
              <strong>{scannerText(s).name}</strong>{' '}
              {s.optIn && <span className="muted">{t('settings.optInOff')}</span>}{' '}
              {!s.supported && <span className="muted">({t('personal.notSupported')})</span>}
              <span className="muted block text-xs">{scannerText(s).description}</span>
              <span className="muted block text-xs">
                {t('settings.riskPolicy')} {scannerText(s).riskPolicy}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );

  const save = async (confirmRoots: boolean) => {
    try {
      const { schemaVersion: _s, ...rest } = draft;
      await saveSettings(
        { ...rest, scanRoots: lines(roots), exclusions: lines(excl) },
        { confirmRoots },
      );
      setTheme(draft.theme);
      setStatus({ tone: 'success', text: t('settings.saved') });
    } catch (err) {
      setStatus({ tone: 'error', text: (err as Error).message });
    }
  };
  const sensitive = check?.roots.filter(
    (r) => r.sensitivity !== 'normal' && r.path && check.effective.includes(r.path),
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus(null);
        try {
          const c = await api.checkRoots(lines(roots));
          setCheck(c.roots.length ? c : null);
          if (c.hasErrors) {
            setStatus({ tone: 'error', text: t('roots.fixFirst') });
            return;
          }
          if (c.needsConfirmation) {
            setConsent({ open: true, agreed: false });
            return;
          }
          await save(false);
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
            {check && <RootCheckList check={check} home={home} />}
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
          <label className="flex items-start gap-2 ps-6">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.autoScanIncludeMedia}
              disabled={!draft.autoScanOnLaunch}
              onChange={(e) => set('autoScanIncludeMedia', e.target.checked)}
            />
            <span>
              <span className="font-medium">{t('settings.autoScanMedia')}</span>
              <span className="muted block text-xs">{t('settings.autoScanMediaDesc')}</span>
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
      <Modal
        open={consent.open}
        onClose={() => setConsent({ open: false, agreed: false })}
        title={t('roots.consentTitle')}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => setConsent({ open: false, agreed: false })}
              autoFocus
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!consent.agreed}
              onClick={async () => {
                setConsent({ open: false, agreed: false });
                await save(true);
              }}
            >
              {t('roots.saveRoots')}
            </button>
          </>
        }
      >
        <p>{t('roots.consentIntro')}</p>
        <ul className="my-2 list-disc ps-5 font-mono text-xs" dir="ltr">
          {sensitive?.map((r) => (
            <li key={r.path}>{tildify(r.path!, home)}</li>
          ))}
        </ul>
        <p className="text-sm">{t('roots.consentBody')}</p>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={consent.agreed}
            onChange={(e) => setConsent({ open: true, agreed: e.target.checked })}
          />
          {t('roots.consentAgree')}
        </label>
      </Modal>
    </form>
  );
}
