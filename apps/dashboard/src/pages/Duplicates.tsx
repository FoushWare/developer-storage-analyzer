import { useEffect, useState } from 'react';
import type { DuplicateReport } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { useDisplayPath } from '../privacy';
import { Notice, ProgressBar, Section } from '../components/ui';
import { useT } from '../i18n';

const SIZES = [
  { label: '1 MB', value: 1_000_000 },
  { label: '10 MB', value: 10_000_000 },
  { label: '100 MB', value: 100_000_000 },
];

export function Duplicates() {
  const { session } = useStore();
  const display = useDisplayPath();
  const t = useT();
  const [roots, setRoots] = useState('');
  const [minBytes, setMinBytes] = useState(10_000_000);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Show the last search (from this page or Media & files) until a new one is run.
  useEffect(() => {
    api
      .latestDuplicates()
      .then((r) => setReport((cur) => cur ?? r))
      .catch(() => undefined);
  }, []);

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
      <Notice tone="info">{t('dup.notice')}</Notice>
      <Section title={t('common.search')}>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex min-w-64 flex-1 flex-col gap-1">
            {t('dup.folders')}
            <textarea
              className="input min-h-16 font-mono text-xs"
              dir="ltr"
              value={roots}
              onChange={(e) => setRoots(e.target.value)}
              placeholder={t('dup.foldersPlaceholder')}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t('dup.smallest')}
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
            {running ? t('dup.searching') : t('dup.find')}
          </button>
          {running && (
            <button className="btn" onClick={() => api.cancelDuplicates()}>
              {t('common.cancel')}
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
          title={t('dup.title', {
            count: report.totals.groups,
            size: bytes(report.totals.extraBytes),
          })}
          description={`${
            report.status === 'completed'
              ? t('dup.complete')
              : report.status === 'cancelled'
                ? t('dup.cancelled')
                : t('dup.stopped')
          } · ${t('dup.filesSeen', { n: report.stats.filesSeen.toLocaleString('en') })} · ${when(report.startedAt)} · ${duration(report.durationMs)}`}
        >
          {report.warnings.length > 0 && (
            <Notice tone="warning">
              {report.warnings.slice(0, 5).map((w) => (
                <div key={w}>{w}</div>
              ))}
            </Notice>
          )}
          {report.groups.length === 0 ? (
            <p className="muted text-sm">{t('dup.none')}</p>
          ) : (
            <table className="data tabular mt-2" aria-label={t('dup.table')}>
              <thead>
                <tr>
                  <th scope="col">{t('details.files')}</th>
                  <th scope="col">{t('dup.sizeEach')}</th>
                  <th scope="col">{t('dup.copies')}</th>
                  <th scope="col">{t('dup.extra')}</th>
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
                              <span className="muted">
                                {t('dup.changed', { when: when(f.mtime) })}
                              </span>
                              {session?.revealSupported && (
                                <button
                                  className="btn"
                                  onClick={() =>
                                    api
                                      .reveal(f.path)
                                      .then(() => setMsg(t('details.revealed')))
                                      .catch((e: Error) => setMsg(e.message))
                                  }
                                >
                                  {t('files.reveal')}
                                </button>
                              )}
                            </li>
                          ))}
                          {g.hardLinks.map((p) => (
                            <li key={p} className="muted">
                              <span className="font-mono break-all">{display(p)}</span>{' '}
                              {t('dup.hardLink')}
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
