import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { Overview } from './pages/Overview';
import { Scan } from './pages/Scan';
import { Cleanup } from './pages/Cleanup';
import { Notice } from './components/ui';
import { SelectionBar } from './components/SelectionBar';
import { CleanupReview } from './components/CleanupReview';
import { LanguageSwitch, useT, type MessageKey } from './i18n';

// Pages other than Overview, Scan and Cleanup load on first visit, so the first screen
// downloads and parses less JavaScript (charts live only in Explorer and History).
const Explorer = lazy(() => import('./pages/Explorer').then((m) => ({ default: m.Explorer })));
const Projects = lazy(() => import('./pages/Projects').then((m) => ({ default: m.Projects })));
const Media = lazy(() => import('./pages/Media').then((m) => ({ default: m.Media })));
const HistoryPage = lazy(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const Applications = lazy(() =>
  import('./pages/Applications').then((m) => ({ default: m.Applications })),
);
const Duplicates = lazy(() =>
  import('./pages/Duplicates').then((m) => ({ default: m.Duplicates })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

const PAGES = [
  ['overview', 'nav.overview'],
  ['scan', 'nav.scan'],
  ['explorer', 'nav.explorer'],
  ['projects', 'nav.projects'],
  ['media', 'nav.media'],
  ['applications', 'nav.applications'],
  ['duplicates', 'nav.duplicates'],
  ['cleanup', 'nav.cleanup'],
  ['history', 'nav.history'],
  ['settings', 'nav.settings'],
] as const satisfies ReadonlyArray<readonly [string, MessageKey]>;
type Page = (typeof PAGES)[number][0];

function usePage(): [Page, (p: string) => void] {
  const read = () => {
    const raw = location.hash.replace('#/', '');
    // Old links to the personal files page open Media & files, which replaced it.
    const h = (raw === 'personal' ? 'media' : raw) as Page;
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
  const t = useT();
  const pageTitle = t(PAGES.find(([k]) => k === page)?.[1] ?? 'nav.overview');

  const first = useRef(true);
  useEffect(() => {
    document.title = `${pageTitle} · ${t('app.name')}`;
    // Move focus to the new page content on navigation (not on initial load) for screen readers.
    if (!first.current) document.getElementById('main')?.focus();
    first.current = false;
  }, [page, pageTitle, t]);

  if (authError)
    return (
      <main className="mx-auto mt-24 max-w-lg p-4">
        <Notice tone="error">
          {authError === 'unauthorized' ? (
            <>
              <strong>{t('auth.notSignedIn')}</strong> {t('auth.onlyFromLink')}{' '}
              <code dir="ltr">developer-storage-analyzer dashboard</code>
              {t('auth.runAgain')}
            </>
          ) : (
            authError
          )}
        </Notice>
      </main>
    );
  if (!session) return <main className="muted p-8">{t('common.loading')}</main>;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2"
      >
        {t('nav.skip')}
      </a>
      <nav
        aria-label={t('nav.main')}
        className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b p-2 md:w-56 md:flex-col md:border-b-0 md:border-e md:p-4"
        style={{ borderColor: 'var(--hair)', background: 'var(--surface)' }}
      >
        <div className="mb-0 hidden px-2 pb-4 md:block">
          <div className="text-sm font-semibold">{t('app.name')}</div>
          <div className="muted text-xs">
            <span dir="ltr">v{session.version}</span> · {t('app.localOnly')}
          </div>
        </div>
        {PAGES.map(([k, label]) => (
          <a
            key={k}
            href={`#/${k}`}
            aria-current={page === k ? 'page' : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${page === k ? 'nav-active' : ''}`}
            style={page === k ? undefined : { color: 'var(--ink-2)' }}
          >
            {t(label)}
            {k === 'cleanup' && selection.size > 0 && (
              <span
                className="ms-1 rounded-full px-1.5 text-xs"
                style={{ background: 'var(--accent)', color: '#fff' }}
              >
                {selection.size}
              </span>
            )}
            {k === 'scan' && live && <span className="sr-only"> ({t('nav.scanRunning')})</span>}
            {k === 'scan' && live && (
              <span aria-hidden="true" className="ms-1" style={{ color: 'var(--accent)' }}>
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
            title={presentation ? t('privacy.alwaysOnPresentation') : t('privacy.toggleHint')}
          >
            <span aria-hidden="true">{privacy ? '◉' : '○'}</span>
            {privacy ? t('privacy.on') : t('privacy.label')}
          </button>
          <button
            className="btn whitespace-nowrap md:w-full md:justify-center"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
          >
            {theme === 'dark' ? `☀ ${t('theme.light')}` : `☾ ${t('theme.dark')}`}
          </button>
          <LanguageSwitch className="md:w-full" />
        </div>
      </nav>
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none md:p-6">
        {session.supportLevel !== 'supported' && (
          <div className="mb-4">
            <Notice tone="warning">
              {session.cleanupSupported === false
                ? t('platform.readOnly', {
                    platform: session.platform === 'win32' ? 'Windows' : session.platform,
                  })
                : t('platform.experimental', { platform: session.platform })}
            </Notice>
          </div>
        )}
        <h1 className="mb-4 text-xl font-semibold">{pageTitle}</h1>
        <Suspense fallback={<p className="muted text-sm">{t('common.loading')}</p>}>
          {page === 'overview' && <Overview go={go} />}
          {page === 'scan' && <Scan />}
          {page === 'explorer' && <Explorer go={go} />}
          {page === 'projects' && <Projects go={go} />}
          {page === 'media' && <Media go={go} />}
          {page === 'cleanup' && <Cleanup go={go} />}
          {page === 'applications' && <Applications />}
          {page === 'duplicates' && <Duplicates />}
          {page === 'history' && <HistoryPage />}
          {page === 'settings' && <SettingsPage />}
        </Suspense>
        {page !== 'cleanup' && <SelectionBar />}
      </main>
      <CleanupReview />
    </div>
  );
}
