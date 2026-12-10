import { useEffect, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { DEVELOPER_CATEGORIES, bytes, CATEGORY_LABELS, duration, tildify } from '../format';
import { Notice, ProgressBar, Section } from '../components/ui';

const PHASES: Record<string, string> = {
  preparing: 'Preparing',
  'known-locations': 'Checking known cache locations and tools',
  projects: 'Discovering projects',
  'native-tools': 'Querying developer tools',
  sizing: 'Measuring sizes',
  classifying: 'Classifying',
  done: 'Finishing',
};

export function Scan() {
  const { live, startScan, cancelScan, scan, session, error, settings } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [newRoot, setNewRoot] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now());
  const home = session?.homeDir ?? '';

  useEffect(() => {
    api.defaultRoots().then((r) => setRoots(r.roots));
  }, [settings]);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [live]);

  const running = Boolean(live);
  const elapsed = live ? Math.max(live.elapsedMs, now - live.startedAt) : 0;

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Scan locations"
        description="Folders searched for development projects. Known caches (npm, Xcode, Homebrew, …) are always checked in their standard locations."
      >
        <ul className="flex flex-col gap-2">
          {roots.map((r) => (
            <li
              key={r}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--hair)' }}
            >
              <code className="truncate">{tildify(r, home)}</code>
              <button
                className="btn"
                disabled={running}
                onClick={() => setRoots(roots.filter((x) => x !== r))}
                aria-label={`Remove ${r}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newRoot.trim();
            if (v && !roots.includes(v)) setRoots([...roots, v]);
            setNewRoot('');
          }}
        >
          <label htmlFor="new-root" className="sr-only">
            Add a folder to scan
          </label>
          <input
            id="new-root"
            className="input flex-1"
            placeholder="~/Projects or /Volumes/Work/code"
            value={newRoot}
            onChange={(e) => setNewRoot(e.target.value)}
            disabled={running}
          />
          <button className="btn" type="submit" disabled={running || !newRoot.trim()}>
            Add folder
          </button>
        </form>
      </Section>

      <Section
        title="Scanner categories"
        description="Leave all unchecked to run every enabled scanner."
      >
        <fieldset
          className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3 lg:grid-cols-5"
          disabled={running}
        >
          <legend className="sr-only">Categories</legend>
          {DEVELOPER_CATEGORIES.filter((c) => c !== 'other').map((c) => (
            <label key={c} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cats.includes(c)}
                onChange={(e) =>
                  setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))
                }
              />
              {CATEGORY_LABELS[c]}
            </label>
          ))}
        </fieldset>
      </Section>

      {error && <Notice tone="error">{error}</Notice>}

      <Section
        title={running ? 'Scanning…' : 'Run a scan'}
        description="Read-only. Nothing is modified."
        actions={
          running ? (
            <button className="btn btn-danger" onClick={() => cancelScan()}>
              Cancel scan
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => startScan(roots, cats)}
              disabled={roots.length === 0}
            >
              Start scan
            </button>
          )
        }
      >
        {live ? (
          <div className="flex flex-col gap-3" aria-live="polite">
            <ProgressBar indeterminate />
            <p className="muted text-xs">
              The total amount of work is unknown in advance, so progress is shown as activity
              rather than a percentage.
            </p>
            <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <div>
                <dt className="muted text-xs uppercase">Phase</dt>
                <dd>{live.phase ? PHASES[live.phase] : 'Starting'}</dd>
              </div>
              <div>
                <dt className="muted text-xs uppercase">Current scanner</dt>
                <dd>{live.currentScanner ?? '—'}</dd>
              </div>
              <div>
                <dt className="muted text-xs uppercase">Elapsed</dt>
                <dd className="tabular">{duration(elapsed)}</dd>
              </div>
              <div>
                <dt className="muted text-xs uppercase">Folders · candidates</dt>
                <dd className="tabular">
                  {live.directoriesVisited.toLocaleString()} · {live.candidatesFound}
                </dd>
              </div>
            </dl>
            {live.currentPath && (
              <p className="muted truncate text-xs" title={live.currentPath}>
                {tildify(live.currentPath, home)}
              </p>
            )}
            {live.recent.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold">Recently discovered</h3>
                <ul className="muted text-sm">
                  {live.recent.map((r, i) => (
                    <li key={i}>
                      {r.name} — {bytes(r.size)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {live.warnings.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm">
                  {live.warnings.length} warning(s) so far
                </summary>
                <ul className="muted mt-1 text-xs">
                  {live.warnings.slice(0, 50).map((w, i) => (
                    <li key={i}>
                      [{w.code}] {tildify(w.path, home)} {w.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : scan ? (
          <ScanOutcome />
        ) : (
          <p className="muted text-sm">No scan has been run yet.</p>
        )}
      </Section>
    </div>
  );
}

function ScanOutcome() {
  const { scan, session } = useStore();
  if (!scan) return null;
  const home = session?.homeDir ?? '';
  const permission = scan.warnings.filter((w) => w.code === 'permission-denied');
  const errors = scan.scanners.filter((s) => s.status === 'error');
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Notice tone={scan.status === 'completed' && !scan.partial ? 'success' : 'warning'}>
        Last scan {scan.status}
        {scan.partial ? ' with partial results' : ''} in {duration(scan.durationMs)}:{' '}
        {scan.totals.candidateCount} items, {bytes(scan.totals.allocatedBytes)} on disk,{' '}
        {bytes(scan.totals.reclaimableBytes)} estimated reclaimable.
      </Notice>
      {permission.length > 0 && (
        <Notice tone="warning">
          {permission.length} location(s) could not be read (permission denied). On macOS, protected
          folders need Full Disk Access for your terminal; the scan never requests elevated
          privileges.
          <ul className="muted mt-1 text-xs">
            {permission.slice(0, 10).map((w, i) => (
              <li key={i}>{tildify(w.path, home)}</li>
            ))}
          </ul>
        </Notice>
      )}
      {errors.length > 0 && (
        <Notice tone="error">
          Scanner errors: {errors.map((e) => `${e.name}: ${e.message}`).join('; ')}
        </Notice>
      )}
      <table className="data">
        <caption className="sr-only">Scanner status</caption>
        <thead>
          <tr>
            <th scope="col">Scanner</th>
            <th scope="col">Status</th>
            <th scope="col">Items</th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {scan.scanners.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td>{s.status}</td>
              <td className="tabular">{s.candidateCount}</td>
              <td className="muted">{s.message ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
