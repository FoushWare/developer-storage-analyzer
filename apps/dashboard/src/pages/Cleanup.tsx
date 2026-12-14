import { RevealButton } from '../components/RevealButton';
import { useMemo } from 'react';
import type { ExecutionReport } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, familyOf } from '../format';
import { RecoveryBreakdown } from '../components/Recovery';
import { Empty, Kpi, RiskBadge } from '../components/ui';
import { Icon } from '../components/Icon';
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
        icon="cleanup"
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
  const personal = selected.filter((c) => c.personalData);
  const groups = [...new Set(selected.map((c) => c.category))]
    .map((cat) => {
      const items = selected.filter((c) => c.category === cat);
      return { cat, items, bytes: selectionEstimate(items).bytes };
    })
    .sort((x, y) => y.bytes - x.bytes);
  const step = report ? 3 : selected.length ? 2 : 1;
  const readOnly = session?.cleanupSupported === false;

  return (
    <div className="flex flex-col gap-4">
      <ol
        className="card flex flex-wrap items-center gap-x-2 gap-y-2 p-3"
        style={{ order: -2 }}
        aria-label={t('cleanup.steps')}
      >
        {(
          [
            [1, t('cleanup.stepReview')],
            [2, t('cleanup.stepConfirm')],
            [3, t('cleanup.stepResults')],
          ] as const
        ).map(([n, label], i) => (
          <li key={n} className="flex items-center gap-2 text-sm">
            {i > 0 && (
              <span
                aria-hidden="true"
                className="h-px w-8 md:w-16"
                style={{ background: 'var(--hair-strong)' }}
              />
            )}
            <span
              className="grid h-6 w-6 place-items-center rounded-full text-xs font-bold"
              style={
                step >= n
                  ? { background: 'var(--accent)', color: '#fff' }
                  : { background: 'var(--surface-3)', color: 'var(--ink-2)' }
              }
              aria-hidden="true"
            >
              {step > n ? <Icon name="check" size={13} strokeWidth={2.5} /> : n}
            </span>
            <span
              className={step === n ? 'font-semibold' : 'muted'}
              aria-current={step === n ? 'step' : undefined}
            >
              {label}
            </span>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon="check" label={t('cleanup.kpiItems')} value={selected.length} />
        <Kpi
          icon="sparkle"
          tone="good"
          label={t('kpi.reclaimable')}
          value={bytes(est)}
          hint={t('kpi.estimate')}
        />
        <Kpi
          icon="warning"
          tone={high.length ? 'warning' : 'neutral'}
          label={t('cleanup.kpiHigh')}
          value={high.length}
        />
        <Kpi
          icon="media"
          tone="personal"
          label={t('cleanup.kpiPersonal')}
          value={personal.length}
          hint={personal.length ? t('personal.trashOnly') : undefined}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card min-w-0 p-4 md:p-5" aria-label={t('cleanup.step1')}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="t-section">{t('cleanup.step1')}</h2>
              <p className="muted mt-0.5 text-sm">{t('cleanup.step1Desc')}</p>
            </div>
          </div>
          <div className="mb-3">
            <SelectionControls candidates={scan?.candidates ?? []} />
          </div>
          {selected.length === 0 ? (
            <div className="panel-quiet flex flex-col items-center gap-2 p-8 text-center text-sm">
              <Icon name="cleanup" size={26} className="subtle" />
              <p className="muted">
                {t('cleanup.nothingSelected')}{' '}
                <button className="linklike" onClick={() => go('explorer')}>
                  {t('nav.explorer')}
                </button>{' '}
                {t('cleanup.or')}{' '}
                <button className="linklike" onClick={() => go('projects')}>
                  {t('nav.projects')}
                </button>
                {t('cleanup.view')}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {groups.map((g) => (
                <section
                  key={g.cat}
                  className="overflow-hidden rounded-[var(--r)] border"
                  style={{ borderColor: 'var(--hair)' }}
                  aria-label={CATEGORY_LABELS[g.cat]}
                >
                  <h3
                    className="flex items-center gap-2 px-3 py-2 text-sm font-semibold"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ background: familyOf(g.cat).color }}
                    />
                    {CATEGORY_LABELS[g.cat]}
                    <span className="muted tabular ms-auto text-xs font-normal">
                      {t('cleanup.totals', { count: g.items.length, size: bytes(g.bytes) })}
                    </span>
                  </h3>
                  <ul>
                    {g.items.map((c) => (
                      <li
                        key={c.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2"
                        style={{ borderColor: 'var(--hair)' }}
                      >
                        <div className="min-w-0 flex-1 basis-64">
                          <div className="flex flex-wrap items-center gap-2 font-medium">
                            {c.displayName} <OriginBadge id={c.id} />
                          </div>
                          <div className="subtle truncate text-xs" dir="ltr">
                            {c.path ? dp(c.path) : c.resourceId}
                          </div>
                          <div className="muted text-xs">
                            {c.personalData ? (
                              t('personal.trashOnly')
                            ) : c.cleanup.method === 'native' ? (
                              <code dir="ltr">{c.cleanup.native?.preview}</code>
                            ) : (
                              <>
                                {t('cleanup.regenerate')} {c.regeneration}
                              </>
                            )}
                          </div>
                        </div>
                        <RiskBadge risk={c.risk} />
                        <span className="tabular w-20 text-end text-sm">
                          {bytes(c.sizes.reclaimableBytes)}
                        </span>
                        <span className="flex items-center gap-1">
                          <RevealButton path={c.path} name={c.displayName} compact />
                          <button
                            className="btn btn-sm"
                            onClick={() => toggle(c.id, false)}
                            aria-label={t('cleanup.deselectAria', { name: c.displayName })}
                          >
                            {t('details.deselect')}
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className="font-medium">
                  {t('cleanup.totals', { count: selected.length, size: bytes(est) })}
                </span>
                {high.length > 0 && (
                  <span
                    className="flex items-center gap-1"
                    style={{ color: 'var(--critical-ink)' }}
                  >
                    <Icon name="warning" size={14} />
                    {t('cleanup.highSelected', { count: high.length })}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-0">
          <section className="card flex flex-col gap-3 p-4 md:p-5" aria-label={t('cleanup.step2')}>
            <h2 className="t-section">{t('cleanup.step2')}</h2>
            <p className="muted text-sm">{t('cleanup.step2Desc')}</p>
            <ul className="flex flex-col gap-2 text-sm">
              <li className="panel-quiet flex gap-2 p-2.5">
                <Icon
                  name="trash"
                  size={16}
                  className="mt-0.5 shrink-0"
                  style={{ color: 'var(--good)' }}
                />
                <span>{t('cleanup.howTrash')}</span>
              </li>
              <li className="panel-quiet flex gap-2 p-2.5">
                <Icon
                  name="lock"
                  size={16}
                  className="mt-0.5 shrink-0"
                  style={{ color: 'var(--critical)' }}
                />
                <span>{t('cleanup.howPermanent')}</span>
              </li>
              <li className="panel-quiet flex gap-2 p-2.5">
                <Icon
                  name="play"
                  size={16}
                  className="mt-0.5 shrink-0"
                  style={{ color: 'var(--accent)' }}
                />
                <span>{t('cleanup.howDryRun')}</span>
              </li>
            </ul>
            <button
              className="btn btn-primary btn-lg w-full"
              onClick={openReview}
              disabled={selected.length === 0 || Boolean(live) || readOnly}
              data-testid="open-review"
            >
              {t('cleanup.reviewButton', { count: selected.length })}
            </button>
          </section>
        </aside>
      </div>

      {report && (
        <section
          className="card flex flex-col gap-4 p-4 md:p-6"
          aria-label={
            report.dryRun
              ? t('cleanup.dryRunResult')
              : t('cleanup.result', { status: scanStatusLabel(report.status) })
          }
          data-testid="cleanup-result"
          // The outcome comes right after the steps, so it is the first thing seen.
          style={{ order: -1 }}
        >
          <div className="flex items-center gap-3">
            <span
              className="grid h-11 w-11 place-items-center rounded-full"
              style={{
                background: report.dryRun ? 'var(--accent-soft)' : 'var(--good-soft)',
                color: report.dryRun ? 'var(--accent)' : 'var(--good)',
              }}
              aria-hidden="true"
            >
              <Icon name={report.dryRun ? 'play' : 'checkCircle'} size={22} />
            </span>
            <h2 className="text-lg font-semibold">
              {report.dryRun
                ? t('cleanup.dryRunResult')
                : t('cleanup.result', { status: scanStatusLabel(report.status) })}
            </h2>
          </div>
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
          <ul className="flex flex-col text-sm" aria-label={t('cleanup.outcomes')}>
            {report.results.map((r) => (
              <li
                key={r.actionId}
                className="flex items-center gap-2 border-t py-1.5"
                style={{ borderColor: 'var(--hair)' }}
              >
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
                  <Icon
                    name={
                      r.status === 'succeeded'
                        ? 'checkCircle'
                        : r.status === 'failed'
                          ? 'x'
                          : r.status === 'dry-run'
                            ? 'play'
                            : 'minus'
                    }
                    size={15}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <strong>{r.displayName}</strong> — {scanStatusLabel(r.status)}
                  {r.reason && <span className="muted"> ({r.reason})</span>}
                </span>
              </li>
            ))}
          </ul>
          {!report.dryRun && <SelectionSync report={report} />}
          <ul className="muted list-disc ps-5 text-xs">
            {report.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {!report.dryRun && (
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" onClick={() => go('scan')}>
                <Icon name="refresh" size={14} />
                {t('cleanup.rescan')}
              </button>
              <button className="btn" onClick={() => go('history')}>
                <Icon name="history" size={14} />
                {t('cleanup.openHistory')}
              </button>
            </div>
          )}
        </section>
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
