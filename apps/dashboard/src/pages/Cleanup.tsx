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
  const selected = useMemo(
    () => scan?.candidates.filter((c) => selection.has(c.id)) ?? [],
    [scan, selection],
  );

  if (!scan)
    return (
      <Empty
        title="Nothing to clean yet"
        action={
          <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
            Start a scan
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
        acknowledgePermanent: ackPermanent.trim().toLowerCase() === 'delete',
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
    (!plan.requiresPermanentAcknowledgement || ackPermanent.trim().toLowerCase() === 'delete') &&
    !live;

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="1. Review selection"
        description="Deselect anything you want to keep. Only verified low-risk items are ever preselected (★ Recommended); items you added yourself are marked ✓."
      >
        <div className="mb-3">
          <SelectionControls candidates={scan?.candidates ?? []} />
        </div>
        {selected.length === 0 ? (
          <p className="muted text-sm">
            Nothing selected. Choose items in the{' '}
            <button className="underline" onClick={() => go('explorer')}>
              Explorer
            </button>{' '}
            or{' '}
            <button className="underline" onClick={() => go('projects')}>
              Projects
            </button>{' '}
            view.
          </p>
        ) : (
          <>
            <table className="data tabular">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Est. reclaimable</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Method</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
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
                      <div className="muted text-xs">Regenerate: {c.regeneration}</div>
                    </td>
                    <td>{bytes(c.sizes.reclaimableBytes)}</td>
                    <td>
                      <RiskBadge risk={c.risk} />
                    </td>
                    <td className="text-xs">
                      {c.cleanup.method === 'native' ? (
                        <code>{c.cleanup.native?.preview}</code>
                      ) : mode === 'permanent' ? (
                        'Delete permanently'
                      ) : (
                        'Move to Trash'
                      )}
                    </td>
                    <td>
                      <span className="flex flex-wrap items-center gap-1">
                        <RevealButton path={c.path} name={c.displayName} compact />
                        <button
                          className="btn"
                          onClick={() => toggle(c.id, false)}
                          aria-label={`Deselect ${c.displayName}`}
                        >
                          Deselect
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
              <span>
                <strong>{selected.length}</strong> items · estimated <strong>{bytes(est)}</strong>
              </span>
              {high.length > 0 && (
                <span style={{ color: 'var(--critical)' }}>
                  ■ {high.length} high-risk item(s) selected
                </span>
              )}
            </div>
          </>
        )}
      </Section>

      <Section title="2. Choose how to remove">
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="sr-only">Cleanup mode</legend>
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
              <strong>Move to Trash</strong> (recommended, recoverable).{' '}
              <span className="muted">
                Space is only released after you empty the Trash yourself — this tool never empties
                it.
              </span>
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
              <strong>Delete permanently</strong>{' '}
              <span className="muted">
                Frees space immediately. Cannot be undone; requires typing “delete”.
              </span>
            </span>
          </label>
          <p className="muted text-xs">
            Tool-managed storage (npm, Docker, Homebrew, …) always uses the tool’s own cleanup
            command, which cannot be undone.
          </p>
          {mode === 'permanent' && selected.some((c) => c.personalData) && (
            <Notice tone="warning">
              {selected.filter((c) => c.personalData).length} personal item(s) in your selection can
              only be moved to the Trash. They will be left out of a permanent-deletion plan.
            </Notice>
          )}
        </fieldset>
        <button
          className="btn btn-primary mt-3"
          onClick={makePlan}
          disabled={selected.length === 0 || busy !== null || Boolean(live)}
        >
          {busy === 'plan' ? 'Creating plan…' : 'Generate cleanup plan'}
        </button>
      </Section>

      {error && <Notice tone="error">{error}</Notice>}

      {plan && (
        <Section
          title="3. Review plan"
          description={`Plan ${plan.planId} · expires ${new Date(plan.expiresAt).toLocaleTimeString()} · every item is re-checked right before it is touched.`}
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
                  {a.method === 'native' ? (
                    <code>{a.native?.preview}</code>
                  ) : a.method === 'delete' ? (
                    'Delete permanently'
                  ) : (
                    'Move to Trash'
                  )}{' '}
                  {a.path && `· ${dp(a.path)}`}
                </div>
                <ul className="mt-1 list-disc pl-5 text-xs">
                  {a.consequences.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {plan.rejected.length > 0 && (
            <Notice tone="warning">
              Not included:
              <ul className="list-disc pl-5">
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
            Estimated reclaimable: <strong>{bytes(plan.estimatedBytes)}</strong>
          </p>
          <div className="mt-3 flex flex-col gap-2 text-sm">
            {plan.requiresHighRiskAcknowledgement && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={ackHigh}
                  onChange={(e) => setAckHigh(e.target.checked)}
                />
                <span>
                  I understand this plan includes high-risk items that may be slow or impossible to
                  regenerate.
                </span>
              </label>
            )}
            {plan.requiresPermanentAcknowledgement && (
              <label className="flex flex-col gap-1">
                <span>
                  Type <strong>delete</strong> to confirm permanent deletion:
                </span>
                <input
                  className="input w-40"
                  value={ackPermanent}
                  onChange={(e) => setAckPermanent(e.target.value)}
                  aria-label="Type delete to confirm"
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
              {busy === 'dry' ? 'Checking…' : 'Dry run'}
            </button>
            <button
              className={plan.mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={() => setConfirming(true)}
              disabled={!canRun || busy !== null}
            >
              {plan.mode === 'permanent' ? 'Delete permanently…' : 'Run cleanup…'}
            </button>
          </div>
        </Section>
      )}

      {report && (
        <Section
          title={
            report.dryRun ? 'Dry run result — nothing was changed' : `4. Result: ${report.status}`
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
                  <strong>{r.displayName}</strong> — {r.status}
                  {r.reason && <span className="muted"> ({r.reason})</span>}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            {report.dryRun ? (
              <p className="text-sm">
                Dry run: nothing changed. The plan would affect an estimated{' '}
                {bytes(report.estimatedBytes)}.
              </p>
            ) : (
              <RecoveryBreakdown
                breakdown={report.breakdown}
                measured={report.disk ? report.disk.measuredRecoveredBytes : null}
              />
            )}
          </div>
          {!report.dryRun && <SelectionSync report={report} />}
          <ul className="muted mt-2 list-disc pl-5 text-xs">
            {report.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {!report.dryRun && (
            <button className="btn mt-3" onClick={() => go('scan')}>
              Rescan to refresh results
            </button>
          )}
        </Section>
      )}

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Confirm cleanup"
        footer={
          <>
            <button className="btn" onClick={() => setConfirming(false)} autoFocus>
              Cancel
            </button>
            <button
              className={plan?.mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
              onClick={() => execute(false)}
              disabled={busy !== null}
            >
              {busy === 'run'
                ? 'Working…'
                : plan?.mode === 'permanent'
                  ? 'Delete permanently'
                  : 'Move to Trash'}
            </button>
          </>
        }
      >
        <p>
          {plan?.actions.length} action(s), estimated {bytes(plan?.estimatedBytes)}.{' '}
          {plan?.mode === 'permanent'
            ? 'Deleted items cannot be restored.'
            : 'Items go to the Trash; empty it yourself to free the space.'}
        </p>
        {busy === 'run' && (
          <button className="btn mt-3" onClick={() => api.cancelExecution()}>
            Stop after current action
          </button>
        )}
      </Modal>
    </div>
  );
}

function SelectionSync({ report }: { report: ExecutionReport }) {
  const n = (s: string) => report.results.filter((r) => r.status === s).length;
  const cleaned = n('succeeded');
  const remaining = n('failed') + n('skipped') + n('cancelled');
  return (
    <p className="mt-2 text-sm" data-testid="selection-sync">
      {cleaned > 0 &&
        `${cleaned} cleaned item(s) were removed from your selection and from the scan totals. `}
      {remaining > 0 &&
        `${remaining} item(s) that failed, were skipped or were cancelled stay selected so you can review them.`}
    </p>
  );
}
