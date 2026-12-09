import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { Empty, Modal, Notice, Section } from '../components/ui';
import { measuredLabel, recoverySummary } from '../components/Recovery';

export function HistoryPage() {
  const { history, refreshHistory, refresh } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!history) return <Empty title="Loading history…" />;

  const exportReport = async (redact: boolean) => {
    const data = await api.exportHistory(redact);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `developer-storage-report-${new Date().toISOString().slice(0, 10)}${redact ? '-redacted' : ''}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(
      redact
        ? 'Redacted report exported: home folder, user names and e-mail addresses are masked.'
        : 'Report exported to your downloads folder. It contains full local paths; use the redacted export for sharing.',
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {msg && <Notice tone="success">{msg}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => exportReport(false)}>
          Export report (JSON)
        </button>
        <button className="btn" onClick={() => exportReport(true)}>
          Export redacted report
        </button>
        <button
          className="btn btn-danger"
          onClick={() => setConfirm(true)}
          disabled={!history.scans.length && !history.cleanups.length}
        >
          Delete history…
        </button>
      </div>
      <Section
        title="Cleanups"
        description="Estimated vs. measured recovery for each run. Stored only on this computer."
      >
        {history.cleanups.length === 0 ? (
          <p className="muted text-sm">No cleanups yet.</p>
        ) : (
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Mode</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
                <th scope="col">Trash vs freed (est.)</th>
                <th scope="col">Measured free-space change</th>
              </tr>
            </thead>
            <tbody>
              {[...history.cleanups].reverse().map((c) => (
                <tr key={c.executionId}>
                  <td className="whitespace-nowrap">{when(c.startedAt)}</td>
                  <td>{c.dryRun ? 'dry run' : c.mode}</td>
                  <td>{c.status}</td>
                  <td>
                    <details>
                      <summary className="cursor-pointer">
                        {c.dryRun
                          ? `${c.actionCount} checked · nothing changed`
                          : `${c.succeeded} ok · ${c.failed} failed · ${c.skipped} skipped`}
                      </summary>
                      <ul className="muted mt-1 text-xs">
                        {c.results.map((r) => (
                          <li key={r.actionId}>
                            {r.status}: {r.displayName}
                            {r.reason ? ` — ${r.reason}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td>{c.dryRun ? '—' : recoverySummary(c.breakdown)}</td>
                  <td>{measuredLabel(c.measuredRecoveredBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section title="Scans">
        {history.scans.length === 0 ? (
          <p className="muted text-sm">No scans yet.</p>
        ) : (
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Status</th>
                <th scope="col">Duration</th>
                <th scope="col">Items</th>
                <th scope="col">On disk</th>
                <th scope="col">Est. reclaimable</th>
                <th scope="col">Warnings</th>
              </tr>
            </thead>
            <tbody>
              {[...history.scans].reverse().map((s) => (
                <tr key={s.scanId}>
                  <td className="whitespace-nowrap">{when(s.startedAt)}</td>
                  <td>
                    {s.status}
                    {s.partial ? ' (partial)' : ''}
                  </td>
                  <td>{duration(s.durationMs)}</td>
                  <td>{s.candidateCount}</td>
                  <td>{bytes(s.allocatedBytes)}</td>
                  <td>{bytes(s.reclaimableBytes)}</td>
                  <td>{s.warningCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete local history?"
        footer={
          <>
            <button className="btn" onClick={() => setConfirm(false)} autoFocus>
              Cancel
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                await api.clearHistory();
                setConfirm(false);
                await refreshHistory();
                await refresh();
                setMsg('History deleted.');
              }}
            >
              Delete history
            </button>
          </>
        }
      >
        This removes saved scan results and cleanup records from this Mac. It does not affect any of
        your files.
      </Modal>
    </div>
  );
}
