import type { ScanComparison, SizeChange } from '@dsa/contracts';
import { bytes, CATEGORY_LABELS, tildify, when } from '../format';
import { Notice } from './ui';
import { measuredLabel } from './Recovery';

/** Signed size change, e.g. "+1.2 GB" / "−300 MB" / "no change" / "unknown". */
export function signedBytes(n: number | null): string {
  if (n === null) return 'unknown';
  if (n === 0) return 'no change';
  return `${n > 0 ? '+' : '−'}${bytes(Math.abs(n))}`;
}

const CHANGE_LABEL: Record<SizeChange['change'], string> = {
  added: 'new',
  removed: 'gone',
  grew: 'grew',
  shrank: 'shrank',
  unchanged: 'same',
  unknown: 'not comparable',
};

function ChangeCell({ c }: { c: SizeChange }) {
  return (
    <>
      <td>{CHANGE_LABEL[c.change]}</td>
      <td>{c.before ? bytes(c.before.allocatedBytes) : '—'}</td>
      <td>{c.after ? bytes(c.after.allocatedBytes) : '—'}</td>
      <td className="font-medium">{signedBytes(c.allocatedDelta)}</td>
    </>
  );
}

export function ScanCompareView({ cmp, home }: { cmp: ScanComparison; home: string }) {
  const label = (k: string) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k;
  const cleanups = cmp.cleanupsBetween.filter((c) => !c.dryRun);
  return (
    <div className="flex flex-col gap-3" data-testid="scan-compare">
      <p className="text-sm">
        From <strong>{when(cmp.before.startedAt)}</strong> to{' '}
        <strong>{when(cmp.after.startedAt)}</strong>: on disk{' '}
        <strong>{signedBytes(cmp.totals.allocatedDelta)}</strong>, est. reclaimable{' '}
        <strong>{signedBytes(cmp.totals.reclaimableDelta)}</strong>, items{' '}
        {cmp.totals.candidateDelta >= 0 ? '+' : '−'}
        {Math.abs(cmp.totals.candidateDelta)}, projects {cmp.totals.projectDelta >= 0 ? '+' : '−'}
        {Math.abs(cmp.totals.projectDelta)}.
      </p>
      {cmp.comparability !== 'full' && (
        <Notice tone="warning">
          <div className="font-medium">
            {cmp.comparability === 'summary-only'
              ? 'Only totals can be compared.'
              : 'These scans are not fully comparable. Some changes may come from what was scanned, not from growth.'}
          </div>
          <ul className="mt-1 list-disc ps-5">
            {cmp.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {(cmp.roots.onlyBefore.length > 0 || cmp.roots.onlyAfter.length > 0) && (
            <div className="muted mt-1 text-xs">
              {cmp.roots.onlyBefore.length > 0 && (
                <div>
                  Only in earlier scan:{' '}
                  {cmp.roots.onlyBefore.map((r) => tildify(r, home)).join(', ')}
                </div>
              )}
              {cmp.roots.onlyAfter.length > 0 && (
                <div>
                  Only in later scan: {cmp.roots.onlyAfter.map((r) => tildify(r, home)).join(', ')}
                </div>
              )}
            </div>
          )}
        </Notice>
      )}
      <p className="muted text-xs">
        All sizes are estimates measured at scan time. A smaller number later is not proof of
        recovered space: files can also change on their own.
        {cleanups.length > 0 &&
          ` ${cleanups.length} cleanup${cleanups.length === 1 ? '' : 's'} ran between these scans (below).`}
      </p>
      {cmp.categories.length > 0 && (
        <table className="data tabular" aria-label="Change by category">
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Change</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            {cmp.categories.map((c) => (
              <tr key={c.category}>
                <td>
                  {label(c.category)}
                  {!c.scanned && <span className="muted text-xs"> (not measured in both)</span>}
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
            Projects ({cmp.projects.filter((p) => p.change !== 'unchanged').length} changed)
          </summary>
          {cmp.projectsTruncated && (
            <p className="muted mt-1 text-xs">
              Only the largest projects are kept per scan, so a small project marked “not
              comparable” may simply be below that cut-off.
            </p>
          )}
          <table className="data tabular mt-2" aria-label="Change by project">
            <thead>
              <tr>
                <th scope="col">Project</th>
                <th scope="col">Change</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
                <th scope="col">Difference</th>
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
        <table className="data tabular" aria-label="Cleanups between these scans">
          <thead>
            <tr>
              <th scope="col">Cleanup</th>
              <th scope="col">Estimated</th>
              <th scope="col">Measured free-space change</th>
            </tr>
          </thead>
          <tbody>
            {cleanups.map((c) => (
              <tr key={c.executionId}>
                <td>{when(c.startedAt)}</td>
                <td>~ {bytes(c.estimatedSucceededBytes)}</td>
                <td>{measuredLabel(c.measuredRecoveredBytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
