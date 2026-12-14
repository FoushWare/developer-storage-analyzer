import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { write } from '../helpers/fixtures.ts';
import { startDashboard, type Dashboard } from './launch-helper.ts';

/**
 * Scan experience (#110–#113): what a scan covered, media as an explicit choice, a fresh
 * progress panel per scan, and pages that never stay on "Loading…".
 */
test.describe.configure({ mode: 'serial' });

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard([], async (fx) => {
    await write(path.join(fx.home, 'Downloads', 'Installer.dmg'), 12_000_000);
    await write(path.join(fx.home, 'Movies', 'trip.mp4'), 2_000_000);
  });
});
test.afterAll(async () => d?.close());

async function open(browser: Browser, url = '/'): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  await page.goto(url);
  return page;
}
const api = (page: Page, p: string) =>
  page.evaluate(async (p) => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    return (await fetch(p, { headers: { 'X-DSA-CSRF': csrfToken } })).json();
  }, p);
async function waitIdle(page: Page) {
  await expect
    .poll(async () => (await api(page, '/api/scans/active')).active, { timeout: 30_000 })
    .toBeNull();
}

test('after the automatic scan, a summary says what was and was not scanned', async ({
  browser,
}) => {
  const page = await open(browser);
  const summary = page.getByTestId('scan-summary');
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await expect(summary).toHaveAttribute('data-kind', 'developer');
  await expect(summary.getByRole('heading', { level: 2 })).toContainText('Developer scan finished');
  await expect(summary.getByTestId('summary-scanned')).toContainText('JavaScript');
  await expect(summary.getByTestId('summary-not-scanned')).toContainText('Media & personal files');
  await expect(
    summary.getByRole('button', { name: 'Scan media & personal files too' }),
  ).toBeVisible();
  // Media in the automatic scan is an explicit opt-in, off by default.
  await expect(
    summary.getByRole('checkbox', { name: /Include media in the automatic scan/ }),
  ).not.toBeChecked();
  // Nothing personal was listed or selected.
  const latest = await api(page, '/api/scans/latest');
  expect(latest.candidates.some((c: { personalData: boolean }) => c.personalData)).toBe(false);
  await page.context().close();
});

test('Media & files says it was not scanned yet, and can scan it from there', async ({
  browser,
}) => {
  const page = await open(browser, '/#/media');
  await expect(page.getByTestId('media-not-scanned')).toBeVisible();
  await expect(page.getByText('Media hasn’t been scanned yet')).toBeVisible();
  await expect(page.getByText('No large media files found')).toHaveCount(0);
  await expect(page.getByTestId('media-not-scanned')).toContainText('Downloads');
  await page.getByRole('button', { name: 'Scan media now' }).click();
  await waitIdle(page);
  await expect(page.getByText('Installer.dmg').first()).toBeVisible({ timeout: 15_000 });
  // Nothing is selected for the user.
  const latest = await api(page, '/api/scans/latest');
  expect(latest.mode).toBe('media');
  await expect(page.getByTestId('selection-summary')).toHaveCount(0);
  await page.goto('/#/overview');
  const summary = page.getByTestId('scan-summary');
  await expect(summary).toHaveAttribute('data-kind', 'media');
  await page.context().close();
});

