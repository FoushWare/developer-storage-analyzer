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
import { Notice, PAGE_ACTIONS_ID, PAGE_STATUS_ID } from './components/ui';
import { Icon, type IconName } from './components/Icon';
import { bytes } from './format';
import { allowNavigation } from './navGuard';
import { SelectionBar } from './components/SelectionBar';
import { CleanupReview } from './components/CleanupReview';
import { PageBoundary, PageLoading } from './components/PageState';
import { LOCALES, useI18n, useT, type MessageKey } from './i18n';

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
  ['overview', 'nav.overview', 'overview', 'workspace'],
  ['scan', 'nav.scan', 'scan', 'workspace'],
  ['explorer', 'nav.explorer', 'explorer', 'storage'],
  ['projects', 'nav.projects', 'projects', 'storage'],
  ['media', 'nav.media', 'media', 'storage'],
  ['applications', 'nav.applications', 'applications', 'storage'],
  ['duplicates', 'nav.duplicates', 'duplicates', 'storage'],
  ['cleanup', 'nav.cleanup', 'cleanup', 'manage'],
  ['history', 'nav.history', 'history', 'manage'],
  ['settings', 'nav.settings', 'settings', 'manage'],
] as const satisfies ReadonlyArray<readonly [string, MessageKey, IconName, string]>;
type Page = (typeof PAGES)[number][0];
const GROUPS = [
  ['workspace', 'navGroup.workspace'],
  ['storage', 'navGroup.storage'],
  ['manage', 'navGroup.manage'],
] as const satisfies ReadonlyArray<readonly [string, MessageKey]>;
const COLLAPSE_KEY = 'dsa-sidebar-collapsed';

