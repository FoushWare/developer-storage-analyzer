import { useCallback, useEffect, useState } from 'react';
import type { StorageAccessStatus } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';
import { Modal } from './ui';
import { Icon } from './Icon';

/** System Settings › Privacy & Security › Full Disk Access (opened only on a click). */
export const FULL_DISK_ACCESS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles';

import { extendedAccessState } from '../extendedAccess';

/** Read-only access status, rechecked on demand. */
export function useStorageAccess() {
  const [status, setStatus] = useState<StorageAccessStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const recheck = useCallback(async () => {
    setChecking(true);
    try {
      setStatus(await api.access());
    } catch {
      /* the control shows "unavailable" */
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    void recheck();
  }, [recheck]);
  return { status, checking, recheck };
}

/** Name of the app macOS asks about, or a generic description when it cannot be told. */
export function hostLabel(status: StorageAccessStatus | null, t: ReturnType<typeof useT>) {
  return status?.host.name ?? t('xa.hostGeneric');
}

/**
 * Extended Storage Access: a compact switch with its state. Turning it on opens a short
 * setup dialog (System Settings opens only when the user clicks it); turning it off
 * explains that macOS keeps the permission until it is removed in System Settings.
 */
export function ExtendedAccessControl({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const { settings, saveSettings, rescan, live } = useStore();
  const { status, checking, recheck } = useStorageAccess();
  const [awaiting, setAwaiting] = useState(false);
  const [setup, setSetup] = useState(false);
  const [turnOff, setTurnOff] = useState(false);
  const [justEnabled, setJustEnabled] = useState(false);
  const enabled = Boolean(settings?.extendedStorageAccess);
  const state = extendedAccessState(status, enabled, awaiting);
  const checked = state === 'on' || state === 'partial';
  const unsupported = status !== null && !status.supported;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${compact ? '' : 'py-1'}`}
      data-testid="extended-access"
      data-state={state}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby="xa-desc"
        className="xa-switch"
        data-on={checked}
        data-pending={state === 'pending' || state === 'partial'}
        disabled={unsupported || !status}
        onClick={() => (enabled ? setTurnOff(true) : setSetup(true))}
        data-testid="extended-access-switch"
      >
        <span className="xa-knob" aria-hidden="true" />
        <span className="sr-only">{t('xa.title')}</span>
      </button>
      {compact ? (
        <span className="text-sm" title={t('xa.desc')}>
          <span aria-hidden="true">{t('xa.title')}</span>
          <span id="xa-desc" className="sr-only">
            {t('xa.desc')}
          </span>
          <span className="muted" data-testid="extended-access-state">
            {' · '}
            {t(`xa.state.${state}` as MessageKey)}
          </span>
        </span>
      ) : (
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium" aria-hidden="true">
            {t('xa.title')}
          </div>
          <div id="xa-desc" className="muted text-xs">
            {t('xa.desc')} ·{' '}
            <span data-testid="extended-access-state">{t(`xa.state.${state}` as MessageKey)}</span>
          </div>
        </div>
      )}
      {!unsupported && !compact && (
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setSetup(true)}
          data-testid="extended-access-details"
        >
          {t('xa.details')}
        </button>
      )}

      <Modal
        open={setup}
        onClose={() => {
          setSetup(false);
          setJustEnabled(false);
        }}
        title={t('xa.title')}
        subtitle={t('xa.optional')}
        testId="extended-access-dialog"
        footer={
          <>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setSetup(false);
                setJustEnabled(false);
              }}
              data-testid="xa-continue"
            >
              {enabled ? t('common.close') : t('xa.continueWithout')}
            </button>
            <button
              className="btn"
              onClick={() => void recheck()}
              disabled={checking}
              data-testid="xa-recheck"
            >
              <Icon name="refresh" size={14} />
              {checking ? t('xa.checking') : t('xa.recheck')}
            </button>
            {status?.access !== 'granted' && (
              <a
                className="btn"
                href={FULL_DISK_ACCESS_URL}
                onClick={() => setAwaiting(true)}
                data-testid="xa-open-settings"
              >
                {t('xa.openSettings')}
              </a>
            )}
            {!enabled && (status?.access === 'granted' || status?.access === 'partial') && (
              <button
                className="btn btn-primary"
                onClick={async () => {
                  await saveSettings({ extendedStorageAccess: true });
                  setAwaiting(false);
                  setJustEnabled(true);
                }}
                data-testid="xa-turn-on"
              >
                {t('xa.turnOn')}
              </button>
            )}
            {enabled && justEnabled && (
              <button
                className="btn btn-primary"
                disabled={Boolean(live)}
                onClick={() => {
                  setSetup(false);
                  setJustEnabled(false);
                  void rescan('full');
                }}
                data-testid="xa-rescan"
              >
                {t('xa.rescan')}
              </button>
            )}
          </>
        }
      >
        <SetupBody status={status} enabled={enabled} justEnabled={justEnabled} />
      </Modal>

      <Modal
        open={turnOff}
        onClose={() => setTurnOff(false)}
        title={t('xa.offTitle')}
        testId="extended-access-off-dialog"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setTurnOff(false)}>
              {t('common.cancel')}
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                await saveSettings({ extendedStorageAccess: false });
                setAwaiting(false);
                setTurnOff(false);
              }}
              data-testid="xa-turn-off"
            >
              {t('xa.turnOff')}
            </button>
          </>
        }
      >
        <p>{t('xa.offBody')}</p>
        <p className="muted mt-2">{t('xa.offMacos', { host: hostLabel(status, t) })}</p>
      </Modal>
    </div>
  );
}

function SetupBody({
  status,
  enabled,
  justEnabled,
}: {
  status: StorageAccessStatus | null;
  enabled: boolean;
  justEnabled: boolean;
}) {
  const t = useT();
  const host = hostLabel(status, t);
  const access = status?.access ?? 'unknown';
  return (
    <div className="flex flex-col gap-3" data-testid="xa-body">
      <div
        className="panel-quiet flex items-center gap-2 px-3 py-2"
        data-testid="xa-check"
        data-access={access}
        role="status"
      >
        <Icon
          name={access === 'granted' ? 'check' : 'info'}
          size={15}
          style={{ color: access === 'granted' ? 'var(--good)' : 'var(--ink-2)' }}
        />
        <span>
          {t(`xa.access.${access}` as MessageKey)}
          {enabled && access !== 'granted' && ` ${t('xa.enabledWaiting')}`}
          {justEnabled && ` ${t('xa.enabledNow')}`}
        </span>
      </div>
      <p>{t('xa.why')}</p>
      <div>
        <p className="font-semibold">{t('xa.benefitsTitle')}</p>
        <ul className="list-disc ps-5">
          <li>{t('xa.benefitTrash')}</li>
          <li>{t('xa.benefitMail')}</li>
          <li>{t('xa.benefitSafari')}</li>
          <li>{t('xa.benefitApps')}</li>
        </ul>
      </div>
      <div data-testid="xa-host" data-confidence={status?.host.confidence ?? 'unknown'}>
        <p className="font-semibold">{t('xa.hostTitle')}</p>
        <p>
          {status?.host.confidence === 'likely'
            ? t('xa.hostLikely', { host })
            : status?.host.confidence === 'uncertain'
              ? t('xa.hostUncertain', {
                  host,
                  alt: status.host.alternatives.join(', ') || '—',
                })
              : t('xa.hostUnknown')}
        </p>
      </div>
      <ol className="list-decimal ps-5">
        <li>{t('xa.step1')}</li>
        <li>{t('xa.step2', { host })}</li>
        <li>{t('xa.step3', { host })}</li>
        <li>{t('xa.step4')}</li>
      </ol>
      <ul className="muted flex flex-col gap-1 text-xs">
        <li>{t('xa.noteOptional')}</li>
        <li>{t('xa.noteNoDelete')}</li>
        <li>{t('xa.noteNoBypass')}</li>
      </ul>
    </div>
  );
}
