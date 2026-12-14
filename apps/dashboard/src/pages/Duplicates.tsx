import { useEffect, useMemo, useState } from 'react';
import type { Candidate, DuplicateReport } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { bytes, duration, when } from '../format';
import { useDisplayPath } from '../privacy';
import { Empty, Kpi, Notice, PageActions, ProgressBar } from '../components/ui';
import { Icon } from '../components/Icon';
import { MediaThumb } from '../components/MediaThumb';
import { useT } from '../i18n';

const SIZES = [
  { label: '1 MB', value: 1_000_000 },
  { label: '10 MB', value: 10_000_000 },
  { label: '100 MB', value: 100_000_000 },
];

const nameOf = (p: string) => p.split('/').pop() ?? p;

/**
 * Duplicate finder (#62, redesigned): choose folders and a minimum size, search, and read
 * the exact-match groups side by side. Report only: nothing is selected, moved or deleted
 * here, and no copy is presented as "the original".
 */
export function Duplicates() {
  const { session, scan } = useStore();
  const display = useDisplayPath();
  const t = useT();
  const [roots, setRoots] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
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

  // Files the latest scan also listed can show a local thumbnail (by its scan item).
  const byPath = useMemo(() => {
    const m = new Map<string, Candidate>();
    for (const c of scan?.candidates ?? []) if (c.media && c.path) m.set(c.path, c);
    return m;
  }, [scan]);

  const add = (v: string) => {
    const list = v
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    setRoots((cur) => [...new Set([...cur, ...list])]);
    setDraft('');
  };
  const useMedia = async () => {
    try {
      const r = await api.mediaLocations();
      setRoots((cur) => [...new Set([...cur, ...r.effective])]);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const start = async () => {
    setRunning(true);
    setError(null);
    try {
      const pending = draft.trim() ? [...roots, draft.trim()] : roots;
      if (draft.trim()) add(draft);
      setReport(await api.findDuplicates(pending.length ? pending : undefined, minBytes));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageActions>
        <button className="btn btn-primary" onClick={start} disabled={running}>
          <Icon name="duplicates" size={14} />
          {running ? t('dup.searching') : t('dup.find')}
        </button>
      </PageActions>
      <p className="subtle flex items-start gap-1.5 text-xs" role="note">
        <Icon name="shield" size={14} className="mt-0.5 shrink-0" />
        {t('dup.notice')}
      </p>

      <section className="card flex flex-col gap-4 p-4 md:p-5" aria-label={t('common.search')}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="dup-folder" className="t-section">
              {t('dup.foldersTitle')}
            </label>
            {roots.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5" aria-label={t('dup.foldersTitle')}>
                {roots.map((r) => (
                  <li key={r} className="chip py-1 ps-2.5" dir="ltr">
                    <Icon name="folder" size={13} className="subtle" />
                    <span className="max-w-72 truncate">{display(r)}</span>
                    <button
                      className="subtle hover:text-[var(--ink)]"
                      onClick={() => setRoots(roots.filter((x) => x !== r))}
                      aria-label={t('scanPage.removeAria', { path: display(r) })}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted text-xs">{t('dup.foldersPlaceholder')}</p>
            )}
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add(draft);
              }}
            >
              <input
                id="dup-folder"
                className="input min-w-56 flex-1 font-mono text-xs"
                dir="ltr"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="~/Movies · /Volumes/Photos"
                aria-label={t('dup.folders')}
              />
              <button className="btn" type="submit" disabled={!draft.trim()}>
                <Icon name="plus" size={14} />
                {t('scanPage.addFolder')}
              </button>
              <button className="btn btn-ghost" type="button" onClick={useMedia}>
                <Icon name="media" size={14} />
                {t('dup.useMedia')}
              </button>
            </form>
          </div>
          <div className="flex flex-col gap-2">
            <span className="t-section" id="dup-min">
              {t('dup.smallest')}
            </span>
            <div className="seg" role="radiogroup" aria-labelledby="dup-min">
              {SIZES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={minBytes === s.value}
                  onClick={() => setMinBytes(s.value)}
                  dir="ltr"
                >
                  ≥ {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {running && (
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <ProgressBar indeterminate />
            </div>
            <button className="btn btn-sm" onClick={() => api.cancelDuplicates()}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </section>

      {error && <Notice tone="error">{error}</Notice>}
      {msg && <Notice tone="info">{msg}</Notice>}
      {!report && !running && !error && (
        <Empty icon="duplicates" title={t('dup.emptyTitle')}>
          {t('dup.emptyBody')}
        </Empty>
      )}
      {report && (
        <section className="flex flex-col gap-3" aria-labelledby="dup-result">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="dup-result" className="t-section">
              {t('dup.title', {
                count: report.totals.groups,
                size: bytes(report.totals.extraBytes),
              })}
            </h2>
            <span className="muted text-xs">
              {report.status === 'completed'
                ? t('dup.complete')
                : report.status === 'cancelled'
                  ? t('dup.cancelled')
                  : t('dup.stopped')}{' '}
              · {when(report.startedAt)} · {duration(report.durationMs)}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kpi icon="duplicates" label={t('dup.groups')} value={report.totals.groups} />
            <Kpi
              icon="sparkle"
              tone="warning"
              label={t('dup.redundant')}
              value={bytes(report.totals.extraBytes)}
              hint={t('dup.redundantHint')}
            />
            <Kpi
              icon="file"
              tone="neutral"
              label={t('dup.filesLooked')}
              value={report.stats.filesSeen.toLocaleString('en')}
            />
          </div>
          {report.warnings.length > 0 && (
            <Notice tone="warning">
              {report.warnings.slice(0, 5).map((w) => (
                <div key={w}>{w}</div>
              ))}
            </Notice>
          )}
          {report.groups.length === 0 ? (
            <p className="muted card p-4 text-sm">{t('dup.none')}</p>
          ) : (
            <>
              <p className="subtle flex items-center gap-1.5 text-xs">
                <Icon name="info" size={13} />
                {t('dup.noOriginal')}
              </p>
              <ul className="flex flex-col gap-3" aria-label={t('dup.table')}>
                {report.groups.map((g) => (
                  <li key={`${g.hash}-${g.sizeBytes}`} className="card p-3 md:p-4">
                    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Icon name="duplicates" size={16} className="subtle" />
                      <h3 className="min-w-0 flex-1 truncate font-semibold" dir="auto">
                        {nameOf(g.files[0]!.path)}
                      </h3>
                      <span className="muted tabular text-xs">
                        {t('dup.groupLine', {
                          size: bytes(g.sizeBytes),
                          n: g.files.length,
                        })}
                      </span>
                      <span
                        className="chip tabular font-medium"
                        style={{ color: 'var(--warning-ink)' }}
                      >
                        {t('dup.extraShort', { size: bytes(g.extraBytes) })}
                      </span>
                    </div>
                    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {g.files.map((f, i) => {
                        const c = byPath.get(f.path);
                        return (
                          <li key={f.path} className="panel-quiet flex gap-3 p-2">
                            {c ? (
                              <MediaThumb c={c} className="h-16 w-24 shrink-0 rounded-md" />
                            ) : (
                              <span
                                className="media-thumb h-16 w-24 shrink-0 rounded-md"
                                aria-hidden="true"
                              >
                                <Icon name="file" size={22} strokeWidth={1.5} />
                              </span>
                            )}
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs">
                              <span className="font-medium">{t('dup.copyN', { n: i + 1 })}</span>
                              <span
                                className="muted break-all font-mono"
                                dir="ltr"
                                title={display(f.path)}
                              >
                                {display(f.path)}
                              </span>
                              <span className="subtle">
                                {t('dup.changed', { when: when(f.mtime) })}
                              </span>
                              {session?.revealSupported && (
                                <button
                                  className="linklike self-start"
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
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    {g.hardLinks.length > 0 && (
                      <ul className="muted mt-2 text-xs">
                        {g.hardLinks.map((p) => (
                          <li key={p}>
                            <span className="break-all font-mono" dir="ltr">
                              {display(p)}
                            </span>{' '}
                            {t('dup.hardLink')}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}
