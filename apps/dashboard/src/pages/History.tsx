import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { Empty, Modal, Notice, Section } from '../components/ui';
import { measuredLabel, recoverySummary } from '../components/Recovery';
import { useT } from '../i18n';
import { scanStatusLabel } from '../serverText';

export function HistoryPage() {
  const { history, refreshHistory, refresh } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const t = useT();
  if (!history) return <Empty title={t('history.loading')} />;

  const exportReport = async (redact: boolean) => {
    const data = await api.exportHistory(redact);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `developer-storage-report-${new Date().toISOString().slice(0, 10)}${redact ? '-redacted' : ''}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(redact ? t('history.exportedRedacted') : t('history.exported'));
  };

  return (
    <div className="flex flex-col gap-4">
      {msg && <Notice tone="success">{msg}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => exportReport(false)}>
          {t('history.export')}
        </button>
        <button className="btn" onClick={() => exportReport(true)}>
          {t('history.exportRedacted')}
        </button>
        <button
          className="btn btn-danger"
          onClick={() => setConfirm(true)}
          disabled={!history.scans.length && !history.cleanups.length}
        >
          {t('history.deleteEllipsis')}
        </button>
      </div>
      <Section title={t('history.cleanups')} description={t('history.cleanupsDesc')}>
        {history.cleanups.length === 0 ? (
          <p className="muted text-sm">{t('overview.noCleanups')}</p>
        ) : (
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">{t('history.when')}</th>
                <th scope="col">{t('history.mode')}</th>
                <th scope="col">{t('col.status')}</th>
                <th scope="col">{t('files.actions')}</th>
                <th scope="col">{t('history.trashVsFreed')}</th>
                <th scope="col">{t('recovery.measured')}</th>
              </tr>
            </thead>
            <tbody>
              {[...history.cleanups].reverse().map((c) => (
                <tr key={c.executionId}>
                  <td className="whitespace-nowrap">{when(c.startedAt)}</td>
                  <td>
                    {c.dryRun
                      ? t('status.dryRun')
                      : c.mode === 'permanent'
                        ? t('history.modePermanent')
                        : c.mode === 'trash'
                          ? t('history.modeTrash')
                          : c.mode}
                  </td>
                  <td>{scanStatusLabel(c.status)}</td>
                  <td>
                    <details>
                      <summary className="cursor-pointer">
                        {c.dryRun
                          ? t('history.checked', { n: c.actionCount })
                          : t('history.outcome', {
                              ok: c.succeeded,
                              failed: c.failed,
                              skipped: c.skipped,
                            })}
                      </summary>
                      <ul className="muted mt-1 text-xs">
                        {c.results.map((r) => (
                          <li key={r.actionId}>
                            {scanStatusLabel(r.status)}: {r.displayName}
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
      <Section title={t('history.scans')}>
        {history.scans.length === 0 ? (
          <p className="muted text-sm">{t('history.noScans')}</p>
        ) : (
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col">{t('history.when')}</th>
                <th scope="col">{t('col.status')}</th>
                <th scope="col">{t('history.duration')}</th>
                <th scope="col">{t('col.items')}</th>
                <th scope="col">{t('col.onDisk')}</th>
                <th scope="col">{t('col.estReclaimable')}</th>
                <th scope="col">{t('history.warnings')}</th>
              </tr>
            </thead>
            <tbody>
              {[...history.scans].reverse().map((s) => (
                <tr key={s.scanId}>
                  <td className="whitespace-nowrap">{when(s.startedAt)}</td>
                  <td>
                    {scanStatusLabel(s.status)}
                    {s.partial ? ` (${t('status.partial')})` : ''}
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
        title={t('history.deleteTitle')}
        footer={
          <>
            <button className="btn" onClick={() => setConfirm(false)} autoFocus>
              {t('common.cancel')}
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                await api.clearHistory();
                setConfirm(false);
                await refreshHistory();
                await refresh();
                setMsg(t('history.deleted'));
              }}
            >
              {t('history.delete')}
            </button>
          </>
        }
      >
        {t('history.deleteBody')}
      </Modal>
    </div>
  );
}
