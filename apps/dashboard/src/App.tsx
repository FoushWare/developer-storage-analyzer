import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { useStore } from './store';
import { Overview } from './pages/Overview';
import { Scan } from './pages/Scan';
import { Cleanup } from './pages/Cleanup';
import { Notice } from './components/ui';
import { SelectionBar } from './components/SelectionBar';
import { CleanupReview } from './components/CleanupReview';
import { PageBoundary, PageLoading } from './components/PageState';
import { LanguageSwitch, useT, type MessageKey } from './i18n';

// Pages other than Overview, Scan and Cleanup load on first visit, so the first screen
// downloads and parses less JavaScript (charts live only in Explorer and History). Once
// the first screen is shown they are fetched in the background (warmPages), so opening a
// tab later needs no request at all (#109).
const LOADERS = {
  explorer: () => import('./pages/Explorer').then((m) => ({ default: m.Explorer })),
  projects: () => import('./pages/Projects').then((m) => ({ default: m.Projects })),
  media: () => import('./pages/Media').then((m) => ({ default: m.Media })),
  history: () => import('./pages/History').then((m) => ({ default: m.HistoryPage })),
  applications: () => import('./pages/Applications').then((m) => ({ default: m.Applications })),
  duplicates: () => import('./pages/Duplicates').then((m) => ({ default: m.Duplicates })),
  settings: () => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
};
type LazyPage = keyof typeof LOADERS;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LAZY = {} as Record<LazyPage, LazyExoticComponent<ComponentType<any>>>;
let retries = 0;
/**
 * Load a page. Browsers remember a failed module download for the page's lifetime and
 * reject every later import of that address without asking the server again, so a
 * retry imports the same file under a new address (?retry=N). Shared code keeps its
 * own address, so the store and other singletons stay shared.
 */
async function loadPage(p: LazyPage, retry: number) {
  try {
    return await LOADERS[p]();
  } catch (error) {
    const url = /https?:\/\/\S+?\.js\b/.exec(String((error as Error)?.message ?? ''))?.[0];
    if (!retry || !url || new URL(url).origin !== location.origin) throw error;
    const m = (await import(/* @vite-ignore */ `${url}?retry=${retry}`)) as Record<string, unknown>;
    const name = {
      explorer: 'Explorer',
      projects: 'Projects',
      media: 'Media',
      history: 'HistoryPage',
      applications: 'Applications',
      duplicates: 'Duplicates',
      settings: 'SettingsPage',
    }[p];
    return { default: m[name] as ComponentType };
  }
}
/** (Re)create a lazy page. React keeps a failed import for good, so Retry needs a new one. */
const makeLazy = (p: LazyPage, retry = 0) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (LAZY[p] = lazy(() => loadPage(p, retry) as Promise<{ default: ComponentType<any> }>));
for (const p of Object.keys(LOADERS) as LazyPage[]) makeLazy(p);
const isLazy = (p: string): p is LazyPage => p in LOADERS;

/** Fetch every lazy page in the background, after the first screen, when the browser is idle. */
function warmPages() {
  for (const load of Object.values(LOADERS)) load().catch(() => undefined);
}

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
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    if (isLazy(page)) makeLazy(page, ++retries);
    setAttempt((a) => a + 1);
  };

  const signedIn = Boolean(session);
  useEffect(() => {
    if (!signedIn) return;
    const idle = (fn: () => void) =>
      'requestIdleCallback' in window
        ? window.requestIdleCallback(fn, { timeout: 4000 })
        : setTimeout(fn, 0);
    const id = setTimeout(() => idle(warmPages), 1500);
    return () => clearTimeout(id);
  }, [signedIn]);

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
        <PageBoundary key={`${page}:${attempt}`} onRetry={retry}>
          <Suspense fallback={<PageLoading label={pageTitle} onRetry={retry} />}>
            {page === 'overview' && <Overview go={go} />}
            {page === 'scan' && <Scan />}
            {page === 'cleanup' && <Cleanup go={go} />}
            {page === 'explorer' && <LAZY.explorer go={go} />}
            {page === 'projects' && <LAZY.projects go={go} />}
            {page === 'media' && <LAZY.media go={go} />}
            {page === 'applications' && <LAZY.applications />}
            {page === 'duplicates' && <LAZY.duplicates />}
            {page === 'history' && <LAZY.history />}
            {page === 'settings' && <LAZY.settings />}
          </Suspense>
        </PageBoundary>
        {page !== 'cleanup' && <SelectionBar />}
      </main>
      <CleanupReview />
    </div>
  );
}
