import { RevealButton } from '../components/RevealButton';
import { useMemo } from 'react';
import type { ExecutionReport } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes } from '../format';
import { RecoveryBreakdown } from '../components/Recovery';
import { Empty, RiskBadge, Section } from '../components/ui';
import { selectionEstimate } from '@dsa/contracts/selection';
import { OriginBadge, SelectionControls } from '../components/Recommended';
import { useT } from '../i18n';
import { scanStatusLabel } from '../serverText';

export function Cleanup({ go }: { go: (p: string) => void }) {
  const { scan, selection, toggle, report, session, live, openReview } = useStore();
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
                      {c.cleanup.method === 'native' ? (
                        <code dir="ltr">{c.cleanup.native?.preview}</code>
                      ) : c.personalData ? (
                        t('personal.trashOnly')
                      ) : (
                        t('cleanup.methodChosen')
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

      <Section title={t('cleanup.step2')} description={t('cleanup.step2Desc')}>
        <ul className="muted mb-3 list-disc ps-5 text-sm">
          <li>{t('cleanup.howTrash')}</li>
          <li>{t('cleanup.howPermanent')}</li>
        </ul>
        <button
          className="btn btn-primary"
          onClick={openReview}
          disabled={selected.length === 0 || Boolean(live) || session?.cleanupSupported === false}
          data-testid="open-review"
        >
          {t('cleanup.reviewButton', { count: selected.length })}
        </button>
      </Section>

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
