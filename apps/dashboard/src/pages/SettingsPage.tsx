import { useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { setNavGuard } from '../navGuard';
import type { RootCheck, RootCheckResult, Settings } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { tildify } from '../format';
import { Modal, Notice } from '../components/ui';
import { ExtendedAccessControl } from '../components/ExtendedAccess';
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

const SECTIONS = [
  ['general', 'settings.secGeneral', 'settings'],
  ['appearance', 'settings.secAppearance', 'sun'],
  ['locations', 'scanPage.locations', 'folder'],
  ['scanners', 'settings.devScanners', 'projects'],
  ['media', 'settings.personal', 'media'],
  ['cleanup', 'settings.secCleanup', 'cleanup'],
  ['performance', 'settings.secPerformance', 'cpu'],
  ['privacy', 'settings.secPrivacy', 'shield'],
  ['advanced', 'settings.secAdvanced', 'sliders'],
] as const satisfies ReadonlyArray<readonly [string, MessageKey, IconName]>;

function SetSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={`set-${id}`}
      className="card flex scroll-mt-4 flex-col gap-3 p-4 md:p-5"
      aria-label={title}
      data-section={id}
    >
      <div>
        <h2 className="t-section">{title}</h2>
        {description && <p className="muted mt-0.5 text-sm">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** A labelled switch row (a native checkbox, styled), with an optional explanation. */
function Toggle({
  checked,
  onChange,
  label,
  desc,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  desc?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-3 text-sm ${disabled ? 'opacity-60' : ''}`}>
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="font-medium">{label}</span>
        {desc && <span className="muted block text-xs">{desc}</span>}
      </span>
    </label>
  );
}

export function SettingsPage() {
  const { settings, scanners, saveSettings, setTheme, session } = useStore();
  const [draft, setDraft] = useState<Settings | null>(settings);
  const [roots, setRoots] = useState('');
  const [excl, setExcl] = useState('');
  const [invRoots, setInvRoots] = useState('');
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [check, setCheck] = useState<RootCheckResult | null>(null);
  const [consent, setConsent] = useState<{ open: boolean; agreed: boolean }>({
    open: false,
    agreed: false,
  });
  const home = session?.homeDir ?? '';
  const t = useT();
  const [active, setActive] = useState<string>('general');
  const [leaving, setLeaving] = useState<string | null>(null);
  const initialRoots = settings?.scanRoots.map((r) => tildify(r, home)).join('\n') ?? '';
  const initialExcl = settings?.exclusions.map((r) => tildify(r, home)).join('\n') ?? '';
  const initialInv = settings?.inventoryRoots.map((r) => tildify(r, home)).join('\n') ?? '';
  const dirty =
    Boolean(draft && settings) &&
    (JSON.stringify(draft) !== JSON.stringify(settings) ||
      roots !== initialRoots ||
      excl !== initialExcl ||
      invRoots !== initialInv);
  const discard = () => {
    setDraft(settings);
    setRoots(initialRoots);
    setExcl(initialExcl);
    setInvRoots(initialInv);
    if (settings) setTheme(settings.theme);
    setStatus(null);
  };
  // Unsaved changes: ask before leaving the page or closing the tab.
  useEffect(() => {
    if (!dirty) return;
    setNavGuard((next) => {
      setLeaving(next);
      return false;
    });
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      setNavGuard(null);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);
  // Highlight the section in view.
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('[data-section]')];
    if (!els.length || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive((top.target as HTMLElement).dataset.section!);
      },
      { rootMargin: '0px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [Boolean(draft)]);
  useEffect(() => {
    setDraft(settings);
    setRoots(settings?.scanRoots.map((r) => tildify(r, home)).join('\n') ?? '');
    setExcl(settings?.exclusions.map((r) => tildify(r, home)).join('\n') ?? '');
    setInvRoots(settings?.inventoryRoots.map((r) => tildify(r, home)).join('\n') ?? '');
  }, [settings, home]);
  if (!draft) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });
  const scannerList = (list: typeof scanners) => (
    <ul className="grid gap-2 md:grid-cols-2">
      {list.map((s) => (
        <li key={s.id} className="panel-quiet p-3 text-sm">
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
              <span className="subtle block text-xs">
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
      // Extended Storage Access is saved by its own switch (after the access check).
      const { schemaVersion: _s, extendedStorageAccess: _x, ...rest } = draft;
      await saveSettings(
        {
          ...rest,
          scanRoots: lines(roots),
          exclusions: lines(excl),
          inventoryRoots: lines(invRoots),
        },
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
      className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]"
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
      <nav aria-label={t('settings.sections')} className="lg:sticky lg:top-0">
        <ul className="flex flex-row flex-wrap gap-0.5 lg:flex-col">
          {SECTIONS.map(([id, label, icon]) => (
            <li key={id}>
              <a
                href={`#/settings`}
                className="rail-item"
                aria-current={active === id ? 'true' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  setActive(id);
                  document
                    .getElementById(`set-${id}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                <Icon name={icon} size={15} />
                {t(label)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex min-w-0 flex-col gap-4">
        {status && <Notice tone={status.tone}>{status.text}</Notice>}
        <SetSection id="general" title={t('settings.secGeneral')}>
          <Toggle
            checked={draft.autoScanOnLaunch}
            onChange={(v) => set('autoScanOnLaunch', v)}
            label={t('settings.autoScan')}
            desc={t('settings.autoScanDesc')}
          />
          <Toggle
            checked={draft.recommendSelection}
            onChange={(v) => set('recommendSelection', v)}
            label={t('settings.preselect')}
            desc={t('settings.preselectDesc')}
          />
          <Toggle
            checked={draft.autoOpenBrowser}
            onChange={(v) => set('autoOpenBrowser', v)}
            label={t('settings.autoOpen')}
          />
        </SetSection>

        <SetSection id="appearance" title={t('settings.secAppearance')}>
          <div className="grid gap-4 text-sm md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="font-medium">{t('settings.language')}</span>
              <LanguageSwitch />
              <span className="muted text-xs">{t('settings.languageDesc')}</span>
            </div>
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
          </div>
        </SetSection>

        <SetSection id="locations" title={t('scanPage.locations')}>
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
        </SetSection>

        <SetSection id="scanners" title={t('settings.devScanners')}>
          {scannerList(scanners.filter((s) => !s.optIn))}
        </SetSection>

        <SetSection
          id="media"
          title={t('settings.personal')}
          description={t('settings.personalDesc')}
        >
          <Toggle
            checked={draft.launchScanMode === 'full'}
            disabled={!draft.autoScanOnLaunch}
            onChange={(v) => set('launchScanMode', v ? 'full' : 'developer')}
            label={t('settings.autoScanMedia')}
            desc={t('settings.autoScanMediaDesc')}
          />
          <Toggle
            checked={draft.inventoryIncludeAppContainers}
            onChange={(v) => set('inventoryIncludeAppContainers', v)}
            label={t('settings.appContainers')}
            desc={t('settings.appContainersDesc')}
          />
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t('settings.inventoryRoots')}</span>
            <textarea
              className="input min-h-20 font-mono text-xs"
              dir="ltr"
              value={invRoots}
              onChange={(e) => setInvRoots(e.target.value)}
              placeholder="/Volumes/Projects"
              data-testid="inventory-roots"
            />
            <span className="muted text-xs">{t('settings.inventoryRootsDesc')}</span>
          </label>
          {scannerList(scanners.filter((s) => s.optIn))}
          <a className="linklike inline-flex items-center gap-1 text-sm" href="#/scan">
            {t('settings.mediaLocations')}
            <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
          </a>
          {session?.platform === 'darwin' && (
            <div
              className="flex flex-col gap-1 border-t pt-3"
              style={{ borderColor: 'var(--hair)' }}
              data-testid="settings-extended-access"
            >
              <ExtendedAccessControl />
              <p className="muted text-xs">{t('xa.noteNoBypass')}</p>
            </div>
          )}
        </SetSection>

        <SetSection id="cleanup" title={t('settings.secCleanup')}>
          <div className="grid gap-4 text-sm md:grid-cols-2">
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
              <span className="font-medium">{t('settings.riskPreference')}</span>
              <select
                aria-label={t('settings.riskPreference')}
                className="input"
                value={draft.riskPreference}
                onChange={(e) =>
                  set('riskPreference', e.target.value as Settings['riskPreference'])
                }
              >
                <option value="conservative">{t('settings.conservative')}</option>
                <option value="balanced">{t('settings.balanced')}</option>
              </select>
              <span className="muted text-xs">
                {t('settings.appliesTo')} <code dir="ltr">dsa clean</code>
                {t('settings.appliesToEnd')}
              </span>
            </label>
          </div>
        </SetSection>

        <SetSection id="performance" title={t('settings.secPerformance')}>
          <label className="flex max-w-xs flex-col gap-1 text-sm">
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
        </SetSection>

        <SetSection
          id="privacy"
          title={t('settings.secPrivacy')}
          description={t('settings.privacyDesc')}
        >
          <Toggle
            checked={draft.privacyMode}
            onChange={(v) => set('privacyMode', v)}
            label={t('settings.privacyMode')}
            desc={t('settings.privacyModeDesc')}
          />
          <label className="flex max-w-xs flex-col gap-1 text-sm">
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
          <a className="linklike inline-flex items-center gap-1 text-sm" href="#/history">
            {t('settings.manageHistory')}
            <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
          </a>
        </SetSection>

        <SetSection id="advanced" title={t('settings.secAdvanced')}>
          <label className="flex max-w-xs flex-col gap-1 text-sm">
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
        </SetSection>
        <div
          // Floats over the form only while there is something to save.
          className={`card z-20 flex flex-wrap items-center gap-3 self-end px-4 py-2.5 ${dirty ? 'sticky bottom-3' : ''}`}
          style={{ boxShadow: dirty ? 'var(--shadow-2)' : undefined }}
          data-testid="settings-savebar"
          role="region"
          aria-label={t('settings.save')}
        >
          <span className="flex items-center gap-1.5 text-sm" role="status">
            {dirty ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ background: 'var(--warning)' }}
                />
                {t('settings.unsaved')}
              </>
            ) : (
              <>
                <Icon name="check" size={14} style={{ color: 'var(--good)' }} />
                <span className="muted">{t('settings.allSaved')}</span>
              </>
            )}
          </span>
          <button type="button" className="btn btn-ghost" disabled={!dirty} onClick={discard}>
            {t('settings.discard')}
          </button>
          <button className="btn btn-primary" type="submit">
            {t('settings.save')}
          </button>
        </div>
      </div>
      <Modal
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={t('settings.leaveTitle')}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setLeaving(null)} autoFocus>
              {t('settings.keepEditing')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                const next = leaving;
                setLeaving(null);
                setNavGuard(null);
                if (next) location.hash = `#/${next}`;
              }}
            >
              {t('settings.discardLeave')}
            </button>
          </>
        }
      >
        {t('settings.leaveBody')}
      </Modal>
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
