import type { ScanComparison, SizeChange } from '@dsa/contracts';
import { bytes, CATEGORY_LABELS, tildify, when } from '../format';
import { Notice } from './ui';
import { measuredLabel } from './Recovery';
import { ltr, t, useT, type MessageKey } from '../i18n';

/** Signed size change, e.g. "+1.2 GB" / "−300 MB" / "no change" / "unknown". */
export function signedBytes(n: number | null): string {
  if (n === null) return t('common.unknown');
  if (n === 0) return t('compare.noChange');
  return ltr(`${n > 0 ? '+' : '−'}${bytes(Math.abs(n))}`);
}

const CHANGE_LABEL: Record<SizeChange['change'], MessageKey> = {
  added: 'compare.added',
  removed: 'compare.removed',
  grew: 'compare.grew',
  shrank: 'compare.shrank',
  unchanged: 'compare.unchanged',
  unknown: 'compare.unknown',
};

function ChangeCell({ c }: { c: SizeChange }) {
  return (
    <>
      <td>{t(CHANGE_LABEL[c.change])}</td>
      <td>{c.before ? bytes(c.before.allocatedBytes) : '—'}</td>
      <td>{c.after ? bytes(c.after.allocatedBytes) : '—'}</td>
      <td className="font-medium">{signedBytes(c.allocatedDelta)}</td>
    </>
  );
}

export function ScanCompareView({ cmp, home }: { cmp: ScanComparison; home: string }) {
  const label = (k: string) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k;
  const cleanups = cmp.cleanupsBetween.filter((c) => !c.dryRun);
  useT(); // re-render on language change
  const signed = (n: number) => ltr(`${n >= 0 ? '+' : '−'}${Math.abs(n)}`);
  const paths = (list: string[]) =>
    list.map((r) => ltr(tildify(r, home))).join(t('common.listSep'));
  return (
    <div className="flex flex-col gap-3" data-testid="scan-compare">
      <p className="text-sm">
        {t('compare.summary', {
          from: when(cmp.before.startedAt),
          to: when(cmp.after.startedAt),
          disk: signedBytes(cmp.totals.allocatedDelta),
          reclaimable: signedBytes(cmp.totals.reclaimableDelta),
          items: signed(cmp.totals.candidateDelta),
          projects: signed(cmp.totals.projectDelta),
        })}
      </p>
      {cmp.comparability !== 'full' && (
        <Notice tone="warning">
          <div className="font-medium">
            {cmp.comparability === 'summary-only' ? t('compare.summaryOnly') : t('compare.partial')}
          </div>
          <ul className="mt-1 list-disc ps-5">
            {cmp.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {(cmp.roots.onlyBefore.length > 0 || cmp.roots.onlyAfter.length > 0) && (
            <div className="muted mt-1 text-xs">
              {cmp.roots.onlyBefore.length > 0 && (
                <div>{t('compare.onlyBefore', { list: paths(cmp.roots.onlyBefore) })}</div>
              )}
              {cmp.roots.onlyAfter.length > 0 && (
                <div>{t('compare.onlyAfter', { list: paths(cmp.roots.onlyAfter) })}</div>
              )}
            </div>
          )}
        </Notice>
      )}
      <p className="muted text-xs">
        {t('compare.estimatesNote')}
        {cleanups.length > 0 && ` ${t('compare.cleanupsBetween', { count: cleanups.length })}`}
      </p>
      {cmp.categories.length > 0 && (
        <table className="data tabular" aria-label={t('compare.byCategory')}>
          <thead>
            <tr>
              <th scope="col">{t('col.category')}</th>
              <th scope="col">{t('compare.change')}</th>
              <th scope="col">{t('compare.before')}</th>
              <th scope="col">{t('compare.after')}</th>
              <th scope="col">{t('compare.difference')}</th>
            </tr>
          </thead>
          <tbody>
            {cmp.categories.map((c) => (
              <tr key={c.category}>
                <td>
                  {label(c.category)}
                  {!c.scanned && (
                    <span className="muted text-xs"> ({t('compare.notMeasuredBoth')})</span>
                  )}
                </td>
                <ChangeCell c={c} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {cmp.projects.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            {t('compare.projectsChanged', {
              n: cmp.projects.filter((p) => p.change !== 'unchanged').length,
            })}
          </summary>
          {cmp.projectsTruncated && (
            <p className="muted mt-1 text-xs">{t('compare.projectsTruncated')}</p>
          )}
          <table className="data tabular mt-2" aria-label={t('compare.byProject')}>
            <thead>
              <tr>
                <th scope="col">{t('col.project')}</th>
                <th scope="col">{t('compare.change')}</th>
                <th scope="col">{t('compare.before')}</th>
                <th scope="col">{t('compare.after')}</th>
                <th scope="col">{t('compare.difference')}</th>
              </tr>
            </thead>
            <tbody>
              {cmp.projects.map((p) => (
                <tr key={p.root}>
                  <td title={tildify(p.root, home)}>{p.name}</td>
                  <ChangeCell c={p} />
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {cleanups.length > 0 && (
        <table className="data tabular" aria-label={t('compare.cleanupsTable')}>
          <thead>
            <tr>
              <th scope="col">{t('nav.cleanup')}</th>
              <th scope="col">{t('compare.estimated')}</th>
              <th scope="col">{t('recovery.measured')}</th>
            </tr>
          </thead>
          <tbody>
            {cleanups.map((c) => (
              <tr key={c.executionId}>
                <td>{when(c.startedAt)}</td>
                <td>{ltr(`~ ${bytes(c.estimatedSucceededBytes)}`)}</td>
                <td>{measuredLabel(c.measuredRecoveredBytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
