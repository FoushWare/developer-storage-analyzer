import { useState } from 'react';
import type { DuplicateReport } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { useDisplayPath } from '../privacy';
import { Notice, ProgressBar, Section } from '../components/ui';

const SIZES = [
  { label: '1 MB', value: 1_000_000 },
  { label: '10 MB', value: 10_000_000 },
  { label: '100 MB', value: 100_000_000 },
];

export function Duplicates() {
  const { session } = useStore();
  const display = useDisplayPath();
  const [roots, setRoots] = useState('');
  const [minBytes, setMinBytes] = useState(10_000_000);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const start = async () => {
    setRunning(true);
    setError(null);
    try {
      const list = roots
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      setReport(await api.findDuplicates(list.length ? list : undefined, minBytes));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info">
        Finds files with identical content. Files of the same size are read to compare them; nothing
        is changed, selected or deleted. Links are not followed, hard links to one file count once,
        and dependency, version-control, credential and private folders are skipped.
      </Notice>
      <Section title="Search">
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex min-w-64 flex-1 flex-col gap-1">
            Folders (one per line)
            <textarea
              className="input min-h-16 font-mono text-xs"
              value={roots}
              onChange={(e) => setRoots(e.target.value)}
              placeholder="Empty: your scan roots"
            />
          </label>
          <label className="flex flex-col gap-1">
            Smallest file
            <select
              className="input"
              value={minBytes}
              onChange={(e) => setMinBytes(Number(e.target.value))}
            >
              {SIZES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-primary" onClick={start} disabled={running}>
            {running ? 'Searching…' : 'Find duplicates'}
          </button>
          {running && (
            <button className="btn" onClick={() => api.cancelDuplicates()}>
              Cancel
            </button>
          )}
        </div>
        {running && (
          <div className="mt-3">
            <ProgressBar indeterminate />
          </div>
        )}
      </Section>
      {error && <Notice tone="error">{error}</Notice>}
      {msg && <Notice tone="info">{msg}</Notice>}
      {report && (
        <Section
          title={`${report.totals.groups} duplicate group${report.totals.groups === 1 ? '' : 's'} · ${bytes(report.totals.extraBytes)} in extra copies`}
          description={`${report.status === 'completed' ? 'Complete' : report.status === 'cancelled' ? 'Cancelled: partial result' : 'Stopped early: partial result'} · ${report.stats.filesSeen.toLocaleString()} files looked at · ${when(report.startedAt)} · ${duration(report.durationMs)}`}
        >
          {report.warnings.length > 0 && (
            <Notice tone="warning">
              {report.warnings.slice(0, 5).map((w) => (
                <div key={w}>{w}</div>
              ))}
            </Notice>
          )}
          {report.groups.length === 0 ? (
            <p className="muted text-sm">No duplicate files found.</p>
          ) : (
            <table className="data tabular mt-2" aria-label="Duplicate files">
              <thead>
                <tr>
                  <th scope="col">Files</th>
                  <th scope="col">Size each</th>
                  <th scope="col">Copies</th>
                  <th scope="col">Extra space</th>
                </tr>
              </thead>
              <tbody>
                {report.groups.map((g) => (
                  <tr key={`${g.hash}-${g.sizeBytes}`}>
                    <td className="min-w-0">
                      <details>
                        <summary className="cursor-pointer">
                          {g.files[0]!.path.split('/').pop()}
                        </summary>
                        <ul className="mt-1 flex flex-col gap-1 text-xs">
                          {g.files.map((f) => (
                            <li key={f.path} className="flex flex-wrap items-center gap-2">
                              <span className="font-mono break-all">{display(f.path)}</span>
                              <span className="muted">changed {when(f.mtime)}</span>
                              {session?.revealSupported && (
                                <button
                                  className="btn"
                                  onClick={() =>
                                    api
                                      .reveal(f.path)
                                      .then(() => setMsg('Revealed in Finder'))
                                      .catch((e: Error) => setMsg(e.message))
                                  }
                                >
                                  Reveal
                                </button>
                              )}
                            </li>
                          ))}
                          {g.hardLinks.map((p) => (
                            <li key={p} className="muted">
                              <span className="font-mono break-all">{display(p)}</span> (hard link:
                              same data, no extra space)
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td>{bytes(g.sizeBytes)}</td>
                    <td>{g.files.length}</td>
                    <td>{bytes(g.extraBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}
    </div>
  );
}
