import { savingsSummary } from '@dsa/contracts/selection';
import { Icon } from './Icon';
import { storageAccounting } from '@dsa/contracts';
import { useRef, useState, useEffect } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useI18n } from '../i18n';
import { bytes } from '../format';
import { afterEmptying, openExplorer } from '../storageModel';

import { Modal } from './ui';

export function TrashCard({ go }: { go: (page: string) => void }) {
  const { session, recommended, disk, scan, report, updateDisk, live, rescan, history, settings } =
    useStore();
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
  const [panel, show] = useState(false);
  const [watch, setWatch] = useState(0);
  const [reading, read] = useState(false);
  const baseline = useRef<number | null>(null);
  const renew = () => {
    read(true);
    refresh((n) => n + 1);
  };
  useEffect(() => {
    const focus = () => {
      renew();
    };
    window.addEventListener('focus', focus);
    const timers = watch ? [3000, 10000, 30000].map((ms) => window.setTimeout(renew, ms)) : [];
    return () => {
      window.removeEventListener('focus', focus);
      timers.forEach(clearTimeout);
    };
  }, [watch]);
  const pending = !session?.presentation && trash?.status === 'measured' && (trash.size ?? 0) > 0;
  const estimate = scan
    ? savingsSummary(scan.candidates, (c) => recommended.has(c.id)).potential
    : null;
  const potential = estimate?.bytes ?? 0;
  useEffect(() => {
    if (!pending) {
      show(false);
      setConfirm(false);
    }
  }, [pending]);
  const now = result?.disk?.freeBytes;
  const delta = now != null && baseline.current != null ? now - baseline.current : null;

  const ar = dir === 'rtl';
  const open = async () => {
    setConfirm(false);
    setBusy(true);
    setError(false);
    try {
      const ok = (await api.afterCleanup('trash')).opened;
      setError(!ok);
      if (ok) {
        setWatch((n) => n + 1);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  if (!scan) return null;
  const coverage = storageAccounting({ ...scan, disk: disk ?? scan.disk });
  const incomplete =
    scan.inventory &&
    !session?.presentation &&
    coverage.discoveryRatio !== null &&
    coverage.coverage !== 'broad';
  if (!pending && !stale && !potential && !estimate?.unknown && !incomplete && !error) return null;
  return (
    <section
      className="card flex flex-wrap items-center gap-3 p-3 text-sm"
      data-testid="trash-card"
    >
      <h2 className="font-semibold">{ar ? 'إجراءات مقترحة' : 'Smart actions'}</h2>
      {incomplete && (
        <button className="btn btn-sm" onClick={() => rescan('disk')}>
          <Icon name="layers" size={16} />
          {ar ? 'استكمال التحليل' : 'Complete analysis'}
        </button>
      )}
      {pending && (
        <button
          className="btn btn-sm"
          style={{ color: 'var(--warning-ink)' }}
          data-testid="trash-review"
          aria-expanded={panel}
          aria-controls="trash-details"
          onClick={() => show(!panel)}
        >
          <Icon name="trash" size={16} />
          {t('guide.review')} · {value(trash?.size)}
        </button>
      )}
      {estimate && (potential > 0 || estimate.unknown > 0) && (
        <button
          className="btn btn-sm"
          style={{ maxWidth: '100%', flexWrap: 'wrap', whiteSpace: 'normal', height: 'auto' }}
          data-testid="kpi-reclaimable"
          onClick={() => openExplorer(go, { scope: 'candidates', opportunities: true })}
        >
          <Icon name="sparkle" size={16} />
          <span>
            {ar ? 'كل الفئات' : 'All categories'} · {t('kpi.savings')}
          </span>
          <span className="t-figure !text-sm">
            {' '}
            {potential ? bytes(potential) : t('common.unknown')}
          </span>
          {estimate.unknown > 0 && potential > 0 && (
            <small>+ {t('selection.unknown', { count: estimate.unknown })}</small>
          )}
        </button>
      )}
      {delta != null && delta !== 0 && (
        <span>
          {t('guide.change')}{' '}
          <bdi>
            {delta > 0 ? '+' : '−'}
            {bytes(Math.abs(delta))}
          </bdi>
        </span>
      )}
      <div id="trash-details" hidden={!panel || !pending} className="w-full space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {t('capacity.now')} <bdi data-testid="capacity.now">{value(now)}</bdi>
          </span>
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
          hidden={!!session?.presentation}
          disabled={reading || result === undefined}
          onClick={() => {
            renew();
          }}
        >
          {t('capacity.refresh')}
        </button>
        {stale && (
          <button className="linklike" disabled={!!live} onClick={() => rescan()}>
            {t('capacity.rescan')}
          </button>
        )}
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
