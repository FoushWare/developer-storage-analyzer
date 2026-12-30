import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Candidate, CleanupMode, CleanupPlan, RiskLevel } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, RISKS } from '../format';
import { ProgressBar, Modal, Notice, RiskBadge } from './ui';
import { RestartNotice } from './RestartNotice';
import { useT } from '../i18n';
import { mediaKindLabel } from './mediaLabels';

/**
 * The word typed to confirm permanent deletion. It is the same in every language (the
 * Arabic UI explains it), so the safety check never depends on the active translation.
 * Shown as DELETE; any letter case is accepted, exactly like the 0.3.0 inline field.
 */
const CONFIRM_WORD = 'delete';

/**
 * Cleanup review and confirmation dialog (#103). Opened from the selection bar or the
 * Cleanup page. It asks the server for an immutable plan of the current selection (the
 * server re-validates every item and rejects what it may not touch), shows what will
 * happen, and runs the plan only after an explicit confirmation. Switching the method
 * makes a new plan. Nothing here weakens the plan hash, approval flags or execution-time
 * revalidation: the server still checks all of them.
 */
export function CleanupReview() {
  const {
    scan,
    selection,
    session,
    settings,
    live,
    reviewOpen,
    closeReview,
    applyExecution,
    setPlan: setStorePlan,
  } = useStore();
  const t = useT();
  const dp = useDisplayPath();
  const descId = useId();
  const [mode, setMode] = useState<CleanupMode>('trash');

  const [restart, setRestart] = useState<{ trash: boolean; size: number } | null>(null);
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ackHigh, setAckHigh] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<null | 'plan' | 'dry' | 'run'>(null);
  /** Estimate from the last dry run of this plan, shown in the dialog (nothing changed). */
  const [dry, setDry] = useState<number | null>(null);
  // A ref, not state: two quick clicks must never send two executions.
  const submitting = useRef(false);

  const selected = useMemo(
    () => scan?.candidates.filter((c) => selection.has(c.id)) ?? [],
    [scan, selection],
  );
  const byId = useMemo(() => new Map(selected.map((c) => [c.id, c])), [selected]);
  const ids = selected.map((c) => c.id).join(',');

  // Reset when opened; the default method follows Settings (Trash unless changed there).
  useEffect(() => {
    if (!reviewOpen) return;
    setMode(
      session?.trashSupported === false ? 'permanent' : (settings?.defaultCleanupMode ?? 'trash'),
    );
    setAckHigh(false);
    setTyped('');
    setError(null);
    setDry(null);
  }, [reviewOpen]);

  // A fresh plan for the current selection and method.
  useEffect(() => {
    if (!reviewOpen || !scan || selected.length === 0) {
      setPlan(null);
      return;
    }
    let stale = false;
    setBusy('plan');
    setError(null);
    setPlan(null);
    setDry(null);
    api
      .createPlan({ scanId: scan.scanId, candidateIds: selected.map((c) => c.id), mode })
      .then((p) => {
        if (stale) return;
        setPlan(p);
        setStorePlan(p);
        setAckHigh(false);
        setTyped('');
      })
      .catch((e) => !stale && setError((e as Error).message))
      .finally(() => !stale && setBusy(null));
    return () => {
      stale = true;
    };
  }, [reviewOpen, scan?.scanId, ids, mode]);

  const permanent = plan?.mode === 'permanent';
  const typedOk = typed.trim().toLowerCase() === CONFIRM_WORD;
  const ready =
    Boolean(plan) &&
    plan!.actions.length > 0 &&
    (!plan!.requiresHighRiskAcknowledgement || ackHigh) &&
    (!plan!.requiresPermanentAcknowledgement || typedOk) &&
    !live &&
    busy === null;

  const [finished, setFinished] = useState(0);
  const [stopping, setStopping] = useState(false);
  const run = async (dryRun: boolean) => {
    if (!plan || submitting.current) return;
    submitting.current = true;
    setBusy(dryRun ? 'dry' : 'run');
    setFinished(0);
    setStopping(false);
    let execution: string | undefined;
    const completed = new Set<string>();
    const progress = (event: Event) => {
      const e = (event as CustomEvent<import('@dsa/contracts').CleanupEvent>).detail;
      if (e.type === 'execution-started' && e.planId === plan.planId) execution = e.executionId;
      if (e.type === 'action-finished' && execution && e.executionId === execution) {
        completed.add(e.result.actionId);
        setFinished(completed.size);
      }
    };
    window.addEventListener('dsa-cleanup', progress);
    setError(null);
    try {
      const r = await api.execute({
        planId: plan.planId,
        planHash: plan.hash,
        dryRun,
        acknowledgeHighRisk: ackHigh,
        acknowledgePermanent: typedOk,
      });
      await applyExecution(r);
      if (dryRun) setDry(r.estimatedBytes);
      else {
        closeReview();
        location.hash = '#/cleanup';

        const done = r.results.filter((x) => x.status === 'succeeded');
        if (done.length > 0)
          setRestart({
            trash: done.some((x) => x.method === 'trash'),
            size: r.breakdown.movedToTrashBytes,
          });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      window.removeEventListener('dsa-cleanup', progress);
      submitting.current = false;
      setBusy(null);
    }
  };

  const actions = plan?.actions ?? [];
  const categories = [...new Set(actions.map((a) => a.category))];
  const risks = RISKS.map((r) => ({ r, n: actions.filter((a) => a.risk === r).length })).filter(
    (x) => x.n > 0,
  );
  const personal = selected.filter((c) => c.personalData).length;
  const trashOk = session?.trashSupported !== false;

  return (
    <>
      <RestartNotice
        open={restart !== null}
        onClose={() => setRestart(null)}
        movedToTrash={restart?.trash ?? false}
        trashBytes={restart?.size}
      />
      <Modal
        open={reviewOpen}
        onClose={() => {
          if (busy !== 'run') closeReview();
        }}
        locked={busy === 'run'}
        title={permanent ? t('review.titlePermanent') : t('review.title')}
        describedBy={descId}
        wide
        testId="cleanup-review"
        footer={
          <>
            {busy === 'run' ? (
              <button
                className="btn"
                disabled={stopping}
                onClick={async () => {
                  setStopping(true);
                  try {
                    await api.cancelExecution();
                  } catch {
                    setStopping(false);
                  }
                }}
              >
                {t('cleanup.stopAfter')}
              </button>
            ) : (
              <button className="btn" onClick={closeReview}>
                {t('common.cancel')}
              </button>
            )}
            <button
              className="btn"
              onClick={() => run(true)}
              disabled={!plan || actions.length === 0 || busy !== null}
            >
              {busy === 'dry' ? t('cleanup.checking') : t('review.dryRun')}
            </button>
            <button
              className={permanent ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={() => run(false)}
              disabled={!ready}
              aria-describedby={descId}
              data-testid="review-confirm"
            >
              {busy === 'run'
                ? t('cleanup.working')
                : permanent
                  ? t('review.confirmPermanent', { count: actions.length })
                  : t('review.confirmTrash', { count: actions.length })}
            </button>
          </>
        }
      >
        {busy === 'run' || busy === 'dry' ? (
          <div className="flex flex-col gap-4 py-6" data-testid="cleanup-progress">
            <div id={descId} role="status" className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-6 w-6 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"
              />
              {stopping
                ? t('after.stop')
                : busy === 'dry'
                  ? t('cleanup.checking')
                  : t('after.progress', { done: finished, total: actions.length })}
            </div>
            <ProgressBar
              label={busy === 'dry' ? t('cleanup.checking') : t('cleanup.working')}
              indeterminate={!finished || finished === actions.length}
              value={Math.floor((100 * finished) / Math.max(1, actions.length))}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p id={descId} className="text-sm">
              {plan
                ? t('review.summary', {
                    count: actions.length,
                    size: bytes(plan.estimatedBytes),
                  })
                : busy === 'plan'
                  ? t('review.preparing')
                  : t('review.nothing')}{' '}
              {plan && (permanent ? t('cleanup.cannotRestore') : t('cleanup.trashThenEmpty'))}
            </p>

            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="review-figures">
              <Figure label={t('review.items')} value={String(actions.length)} />
              <Figure label={t('review.estimate')} value={bytes(plan?.estimatedBytes ?? null)} />
              <Figure
                label={t('review.categories')}
                value={String(categories.length)}
                hint={categories.map((c) => CATEGORY_LABELS[c]).join(t('common.listSep'))}
              />
              <Figure
                label={t('review.method')}
                value={permanent ? t('details.deletePermanently') : t('details.moveToTrash')}
              />
            </dl>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold">{t('review.howTitle')}</legend>
              <label
                className="flex items-start gap-2 rounded-lg border p-3"
                style={{ borderColor: mode === 'trash' ? 'var(--accent)' : 'var(--hair)' }}
              >
                <input
                  type="radio"
                  name="review-mode"
                  checked={mode === 'trash'}
                  disabled={!trashOk || busy !== null}
                  onChange={() => setMode('trash')}
                />
                <span>
                  <strong>{t('details.moveToTrash')}</strong>{' '}
                  <span className="chip chip-rec">{t('review.recommended')}</span>
                  <span className="muted mt-0.5 block text-xs">{t('review.trashExplain')}</span>
                </span>
              </label>
              <label
                className="flex items-start gap-2 rounded-lg border p-3"
                style={{ borderColor: mode === 'permanent' ? 'var(--critical)' : 'var(--hair)' }}
              >
                <input
                  type="radio"
                  name="review-mode"
                  checked={mode === 'permanent'}
                  disabled={busy !== null}
                  onChange={() => setMode('permanent')}
                />
                <span>
                  <strong>{t('details.deletePermanently')}</strong>
                  <span className="muted mt-0.5 block text-xs">{t('review.permanentExplain')}</span>
                </span>
              </label>
              <p className="muted text-xs">{t('cleanup.toolNote')}</p>
            </fieldset>

            {risks.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold">{t('review.riskTitle')}</h3>
                <ul className="flex flex-wrap gap-2" data-testid="review-risks">
                  {risks.map(({ r, n }) => (
                    <li key={r} className="flex items-center gap-1 text-sm">
                      <RiskBadge risk={r as RiskLevel} /> <span className="tabular">×{n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {mode === 'permanent' && personal > 0 && (
              <Notice tone="warning">{t('cleanup.personalTrashOnly', { count: personal })}</Notice>
            )}
            {plan && plan.rejected.length > 0 && (
              <Notice tone="warning">
                {t('cleanup.notIncluded')}
                <ul className="list-disc ps-5">
                  {plan.rejected.map((r) => (
                    <li key={r.candidateId}>
                      {byId.get(r.candidateId)?.displayName ?? r.candidateId}: {r.reason}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {plan?.warnings.map((w) => (
              <Notice key={w} tone="info">
                {w}
              </Notice>
            ))}
            {error && <Notice tone="error">{error}</Notice>}
            {dry !== null && (
              <div role="status" data-testid="review-dry-run">
                <Notice tone="success">
                  <strong>{t('cleanup.dryRunResult')}</strong>{' '}
                  {t('cleanup.dryRunSummary', { size: bytes(dry) })}
                </Notice>
              </div>
            )}
            {live && <Notice tone="warning">{t('review.scanRunning')}</Notice>}

            {actions.length > 0 && (
              <details className="rounded-lg border" style={{ borderColor: 'var(--hair)' }}>
                <summary className="cursor-pointer p-3 text-sm font-semibold">
                  {t('review.itemList', { count: actions.length })}
                </summary>
                <ul
                  className="flex max-h-72 flex-col overflow-auto border-t text-sm"
                  style={{ borderColor: 'var(--hair)' }}
                >
                  {actions.map((a) => {
                    const c: Candidate | undefined = byId.get(a.candidateId);
                    return (
                      <li
                        key={a.actionId}
                        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
                        style={{ borderColor: 'var(--hair)' }}
                      >
                        <span className="min-w-0">
                          <span className="font-medium">{a.displayName}</span>
                          <span className="muted block truncate text-xs" dir="ltr">
                            {a.path ? dp(a.path) : a.native?.preview}
                          </span>
                          <span className="muted text-xs">
                            {c?.media ? mediaKindLabel(c.media.kind) : CATEGORY_LABELS[a.category]}{' '}
                            ·{' '}
                            {a.method === 'native'
                              ? a.native?.preview
                              : a.method === 'delete'
                                ? t('details.deletePermanently')
                                : t('details.moveToTrash')}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <RiskBadge risk={a.risk} />
                          <span className="tabular">{bytes(a.estimatedBytes)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}

            {plan?.requiresHighRiskAcknowledgement && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={ackHigh}
                  onChange={(e) => setAckHigh(e.target.checked)}
                  disabled={busy !== null}
                />
                <span>{t('cleanup.ackHigh')}</span>
              </label>
            )}

            {plan?.requiresPermanentAcknowledgement && (
              <div
                className="rounded-lg border p-3"
                style={{ borderColor: 'var(--critical)' }}
                data-testid="permanent-confirm"
              >
                <p className="mb-2 text-sm font-semibold" style={{ color: 'var(--critical)' }}>
                  {t('review.irreversible')}
                </p>
                <label className="flex flex-col gap-1 text-sm">
                  <span>
                    {t('cleanup.typeBefore')}{' '}
                    <strong dir="ltr" lang="en">
                      {CONFIRM_WORD.toUpperCase()}
                    </strong>{' '}
                    {t('cleanup.typeAfter')}
                  </span>
                  <input
                    className="input w-48"
                    dir="ltr"
                    lang="en"
                    autoCapitalize="off"
                    autoComplete="off"
                    spellCheck={false}
                    value={typed}
                    disabled={busy !== null}
                    onChange={(e) => setTyped(e.target.value)}
                    aria-label={t('cleanup.typeAria', { word: CONFIRM_WORD.toUpperCase() })}
                    aria-invalid={typed.length > 0 && !typedOk}
                  />
                </label>
              </div>
            )}
          </div>
        )}{' '}
      </Modal>
    </>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg p-3" style={{ background: 'var(--surface-2)' }}>
      <dt className="muted text-xs font-medium uppercase tracking-wide">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold" title={hint}>
        {value}
      </dd>
      {hint && <dd className="muted truncate text-xs">{hint}</dd>}
    </div>
  );
}
