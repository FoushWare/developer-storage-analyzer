import { useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { Overview } from './pages/Overview';
import { Scan } from './pages/Scan';
import { Explorer } from './pages/Explorer';
import { Projects } from './pages/Projects';
import { Personal } from './pages/Personal';
import { Cleanup } from './pages/Cleanup';
import { HistoryPage } from './pages/History';
import { Applications } from './pages/Applications';
import { Duplicates } from './pages/Duplicates';
import { SettingsPage } from './pages/SettingsPage';
import { Notice } from './components/ui';

const PAGES = [
  ['overview', 'Overview'],
  ['scan', 'Scan'],
  ['explorer', 'Explorer'],
  ['projects', 'Projects'],
  ['personal', 'Personal files'],
  ['applications', 'Applications'],
  ['duplicates', 'Duplicates'],
  ['cleanup', 'Cleanup'],
  ['history', 'History'],
  ['settings', 'Settings'],
] as const;
type Page = (typeof PAGES)[number][0];

function usePage(): [Page, (p: string) => void] {
  const read = () => {
    const h = location.hash.replace('#/', '') as Page;
    return PAGES.some(([k]) => k === h) ? h : 'overview';
  };
  const [page, setPage] = useState<Page>(read);
  useEffect(() => {
    const fn = () => setPage(read());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  return [page, (p: string) => (location.hash = `#/${p}`)];
}

export function App() {
  const { session, authError, live, selection, theme, setTheme, settings, setPrivacyMode } =
    useStore();
  const presentation = Boolean(session?.presentation);
  const privacy = Boolean(settings?.privacyMode) || presentation;
  const [page, go] = usePage();

  const first = useRef(true);
  useEffect(() => {
    document.title = `${PAGES.find(([k]) => k === page)?.[1]} · Developer Storage Analyzer`;
    // Move focus to the new page content on navigation (not on initial load) for screen readers.
    if (!first.current) document.getElementById('main')?.focus();
    first.current = false;
  }, [page]);

  if (authError)
    return (
      <main className="mx-auto mt-24 max-w-lg p-4">
        <Notice tone="error">
          {authError === 'unauthorized' ? (
            <>
              <strong>Not signed in.</strong> For your safety the dashboard only opens from the
              one-time link printed by <code>developer-storage-analyzer dashboard</code>. Run the
              command again and open the new link.
            </>
          ) : (
            authError
          )}
        </Notice>
      </main>
    );
  if (!session) return <main className="muted p-8">Loading…</main>;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2"
      >
        Skip to content
      </a>
      <nav
        aria-label="Main"
        className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b p-2 md:w-56 md:flex-col md:border-b-0 md:border-r md:p-4"
        style={{ borderColor: 'var(--hair)', background: 'var(--surface)' }}
      >
        <div className="mb-0 hidden px-2 pb-4 md:block">
          <div className="text-sm font-semibold">Developer Storage Analyzer</div>
          <div className="muted text-xs">v{session.version} · local only</div>
        </div>
        {PAGES.map(([k, label]) => (
          <a
            key={k}
            href={`#/${k}`}
            aria-current={page === k ? 'page' : undefined}
            className="whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium"
            style={
              page === k
                ? { background: 'var(--surface-2)', color: 'var(--ink)' }
                : { color: 'var(--ink-2)' }
            }
          >
            {label}
            {k === 'cleanup' && selection.size > 0 && (
              <span
                className="ml-1 rounded-full px-1.5 text-xs"
                style={{ background: 'var(--accent)', color: '#fff' }}
              >
                {selection.size}
              </span>
            )}
            {k === 'scan' && live && <span className="sr-only"> (scan running)</span>}
            {k === 'scan' && live && (
              <span aria-hidden="true" className="ml-1" style={{ color: 'var(--accent)' }}>
                ●
              </span>
            )}
          </a>
        ))}
        <div className="flex shrink-0 items-center gap-1 md:mt-auto md:flex-col md:items-stretch md:gap-2 md:px-2 md:pt-4">
          <button
            className="btn whitespace-nowrap md:w-full md:justify-center"
            onClick={() => setPrivacyMode(!privacy)}
            aria-pressed={privacy}
            disabled={presentation}
            title={
              presentation
                ? 'Always on in presentation mode (dsa dashboard --presentation)'
                : 'Mask user names and home paths for screen sharing and recordings'
            }
          >
            <span aria-hidden="true">{privacy ? '◉' : '○'}</span>
            Privacy{privacy ? ' on' : ''}
          </button>
          <button
            className="btn whitespace-nowrap md:w-full md:justify-center"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? '☀ Light' : '☾ Dark'}
          </button>
        </div>
      </nav>
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none md:p-6">
        {session.supportLevel !== 'supported' && (
          <div className="mb-4">
            <Notice tone="warning">
              Running on {session.platform}: support is experimental and unverified. macOS-specific
              scanners are skipped.
            </Notice>
          </div>
        )}
        <h1 className="mb-4 text-xl font-semibold">{PAGES.find(([k]) => k === page)?.[1]}</h1>
        {page === 'overview' && <Overview go={go} />}
        {page === 'scan' && <Scan />}
        {page === 'explorer' && <Explorer go={go} />}
        {page === 'projects' && <Projects go={go} />}
        {page === 'personal' && <Personal go={go} />}
        {page === 'cleanup' && <Cleanup go={go} />}
        {page === 'applications' && <Applications />}
        {page === 'duplicates' && <Duplicates />}
        {page === 'history' && <HistoryPage />}
        {page === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}
