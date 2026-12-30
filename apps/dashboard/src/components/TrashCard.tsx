import { savingsSummary } from '@dsa/contracts/selection';
import { Beacon, useFlight } from './Guide';
import { useRef, useState, useEffect } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useI18n } from '../i18n';
import { bytes } from '../format';
import { afterEmptying, openExplorer } from '../storageModel';

import { Modal } from './ui';

export function TrashCard({ go }: { go: (page: string) => void }) {
  const {
    session,
    recommended,
    selection,
    scan,
    report,
    updateDisk,
    live,
    rescan,
    history,
    settings,
  } = useStore();
  const { t, dir } = useI18n();
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.trashSnapshot>> | null>();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    if (live) setResult(undefined);
    if (!live && !session?.presentation)
      api
        .trashSnapshot()
        .then((r) => {
          if (current) {
            baseline.current ??= r.disk?.freeBytes ?? null;
            read(false);
            setResult(r);
            updateDisk(r.disk);
          }
        })
        .catch(() => {
          if (current) {
            read(false);
            setResult(null);
          }
        });
    return () => {
      current = false;
    };
  }, [
    revision,
    scan?.scanId,
    scan?.candidates.length,
    report,
    live?.scanId,
    session?.presentation,
    settings?.extendedStorageAccess,
    updateDisk,
  ]);

  const stale =
    history?.cleanups.some((c) => c.scanId === scan?.scanId && !c.dryRun && c.succeeded > 0) ||
    (report?.scanId === scan?.scanId &&
      !report?.dryRun &&
      report?.results.some((r) => r.status === 'succeeded'));
  const trash = result?.trash;
  const amount = result ? afterEmptying(result.disk, result.trash) : null;
  const value = (n: number | null | undefined) => (n == null ? '—' : bytes(n));
  const [panel, show] = useState<'auto' | 'manual' | null>(null);
  const [engaged, engage] = useState(false);
  const [waiting, wait] = useState(false);
  const [watch, setWatch] = useState(0);
  const [reading, read] = useState(false);
  const baseline = useRef<number | null>(null);
  const automatic = useRef(true);
  const renew = () => {
    read(true);
    refresh((n) => n + 1);
  };
  useEffect(() => {
    const focus = () => {
      wait(false);
      renew();
    };
    window.addEventListener('focus', focus);
    const timers = watch ? [3000, 10000, 30000].map((ms) => window.setTimeout(renew, ms)) : [];
    return () => {
      window.removeEventListener('focus', focus);
      timers.forEach(clearTimeout);
    };
  }, [watch]);
  const pending = trash?.status === 'measured' && (trash.size ?? 0) > 0;
  const estimate = scan
    ? savingsSummary(scan.candidates, (c) => recommended.has(c.id)).potential
    : null;
  const potential = estimate?.bytes ?? 0;
  const estimateText = estimate?.unknown
    ? (potential ? bytes(potential) + ' + ' : '') + t('common.unknown')
    : bytes(potential);
  useEffect(() => {
    if (trash?.status === 'measured' && !pending) automatic.current = true;
  }, [pending, trash]);
  const flight = useFlight(
    pending,
    potential > 0,
    !!live ||
      !result ||
      reading ||
      busy ||
      confirm ||
      waiting ||
      engaged ||
      panel === 'manual' ||
      [...selection].some((id) => !recommended.has(id)),
    () => {
      if (automatic.current) {
        show('auto');
        automatic.current = false;
      }
    },
  );
  const now = result?.disk?.freeBytes;
  const delta = now != null && baseline.current != null ? now - baseline.current : null;
  if (session?.presentation) return null;
  const ar = dir === 'rtl';
  const hint = (step: number) =>
    flight.active === step && !flight.off && flight.animated && flight.phase === 1
      ? t('guide.mid')
      : step === 1
        ? pending
          ? flight.phase === 2 && flight.active === 1
            ? t('guide.ready')
            : t('guide.review')
          : trash?.status === 'measured'
            ? t('guide.empty')
            : t('trash.title')
        : potential > 0
          ? flight.phase === 2 && flight.active === 2
            ? t('kpi.savingsEstimate')
            : t('guide.candidates')
          : t('kpi.savings');
  const open = async () => {
    setConfirm(false);
    setBusy(true);
    setError(false);
    try {
      const ok = (await api.afterCleanup('trash')).opened;
      setError(!ok);
      if (ok) {
        wait(true);
        setWatch((n) => n + 1);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="card flex min-w-0 flex-col gap-3 p-4"
      data-testid="trash-card"
      aria-labelledby="trash-card-title"
      onFocusCapture={() => engage(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          engage(false);
          renew();
        }
      }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') engage(true);
      }}
      onPointerLeave={() => {
        if (!document.activeElement?.closest('[data-testid="trash-card"]')) engage(false);
      }}
    >
      <div className="flex flex-wrap justify-between gap-2">
        <h2 id="trash-card-title" className="t-section">
          {t('guide.title')}
        </h2>
        <button className="linklike text-xs" onClick={flight.toggle}>
          {flight.off ? t('guide.enable') : t('guide.hide')}
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_2fr_2fr]">
        <div className="my-auto" style={{ color: 'var(--good-ink)' }}>
          <span className="text-xs">{t('capacity.now')}</span>
          <strong className="block text-xl" data-testid="capacity.now">
            {value(now)}
          </strong>
          {delta != null && delta !== 0 && (
            <span className="text-xs">
              {t('guide.change')}{' '}
              <bdi>
                {delta > 0 ? '+' : '−'}
                {bytes(Math.abs(delta))}
              </bdi>
            </span>
          )}
        </div>
        {[1, 2].map((step) => (
          <button
            key={step}
            data-testid={'guide-' + step}
            aria-expanded={step === 1 ? !!panel : undefined}
            aria-controls={step === 1 ? 'trash-details' : undefined}
            className="flex min-w-0 items-center gap-4 rounded-xl p-3 text-start hover:underline"
            style={{
              background: step === 1 ? 'var(--warning-soft)' : 'var(--accent-soft)',
              color: step === 1 ? 'var(--warning-ink)' : 'var(--accent-ink)',
            }}
            onClick={() => {
              if (step === 2) {
                openExplorer(go, { scope: 'candidates', opportunities: true });
                return;
              }
              automatic.current = false;
              show(panel ? null : 'manual');
              if (panel) {
                wait(false);
                renew();
              }
            }}
          >
            <Beacon step={step} flight={flight} />
            <span className="min-w-0 text-xs">
              {step === 1 ? t('capacity.size') : t('kpi.savings')}
              <strong
                className="block text-lg"
                data-testid={step === 1 ? 'capacity.size' : undefined}
              >
                {step === 1 ? value(trash?.size) : estimateText}
              </strong>
              {hint(step)}{' '}
              <span
                aria-hidden="true"
                className="inline-block rtl:rotate-180"
                style={{
                  translate:
                    flight.active === step && flight.animated && flight.phase === 1
                      ? ar
                        ? '-6px'
                        : '6px'
                      : '0',
                  transition: flight.paused ? 'none' : 'translate .5s',
                }}
              >
                {step === 1 && panel ? '▴' : '→'}
              </span>
            </span>
          </button>
        ))}
      </div>
      <div
        id="trash-details"
        hidden={!panel}
        onClickCapture={() => show('manual')}
        className="space-y-2"
      >
        <div className="flex flex-wrap items-center gap-3">
          <strong>
            {t('capacity.future')} <bdi data-testid="capacity.future">{value(amount)}</bdi>
          </strong>
          {session?.platform === 'darwin' && (
            <button className="btn" disabled={busy} onClick={open}>
              {t('guide.preview')}
            </button>
          )}
          {session?.platform === 'darwin' && (
            <button className="btn btn-primary" disabled={busy} onClick={() => setConfirm(true)}>
              {t('capacity.open')}
            </button>
          )}
        </div>
        <p
          className="rounded-lg p-2 text-sm"
          style={{ background: 'var(--warning-soft)', color: 'var(--warning-ink)' }}
        >
          {t('capacity.warning')}
        </p>
        <p className="muted text-xs">
          {result === undefined
            ? t('capacity.loading')
            : amount != null
              ? t('capacity.caveat')
              : trash?.status === 'partial'
                ? t('capacity.partial')
                : trash?.status === 'other-volume'
                  ? t('capacity.other')
                  : session?.platform === 'darwin' &&
                      !settings?.extendedStorageAccess &&
                      trash?.status === 'unavailable'
                    ? t('trash.notMeasured')
                    : t('capacity.unavailable')}
        </p>
      </div>
      {stale && (
        <p className="text-xs muted" data-testid="stale-inventory">
          {t('capacity.stale')}
        </p>
      )}
      {error && <p role="alert">{t('capacity.error')}</p>}
      <div className="flex flex-wrap gap-3 text-sm">
        <button
          className="linklike"
          disabled={result === undefined}
          onClick={() => {
            wait(false);
            renew();
          }}
        >
          {t('capacity.refresh')}
        </button>
        <button className="linklike" disabled={!!live} onClick={() => rescan()}>
          {t('capacity.rescan')}
        </button>
      </div>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('capacity.confirm')}
        footer={
          <>
            <button autoFocus className="btn" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" onClick={open}>
              {t('after.open')}
            </button>
          </>
        }
      >
        {t('capacity.review')}
      </Modal>
    </section>
  );
}