function usePage(): [Page, (p: string) => void] {
  const read = () => {
    const raw = location.hash.replace('#/', '');
    // Old links to the personal files page open Media & files, which replaced it.
    const h = (raw === 'personal' ? 'media' : raw) as Page;
    return PAGES.some(([k]) => k === h) ? h : 'overview';
  };
  const [page, setPage] = useState<Page>(read);
  const current = useRef(page);
  current.current = page;
  useEffect(() => {
    const fn = () => {
      const next = read();
      if (next !== current.current && !allowNavigation(next)) {
        // Stay on the page (unsaved changes): put the address back without a new entry.
        history.replaceState(null, '', `#/${current.current}`);
        return;
      }
      setPage(next);
    };
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  return [page, (p: string) => (location.hash = `#/${p}`)];
}

/** Disk usage in the sidebar: always visible, so the storage state is never a click away. */
function SidebarStatus() {
  const { disk, session } = useStore();
  const t = useT();
  if (!disk || session?.presentation) return null;
  const pct = Math.round((disk.usedBytes / Math.max(1, disk.totalBytes)) * 100);
  return (
    <div
      className="sidebar-status collapse-hide panel-quiet flex flex-col gap-1.5 p-3 text-xs"
      data-testid="sidebar-status"
    >
      <div className="flex items-center gap-1.5 font-medium">
        <Icon name="disk" size={14} className="subtle" />
        <span className="truncate">{t('shell.disk')}</span>
        <span className="tabular ms-auto">{pct}%</span>
      </div>
      <div className="meter" style={{ height: 6 }} aria-hidden="true">
        <span
          style={{
            width: `${pct}%`,
            background:
              pct >= 90 ? 'var(--critical)' : pct >= 75 ? 'var(--warning)' : 'var(--accent)',
          }}
        />
      </div>
      <div className="muted tabular">
        {t('shell.free', { free: bytes(disk.freeBytes), total: bytes(disk.totalBytes) })}
      </div>
    </div>
  );
}

function ThemeSwitch() {
  const { themePref, setTheme } = useStore();
  const t = useT();
  const opts = [
    ['system', 'monitor', t('settings.system')],
    ['light', 'sun', t('theme.light')],
    ['dark', 'moon', t('theme.dark')],
  ] as const;
  // Same three choices as Settings › Theme, so the two never disagree.
  return (
    <div className="seg seg-compact" role="group" aria-label={t('settings.theme')}>
      {opts.map(([m, icon, label]) => (
        <button
          key={m}
          type="button"
          aria-pressed={themePref === m}
          aria-label={label}
          onClick={() => setTheme(m)}
          title={label}
        >
          <Icon name={icon} size={15} />
        </button>
      ))}
    </div>
  );
}

/** English and العربية, each in its own language; switching keeps the page and its state. */
function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div
      className="seg seg-compact"
      role="group"
      aria-label={t('nav.language')}
      data-testid="language-toggle"
    >
      {LOCALES.map((l) => (
        <button
          key={l.id}
          type="button"
          lang={l.id}
          dir={l.dir}
          aria-pressed={locale === l.id}
          onClick={() => setLocale(l.id)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** The bar above every page: language, theme, privacy mode and Settings. */
function AppHeader({ page }: { page: Page }) {
  const { session, settings, setPrivacyMode } = useStore();
  const t = useT();
  const presentation = Boolean(session?.presentation);
  const privacy = Boolean(settings?.privacyMode) || presentation;
  return (
    <header className="app-header" data-testid="app-header">
      <span className="subtle hidden items-center gap-1.5 text-xs md:inline-flex">
        <Icon name="lock" size={13} />
        {t('header.local')}
      </span>
      <div className="ms-auto flex items-center gap-2">
        <LanguageToggle />
        <ThemeSwitch />
        <button
          type="button"
          className="icon-btn header-btn"
          onClick={() => setPrivacyMode(!privacy)}
          aria-pressed={privacy}
          disabled={presentation}
          aria-label={privacy ? t('privacy.on') : t('privacy.label')}
          title={presentation ? t('privacy.alwaysOnPresentation') : t('privacy.toggleHint')}
          data-testid="privacy-toggle"
        >
          <Icon name={privacy ? 'eyeOff' : 'eye'} size={17} />
        </button>
        <a
          href="#/settings"
          className="icon-btn header-btn"
          aria-label={t('nav.settings')}
          aria-current={page === 'settings' ? 'page' : undefined}
          title={t('nav.settings')}
        >
          <Icon name="settings" size={17} />
        </a>
      </div>
    </header>
  );
}

export function App() {
  const { session, authError, live, selection } = useStore();
  const [collapsed, setCollapsedState] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const setCollapsed = (v: boolean) => {
    setCollapsedState(v);
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0');
  };
  const scroller = useRef<HTMLDivElement>(null);
  const [page, go] = usePage();
  const [targetRevision, retarget] = useState(0);
  const t = useT();
  const { dir } = useI18n();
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
    if (!first.current) {
      scroller.current?.scrollTo({ top: 0 });
      document.getElementById('main')?.focus({ preventScroll: true });
    }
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
    <div className="shell">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2 focus:text-black"
      >
        {t('nav.skip')}
      </a>
      <aside className="sidebar" data-collapsed={collapsed} data-testid="sidebar">
        <div className="sidebar-brand flex items-center gap-2.5 px-3.5 pb-2 pt-4">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
            style={{ background: 'linear-gradient(135deg, #3b8cf0, #1f5fd0)', color: '#fff' }}
            aria-hidden="true"
          >
            <Icon name="layers" size={18} />
          </span>
          <div className="collapse-hide min-w-0">
            <div className="text-[13px] font-semibold leading-tight">{t('app.name')}</div>
            <div className="subtle text-[11px]">
              <span dir="ltr">v{session.version}</span> · {t('app.localOnly')}
            </div>
          </div>
        </div>
        <div className="sidebar-scroll">
          <nav aria-label={t('nav.main')}>
            {GROUPS.map(([g, label]) => (
              <div key={g} className="nav-group">
                <div className="nav-group-label t-eyebrow">{t(label)}</div>
                <ul className="flex flex-col gap-0.5">
                  {PAGES.filter((p) => p[3] === g).map(([k, label, icon]) => (
                    <li key={k}>
                      <a
                        href={`#/${k}`}
                        aria-current={page === k ? 'page' : undefined}
                        className={`nav-item ${page === k ? 'nav-active' : ''}`}
                        title={collapsed ? t(label) : undefined}
                      >
                        <Icon name={icon} size={17} />
                        <span className="nav-text">{t(label)}</span>
                        {k === 'cleanup' && selection.size > 0 && (
                          <span className="nav-badge tabular">
                            <span className="sr-only">: </span>
                            {selection.size}
                          </span>
                        )}
                        {k === 'scan' && live && (
                          <>
                            <span className="sr-only"> ({t('nav.scanRunning')})</span>
                            <span
                              aria-hidden="true"
                              className="ms-auto inline-block h-2 w-2 animate-pulse rounded-full"
                              style={{ background: 'var(--accent)' }}
                            />
                          </>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="sidebar-foot">
          <SidebarStatus />
          <button
            className="nav-item collapse-toggle"
            onClick={() => setCollapsed(!collapsed)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? t('shell.expand') : t('shell.collapse')}
            title={collapsed ? t('shell.expand') : t('shell.collapse')}
          >
            <Icon name="sidebar" size={17} className="rtl:-scale-x-100" />
            <span className="nav-text">{t('shell.collapse')}</span>
          </button>
        </div>
      </aside>
      <div className="content">
        <AppHeader page={page} />
        {session.isolatedHome && (
          <div
            role="status"
            className="bg-amber-100 px-3 py-1 text-center text-xs font-semibold text-amber-950"
          >
            {dir === 'rtl'
              ? 'جلسة معزولة · النتائج تخص مجلدًا بديلًا ولا تمثل ملفات الجهاز'
              : 'Isolated home · sample or alternate folder, not your actual home'}
          </div>
        )}
        <div className="content-scroll" ref={scroller}>
          <main id="main" tabIndex={-1} className="page outline-none">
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
            <header className="page-header">
              <div className="min-w-0">
                <h1 className="t-page">{pageTitle}</h1>
                {/* The Overview shows its scan status here instead of a subtitle. */}
                {page === 'overview' ? (
                  <div id={PAGE_STATUS_ID} className="mt-1" />
                ) : (
                  <p className="muted mt-0.5 text-sm">{t(`sub.${page}` as MessageKey)}</p>
                )}
              </div>
              <div id={PAGE_ACTIONS_ID} className="flex flex-wrap items-center gap-2" />
            </header>
            <PageBoundary key={`${page}:${attempt}`} onRetry={retry}>
              <Suspense fallback={<PageLoading label={pageTitle} onRetry={retry} />}>
                {page === 'overview' && <Overview go={go} />}
                {page === 'scan' && <Scan go={go} />}
                {page === 'cleanup' && <Cleanup go={go} />}
                {page === 'explorer' && <LAZY.explorer key={targetRevision} go={go} />}
                {page === 'projects' && <LAZY.projects go={go} />}
                {page === 'media' && <LAZY.media go={go} />}
                {page === 'applications' && <LAZY.applications />}
                {page === 'duplicates' && <LAZY.duplicates />}
                {page === 'history' && <LAZY.history />}
                {page === 'settings' && <LAZY.settings />}
              </Suspense>
            </PageBoundary>
          </main>
        </div>
        {page !== 'cleanup' && (
          <SelectionBar
            go={(p) => {
              if (p === page) retarget((n) => n + 1);
              else go(p);
            }}
          />
        )}
      </div>
      <CleanupReview />
    </div>
  );
}
