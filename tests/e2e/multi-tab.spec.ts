import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { startDashboard, type Dashboard } from './launch-helper.ts';

/**
 * Many dashboard tabs in one browser (#109). Browsers allow 6 connections to one host;
 * with one never-ending event stream per tab, 6 tabs used them all and every page that
 * still had to be fetched stayed on "Loading…" forever. All tabs of a browser now share
 * one stream, so any number of tabs keeps working.
 */
test.describe.configure({ mode: 'serial' });

const TABS = 8;
const LAZY_PAGES: Array<[string, string]> = [
  ['explorer', 'Explorer'],
  ['projects', 'Projects'],
  ['media', 'Media & files'],
  ['applications', 'Applications'],
  ['duplicates', 'Duplicates'],
  ['history', 'History'],
  ['settings', 'Settings'],
];

let d: Dashboard;
let ctx: BrowserContext;
let pages: Page[] = [];
test.beforeAll(async ({ browser }) => {
  d = await startDashboard();
  ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1280, height: 800 },
  });
});
test.afterAll(async () => {
  await ctx?.close();
  await d?.close();
});

const streams = async () => {
  let n = 0;
  for (const p of pages)
    n += await p.evaluate(() => (window as unknown as { __dsaStreams?: number }).__dsaStreams ?? 0);
  return n;
};

test(`${TABS} tabs open together and share one live-update connection`, async () => {
  for (let i = 0; i < TABS; i++) {
    const p = await ctx.newPage();
    await p.goto('/#/overview');
    await expect(p.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
    pages.push(p);
  }
  // Exactly one event stream for the whole browser, however many tabs.
  await expect.poll(streams, { timeout: 10_000 }).toBe(1);
});

test('every page loads in every tab, including the last one opened', async () => {
  // The newest tab first: with the old behaviour it was the one that never loaded.
  for (const p of [...pages].reverse()) {
    for (const [hash, title] of LAZY_PAGES) {
      await p.evaluate((h) => (location.hash = `#/${h}`), hash);
      await expect(p.getByRole('heading', { name: title, level: 1 })).toBeVisible();
      await expect(p.getByText(/^Loading /)).toHaveCount(0, { timeout: 10_000 });
      await expect(p.getByTestId('page-problem')).toHaveCount(0);
    }
  }
});

test('a scan started in one tab reaches every other tab, and the panel is fresh', async () => {
  const [first, last] = [pages[0]!, pages.at(-1)!];
  for (const p of pages) await p.evaluate(() => (location.hash = '#/overview'));
  const before = await last.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const r = await fetch('/api/scans/latest', { headers: { 'X-DSA-CSRF': csrfToken } });
    return r.ok ? (await r.json()).scanId : null;
  });
  await expect(first.getByRole('button', { name: 'Rescan', exact: true })).toBeEnabled({
    timeout: 30_000,
  });
  await first.getByRole('button', { name: 'Rescan', exact: true }).click();
  // The other tab, which holds no stream of its own, shows the new result.
  await expect
    .poll(
      async () => {
        const id = await last
          .getByTestId('scan-summary')
          .getAttribute('data-scan-id', { timeout: 1000 })
          .catch(() => null);
        return id !== null && id !== before;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(last.getByTestId('scan-summary')).toHaveAttribute('data-kind', 'developer');
  await expect(last.getByTestId('live-scan')).toHaveCount(0);
});

test('closing the tab that holds the connection hands it to another tab', async () => {
  const holder: Page[] = [];
  for (const p of pages)
    if (await p.evaluate(() => (window as unknown as { __dsaStreams?: number }).__dsaStreams))
      holder.push(p);
  expect(holder).toHaveLength(1);
  await holder[0]!.close();
  pages = pages.filter((p) => p !== holder[0]);
  await expect.poll(streams, { timeout: 10_000 }).toBe(1);
});

test('a hidden tab gives the connection up and catches up when shown again', async () => {
  const holderIdx: number[] = [];
  for (const [i, p] of pages.entries())
    if (await p.evaluate(() => (window as unknown as { __dsaStreams?: number }).__dsaStreams))
      holderIdx.push(i);
  const holder = pages[holderIdx[0]!]!;
  const hide = (p: Page, hidden: boolean) =>
    p.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (h ? 'hidden' : 'visible'),
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(holder, true);
  await expect
    .poll(() =>
      holder.evaluate(() => (window as unknown as { __dsaStreams?: number }).__dsaStreams ?? 0),
    )
    .toBe(0);
  // Another visible tab took it over.
  await expect.poll(streams, { timeout: 10_000 }).toBe(1);
  await hide(holder, false);
  await expect(holder.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await expect.poll(streams, { timeout: 10_000 }).toBe(1);
});