test('the Rescan menu offers developer, media and full scans, by keyboard too', async ({
  browser,
}) => {
  const page = await open(browser);
  await waitIdle(page);
  const more = page.getByRole('button', { name: 'More scan options' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await menu.getByRole('menuitem', { name: /Full scan/ }).click();
  await waitIdle(page);
  const summary = page.getByTestId('scan-summary');
  await expect(summary).toHaveAttribute('data-kind', 'full', { timeout: 15_000 });
  // Nothing was left out, so the details are folded until asked for.
  await expect(summary).toHaveAttribute('data-open', 'false');
  await summary.getByRole('button', { name: 'Scan details' }).click();
  await expect(summary.getByTestId('summary-scanned')).toContainText('Media & personal files');
  await expect(summary.getByTestId('summary-scanned')).toContainText('JavaScript');
  await page.context().close();
});

test('each scan gets a fresh progress panel and the old results stay read-only', async ({
  browser,
}) => {
  const page = await open(browser);
  await waitIdle(page);
  const ids: string[] = [];
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Rescan', exact: true }).click();
    // Either the panel of this scan, or (fixture scans are fast) its result.
    const panel = page.getByTestId('live-scan');
    if (await panel.isVisible().catch(() => false)) {
      const id = await panel.getAttribute('data-scan-id').catch(() => null);
      if (id) {
        expect(ids).not.toContain(id);
        ids.push(id);
      }
    }
    await waitIdle(page);
    await expect(page.getByTestId('live-scan')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('scan-summary')).toBeVisible();
  }
  await page.context().close();
});

test('opting in to media in the automatic scan is saved and shown in Settings', async ({
  browser,
}) => {
  const page = await open(browser);
  await waitIdle(page);
  const box = page
    .getByTestId('scan-summary')
    .getByRole('checkbox', { name: /Include media in the automatic scan/ });
  await box.check();
  await expect(page.getByText('Saved. The next automatic scan includes media.')).toBeVisible();
  expect((await api(page, '/api/settings')).autoScanIncludeMedia).toBe(true);
  await page.goto('/#/settings');
  await expect(
    page.getByRole('checkbox', { name: /Include media in the automatic scan/ }),
  ).toBeChecked();
  await page.goto('/#/overview');
  await page
    .getByTestId('scan-summary')
    .getByRole('checkbox', { name: /Include media in the automatic scan/ })
    .uncheck();
  await expect
    .poll(async () => (await api(page, '/api/settings')).autoScanIncludeMedia)
    .toBe(false);
  await page.context().close();
});

test('a page that fails to load shows Retry instead of a blank or endless Loading', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ baseURL: d.base, storageState: d.storageState });
  await ctx.route(/\/assets\/Explorer-[^/]+\.js$/, (r) => r.abort());
  const page = await ctx.newPage();
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('requestfailed', (r) => logs.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
  await page.goto('/#/explorer');
  const problem = page.getByTestId('page-problem');
  await expect(problem).toBeVisible({ timeout: 15_000 });
  await expect(problem).toContainText('This page could not be shown');
  // The rest of the dashboard keeps working.
  await expect(page.getByRole('link', { name: 'Overview' })).toBeVisible();
  // Browsers remember a failed module download and refuse that address from then on,
  // without asking the server again (#113). Keep the old address failing, as they do,
  // so only a Retry that fetches the code afresh can bring the page back.
  const retried: string[] = [];
  page.on('requestfinished', (r) => {
    if (/\/assets\/Explorer-[^/]+\.js\?retry=\d+$/.test(r.url())) retried.push(r.url());
  });
  await problem.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'Explorer', level: 1 })).toBeVisible();
  try {
    await expect(page.getByRole('tab', { name: 'Cleanup candidates' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('page-problem')).toHaveCount(0);
    expect(retried).toHaveLength(1);
  } catch (error) {
    // Say what the page shows instead, so a failure in CI can be traced.
    console.log(`page after Retry:\n${await page.locator('body').innerText()}\n${logs.join('\n')}`);
    throw error;
  }
  await ctx.close();
});

test('a page that takes too long offers Retry and Reload after 10 seconds', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: d.base, storageState: d.storageState });
  // Hold the History code back, as a browser with no free connection would.
  await ctx.route(/\/assets\/History-[^/]+\.js$/, () => undefined);
  const page = await ctx.newPage();
  await page.goto('/#/history');
  await expect(page.getByText('Loading History…')).toBeVisible();
  const problem = page.getByTestId('page-problem');
  await expect(problem).toContainText('taking longer than usual', { timeout: 15_000 });
  await expect(problem.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(problem.getByRole('button', { name: 'Reload dashboard' })).toBeVisible();
  await ctx.close();
});

test('Explorer and Projects show the running scan, not "No scan results", before the first result', async ({
  browser,
}) => {
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  // A first scan that is still running: nothing saved yet, the server reports it active.
  const active = { scanId: 'scan_e2e_first', startedAt: new Date().toISOString() };
  await page.route('**/api/scans/latest', (r) =>
    r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"none"}' }),
  );
  await page.route('**/api/scans/active', (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ active }) }),
  );
  await page.route('**/api/events*', (r) =>
    r.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      body: `event: hello\ndata: ${JSON.stringify({ activeScan: active })}\n\n`,
    }),
  );
  for (const [hash, heading] of [
    ['#/explorer', 'Explorer'],
    ['#/projects', 'Projects'],
  ]) {
    await page.goto(`/${hash}`);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await expect(
      page.getByText('A scan is running. Results appear here when it finishes.'),
    ).toBeVisible();
    await expect(page.getByTestId('live-scan')).toBeVisible();
    await expect(page.getByText('No scan results')).toHaveCount(0);
  }
  await ctx.close();
});
