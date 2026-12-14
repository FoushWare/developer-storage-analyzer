import { useEffect, useState } from 'react';
import type { ScanComparison } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { Disclosure, Empty, Kpi, Modal, Notice, PageActions, Section } from '../components/ui';
import { Icon } from '../components/Icon';
import { measuredLabel, recoverySummary } from '../components/Recovery';
import { useT } from '../i18n';
import { scanStatusLabel } from '../serverText';
import { ScanCompareView } from '../components/ScanCompare';
import { TrendsPanel } from '../components/Trends';

function CompareScans() {
  const { history, session } = useStore();
  const t = useT();
  const scans = [...(history?.scans ?? [])].reverse();
  const [before, setBefore] = useState(scans[1]?.scanId ?? '');
  const [after, setAfter] = useState(scans[0]?.scanId ?? '');
  const [cmp, setCmp] = useState<ScanComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = scans.map((s) => s.scanId).join(',');
  useEffect(() => {
    // Keep the pickers on scans that still exist after history changes.
    if (!scans.some((s) => s.scanId === after)) setAfter(scans[0]?.scanId ?? '');
    if (!scans.some((s) => s.scanId === before)) setBefore(scans[1]?.scanId ?? '');
  }, [ids]);
  if (scans.length < 2) return null;
  const option = (s: (typeof scans)[number]) => (
    <option key={s.scanId} value={s.scanId}>
      {when(s.startedAt)} · {bytes(s.allocatedBytes)}
      {s.partial ? ` (${t('status.partial')})` : ''}
    </option>
  );
  const run = async () => {
    setError(null);
    try {
      setCmp(await api.compareScans(before, after));
    } catch (e) {
      setCmp(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Section title={t('compare.title')} description={t('compare.desc')}>
      <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1">
          {t('compare.earlier')}
          <select className="input" value={before} onChange={(e) => setBefore(e.target.value)}>
            {scans.map(option)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          {t('compare.later')}
          <select className="input" value={after} onChange={(e) => setAfter(e.target.value)}>
            {scans.map(option)}
          </select>
        </label>
        <button className="btn" onClick={run} disabled={!before || !after || before === after}>
          {t('compare.run')}
        </button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {cmp && <ScanCompareView cmp={cmp} home={session?.homeDir ?? ''} />}
    </Section>
  );
}

export function HistoryPage() {
  const { history, refreshHistory, refresh, settings } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const t = useT();
  if (!history) return <Empty icon="history" title={t('history.loading')} />;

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

  const real = history.cleanups.filter((c) => !c.dryRun);
  const toTrash = real.reduce((a, c) => a + c.breakdown.movedToTrashBytes, 0);
  const freed = real.reduce(
    (a, c) => a + c.breakdown.deletedBytes + c.breakdown.toolCleanedBytes,
    0,
  );
  const measured = real.filter((c) => c.measuredRecoveredBytes !== null);
  const measuredSum = measured.reduce((a, c) => a + (c.measuredRecoveredBytes ?? 0), 0);
  const latest = history.scans.at(-1);

  return (
    <div className="flex flex-col gap-4">
      <PageActions>
        <button className="btn" onClick={() => exportReport(false)}>
          <Icon name="download" size={14} />
          {t('history.export')}
        </button>
        <button className="btn" onClick={() => exportReport(true)}>
          <Icon name="eyeOff" size={14} />
          {t('history.exportRedacted')}
        </button>
        <button
          className="btn btn-ghost"
          style={{ color: 'var(--critical-ink)' }}
          onClick={() => setConfirm(true)}
          disabled={!history.scans.length && !history.cleanups.length}
        >
          <Icon name="trash" size={14} />
          {t('history.deleteEllipsis')}
        </button>
      </PageActions>
      {msg && <Notice tone="success">{msg}</Notice>}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi
          icon="scan"
          label={t('history.kpiScans')}
          value={history.scans.length}
          hint={latest ? t('history.kpiLatest', { size: bytes(latest.allocatedBytes) }) : undefined}
        />
        <Kpi
          icon="cleanup"
          tone="neutral"
          label={t('history.kpiCleanups')}
          value={real.length}
          hint={t('history.kpiDryRuns', { n: history.cleanups.length - real.length })}
        />
        <Kpi
          icon="trash"
          tone="good"
          label={t('history.kpiEstimated')}
          value={bytes(toTrash + freed)}
          hint={t('history.kpiEstimatedHint', { trash: bytes(toTrash), freed: bytes(freed) })}
        />
        <Kpi
          icon="activity"
          tone="personal"
          label={t('recovery.measured')}
          value={measured.length ? measuredLabel(measuredSum) : '—'}
          hint={t('recovery.measuredHint')}
        />
      </div>
      <Section title={t('trends.title')} description={t('trends.desc')}>
        <TrendsPanel scans={history.scans} retentionDays={settings?.historyRetentionDays ?? null} />
      </Section>
      <Section title={t('history.cleanups')} description={t('history.cleanupsDesc')}>
        {history.cleanups.length === 0 ? (
          <p className="muted text-sm">{t('overview.noCleanups')}</p>
        ) : (
          <table className="data tabular" aria-label={t('history.timeline')}>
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
                  <td className="whitespace-nowrap">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          background: c.dryRun
                            ? 'var(--accent)'
                            : c.failed
                              ? 'var(--warning)'
                              : 'var(--good)',
                        }}
                      />
                      {when(c.startedAt)}
                    </span>
                  </td>
                  <td>
                    <span className="chip">
                      {c.dryRun
                        ? t('status.dryRun')
                        : c.mode === 'permanent'
                          ? t('history.modePermanent')
                          : c.mode === 'trash'
                            ? t('history.modeTrash')
                            : c.mode}
                    </span>
                  </td>
                  <td>{scanStatusLabel(c.status)}</td>
                  <td>
                    <details className="disclosure">
                      <summary>
                        <Icon name="chevron" size={12} className="chev subtle" />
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
      <CompareScans />
      <section className="card p-4 md:p-5" aria-label={t('history.scans')}>
        <Disclosure summary={t('history.allScans', { n: history.scans.length })}>
          {history.scans.length === 0 ? (
            <p className="muted text-sm">{t('history.noScans')}</p>
          ) : (
            <div className="overflow-x-auto">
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
            </div>
          )}
        </Disclosure>
      </section>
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
