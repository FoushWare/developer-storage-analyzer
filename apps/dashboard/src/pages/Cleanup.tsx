import { RevealButton } from '../components/RevealButton';
import { useMemo, useState } from 'react';
import type { CleanupMode, ExecutionReport } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes } from '../format';
import { RecoveryBreakdown } from '../components/Recovery';
import { Empty, Modal, Notice, RiskBadge, Section } from '../components/ui';
import { selectionEstimate } from '@dsa/contracts/selection';
import { OriginBadge, SelectionControls } from '../components/Recommended';
import { currentLocale, intlLocale, useT } from '../i18n';
import { scanStatusLabel } from '../serverText';

/**
 * The word typed to confirm permanent deletion. It is the same in every language (the
 * Arabic UI explains it), so the safety check never depends on the active translation.
 */
const CONFIRM_WORD = 'delete';

export function Cleanup({ go }: { go: (p: string) => void }) {
  const {
    scan,
    selection,
    toggle,
    plan,
    setPlan,
    report,
    setReport,
    session,
    settings,
    applyExecution,
    live,
  } = useStore();
  const [mode, setMode] = useState<CleanupMode>(settings?.defaultCleanupMode ?? 'trash');
  const [ackHigh, setAckHigh] = useState(false);
  const [ackPermanent, setAckPermanent] = useState('');
  const [busy, setBusy] = useState<null | 'plan' | 'dry' | 'run'>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const dp = useDisplayPath();
  const t = useT();
  const selected = useMemo(
    () => scan?.candidates.filter((c) => selection.has(c.id)) ?? [],
    [scan, selection],
  );

  if (!scan)
    return (
      <Empty
        title={t('cleanup.nothingYet')}
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            {t('common.startScan')}
          </button>
        }
      />
    );

  // Nested selections are counted once (the planner also keeps only the outer item).
  const est = selectionEstimate(selected).bytes;
  const high = selected.filter((c) => c.risk === 'high');

  const makePlan = async () => {
    setBusy('plan');
    setError(null);
    setReport(null);
    try {
      setPlan(
        await api.createPlan({
          scanId: scan.scanId,
          candidateIds: selected.map((c) => c.id),
          mode,
        }),
      );
      setAckHigh(false);
      setAckPermanent('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const execute = async (dryRun: boolean) => {
    if (!plan) return;
    setBusy(dryRun ? 'dry' : 'run');
    setError(null);
    try {
      const r = await api.execute({
        planId: plan.planId,
        planHash: plan.hash,
        dryRun,
        acknowledgeHighRisk: ackHigh,
        acknowledgePermanent: ackPermanent.trim().toLowerCase() === CONFIRM_WORD,
      });
      await applyExecution(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  };

  const canRun =
    plan &&
    plan.actions.length > 0 &&
    (!plan.requiresHighRiskAcknowledgement || ackHigh) &&
    (!plan.requiresPermanentAcknowledgement ||
      ackPermanent.trim().toLowerCase() === CONFIRM_WORD) &&
    !live;

  const methodLabel = (method: string, preview: string | undefined, permanent: boolean) =>
    method === 'native' ? (
      <code dir="ltr">{preview}</code>
    ) : permanent ? (
      t('details.deletePermanently')
    ) : (
      t('details.moveToTrash')
    );

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('cleanup.step1')} description={t('cleanup.step1Desc')}>
        <div className="mb-3">
          <SelectionControls candidates={scan?.candidates ?? []} />
        </div>
        {selected.length === 0 ? (
          <p className="muted text-sm">
            {t('cleanup.nothingSelected')}{' '}
            <button className="underline" onClick={() => go('explorer')}>
              {t('nav.explorer')}
            </button>{' '}
            {t('cleanup.or')}{' '}
            <button className="underline" onClick={() => go('projects')}>
              {t('nav.projects')}
            </button>
            {t('cleanup.view')}
          </p>
        ) : (
          <>
            <table className="data tabular">
              <thead>
                <tr>
                  <th scope="col">{t('col.item')}</th>
                  <th scope="col">{t('col.estReclaimable')}</th>
                  <th scope="col">{t('col.risk')}</th>
                  <th scope="col">{t('col.method')}</th>
                  <th scope="col">
                    <span className="sr-only">{t('files.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {selected.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="font-medium">
                        {c.displayName} <OriginBadge id={c.id} />
                      </div>
                      <div className="muted text-xs">{c.path ? dp(c.path) : c.resourceId}</div>
                      <div className="muted text-xs">
                        {t('cleanup.regenerate')} {c.regeneration}
                      </div>
                    </td>
                    <td>{bytes(c.sizes.reclaimableBytes)}</td>
                    <td>
                      <RiskBadge risk={c.risk} />
                    </td>
                    <td className="text-xs">
                      {methodLabel(
                        c.cleanup.method,
                        c.cleanup.native?.preview,
                        mode === 'permanent',
                      )}
                    </td>
                    <td>
                      <span className="flex flex-wrap items-center gap-1">
                        <RevealButton path={c.path} name={c.displayName} compact />
                        <button
                          className="btn"
                          onClick={() => toggle(c.id, false)}
                          aria-label={t('cleanup.deselectAria', { name: c.displayName })}
                        >
                          {t('details.deselect')}
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
              <span>{t('cleanup.totals', { count: selected.length, size: bytes(est) })}</span>
              {high.length > 0 && (
                <span style={{ color: 'var(--critical)' }}>
                  ■ {t('cleanup.highSelected', { count: high.length })}
                </span>
              )}
            </div>
          </>
        )}
      </Section>

      <Section title={t('cleanup.step2')}>
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="sr-only">{t('cleanup.mode')}</legend>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="mode"
              checked={mode === 'trash'}
              onChange={() => {
                setMode('trash');
                setPlan(null);
              }}
              disabled={!session?.trashSupported}
            />
            <span>
              <strong>{t('details.moveToTrash')}</strong> {t('cleanup.trashRecommended')}{' '}
              <span className="muted">{t('cleanup.trashNote')}</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="mode"
              checked={mode === 'permanent'}
              onChange={() => {
                setMode('permanent');
                setPlan(null);
              }}
            />
            <span>
              <strong>{t('details.deletePermanently')}</strong>{' '}
              <span className="muted">{t('cleanup.permanentNote', { word: CONFIRM_WORD })}</span>
            </span>
          </label>
          <p className="muted text-xs">{t('cleanup.toolNote')}</p>
          {mode === 'permanent' && selected.some((c) => c.personalData) && (
            <Notice tone="warning">
              {t('cleanup.personalTrashOnly', {
                count: selected.filter((c) => c.personalData).length,
              })}
            </Notice>
          )}
        </fieldset>
        <button
          className="btn btn-primary mt-3"
          onClick={makePlan}
          disabled={selected.length === 0 || busy !== null || Boolean(live)}
        >
          {busy === 'plan' ? t('cleanup.creatingPlan') : t('cleanup.generatePlan')}
        </button>
      </Section>

      {error && <Notice tone="error">{error}</Notice>}

      {plan && (
        <Section
          title={t('cleanup.step3')}
          description={t('cleanup.planDesc', {
            id: plan.planId,
            time: new Date(plan.expiresAt).toLocaleTimeString(intlLocale(currentLocale())),
          })}
        >
          <ol className="flex flex-col gap-2 text-sm">
            {plan.actions.map((a) => (
              <li
                key={a.actionId}
                className="rounded-lg border p-3"
                style={{ borderColor: 'var(--hair)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{a.displayName}</strong>
                  <span className="flex items-center gap-2">
                    <RiskBadge risk={a.risk} />{' '}
                    <span className="tabular">{bytes(a.estimatedBytes)}</span>
                  </span>
                </div>
                <div className="muted mt-1 text-xs">
                  {methodLabel(a.method, a.native?.preview, a.method === 'delete')}{' '}
                  {a.path && `· ${dp(a.path)}`}
                </div>
                <ul className="mt-1 list-disc ps-5 text-xs">
                  {a.consequences.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {plan.rejected.length > 0 && (
            <Notice tone="warning">
              {t('cleanup.notIncluded')}
              <ul className="list-disc ps-5">
                {plan.rejected.map((r) => (
                  <li key={r.candidateId}>
                    {scan.candidates.find((c) => c.id === r.candidateId)?.displayName ??
                      r.candidateId}
                    : {r.reason}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {plan.warnings.map((w) => (
            <p key={w} className="muted mt-2 text-xs">
              ! {w}
            </p>
          ))}
          <p className="mt-3 text-sm">
            {t('cleanup.estimated')} <strong>{bytes(plan.estimatedBytes)}</strong>
          </p>
          <div className="mt-3 flex flex-col gap-2 text-sm">
            {plan.requiresHighRiskAcknowledgement && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={ackHigh}
                  onChange={(e) => setAckHigh(e.target.checked)}
                />
                <span>{t('cleanup.ackHigh')}</span>
              </label>
            )}
            {plan.requiresPermanentAcknowledgement && (
              <label className="flex flex-col gap-1">
                <span>
                  {t('cleanup.typeBefore')}{' '}
                  <strong dir="ltr" lang="en">
                    {CONFIRM_WORD}
                  </strong>{' '}
                  {t('cleanup.typeAfter')}
                </span>
                <input
                  className="input w-40"
                  dir="ltr"
                  lang="en"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={ackPermanent}
                  onChange={(e) => setAckPermanent(e.target.value)}
                  aria-label={t('cleanup.typeAria', { word: CONFIRM_WORD })}
                />
              </label>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="btn"
              onClick={() => execute(true)}
              disabled={busy !== null || plan.actions.length === 0}
            >
              {busy === 'dry' ? t('cleanup.checking') : t('cleanup.dryRun')}
            </button>
            <button
              className={plan.mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={() => setConfirming(true)}
              disabled={!canRun || busy !== null}
            >
              {plan.mode === 'permanent' ? t('cleanup.deleteEllipsis') : t('cleanup.runEllipsis')}
            </button>
          </div>
        </Section>
      )}

      {report && (
        <Section
          title={
            report.dryRun
              ? t('cleanup.dryRunResult')
              : t('cleanup.result', { status: scanStatusLabel(report.status) })
          }
        >
          <ul className="flex flex-col gap-1 text-sm">
            {report.results.map((r) => (
              <li key={r.actionId} className="flex gap-2">
                <span
                  aria-hidden="true"
                  style={{
                    color:
                      r.status === 'succeeded'
                        ? 'var(--good)'
                        : r.status === 'failed'
                          ? 'var(--critical)'
                          : 'var(--ink-2)',
                  }}
                >
                  {r.status === 'succeeded'
                    ? '✓'
                    : r.status === 'failed'
                      ? '✗'
                      : r.status === 'dry-run'
                        ? '•'
                        : '–'}
                </span>
                <span>
                  <strong>{r.displayName}</strong> — {scanStatusLabel(r.status)}
                  {r.reason && <span className="muted"> ({r.reason})</span>}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            {report.dryRun ? (
              <p className="text-sm">
                {t('cleanup.dryRunSummary', { size: bytes(report.estimatedBytes) })}
              </p>
            ) : (
              <RecoveryBreakdown
                breakdown={report.breakdown}
                measured={report.disk ? report.disk.measuredRecoveredBytes : null}
              />
            )}
          </div>
          {!report.dryRun && <SelectionSync report={report} />}
          <ul className="muted mt-2 list-disc ps-5 text-xs">
            {report.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {!report.dryRun && (
            <button className="btn mt-3" onClick={() => go('scan')}>
              {t('cleanup.rescan')}
            </button>
          )}
        </Section>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('cleanup.confirmTitle')}
        footer={
          <>
            <button className="btn" onClick={() => setConfirming(false)} autoFocus>
              {t('common.cancel')}
            </button>
            <button
              className={plan?.mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={() => execute(false)}
              disabled={busy !== null}
            >
              {busy === 'run'
                ? t('cleanup.working')
                : plan?.mode === 'permanent'
                  ? t('details.deletePermanently')
                  : t('details.moveToTrash')}
            </button>
          </>
        }
      >
        <p>
          {t('cleanup.confirmCount', {
            count: plan?.actions.length ?? 0,
            size: bytes(plan?.estimatedBytes),
          })}{' '}
          {plan?.mode === 'permanent' ? t('cleanup.cannotRestore') : t('cleanup.trashThenEmpty')}
        </p>
        {busy === 'run' && (
          <button className="btn mt-3" onClick={() => api.cancelExecution()}>
            {t('cleanup.stopAfter')}
          </button>
        )}
      </Modal>
    </div>
  );
}

function SelectionSync({ report }: { report: ExecutionReport }) {
  const t = useT();
  const n = (s: string) => report.results.filter((r) => r.status === s).length;
  const cleaned = n('succeeded');
  const remaining = n('failed') + n('skipped') + n('cancelled');
  return (
    <p className="mt-2 text-sm" data-testid="selection-sync">
      {cleaned > 0 && `${t('cleanup.syncCleaned', { count: cleaned })} `}
      {remaining > 0 && t('cleanup.syncRemaining', { count: remaining })}
    </p>
  );
}
