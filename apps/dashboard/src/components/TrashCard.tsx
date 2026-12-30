import { useState, useEffect } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useT } from '../i18n';
import { bytes } from '../format';
import { afterEmptying } from '../storageModel';
import { Icon } from './Icon';
import { Modal } from './ui';

export function TrashCard() {
  const { session, scan, report, updateDisk, live, rescan, history, settings } = useStore();
  const t = useT();
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.trashSnapshot>> | null>();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    setResult(undefined);
    if (!live && !session?.presentation)
      api
        .trashSnapshot()
        .then((r) => {
          if (current) {
            setResult(r);
            updateDisk(r.disk);
          }
        })
        .catch(() => {
          if (current) setResult(null);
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
  if (session?.presentation) return null;
  const stale =
    history?.cleanups.some((c) => c.scanId === scan?.scanId && !c.dryRun && c.succeeded > 0) ||
    (report?.scanId === scan?.scanId &&
      !report?.dryRun &&
      report?.results.some((r) => r.status === 'succeeded'));
  const trash = result?.trash;
  const amount = result ? afterEmptying(result.disk, result.trash) : null;
  const value = (n: number | null | undefined) => (n == null ? '—' : bytes(n));
  const open = async () => {
    setConfirm(false);
    setBusy(true);
    setError(false);
    try {
      setError(!(await api.afterCleanup('trash')).opened);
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
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="t-section flex items-center gap-3" id="trash-card-title">
          <span
            className="grid h-11 w-11 place-items-center rounded-xl"
            style={{ background: 'var(--warning-soft)', color: 'var(--warning-ink)' }}
          >
            <Icon name="trash" size={24} />
          </span>
          {t('trash.title')}
        </h2>
        {session?.platform === 'darwin' && (
          <button className="btn btn-primary" disabled={busy} onClick={() => setConfirm(true)}>
            {t('capacity.open')}
          </button>
        )}
      </div>
      <dl className="grid gap-3 sm:grid-cols-3" aria-live="polite" aria-busy={result === undefined}>
        {(
          [
            ['capacity.now', result?.disk?.freeBytes],
            ['capacity.size', trash?.size],
            ['capacity.future', amount],
          ] as const
        ).map(([key, n]) => (
          <div key={key}>
            <dt className="muted text-xs">{t(key)}</dt>
            <dd className="t-figure text-xl" data-testid={key}>
              {value(n)}
            </dd>
          </div>
        ))}
      </dl>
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
          onClick={() => refresh((n) => n + 1)}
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
