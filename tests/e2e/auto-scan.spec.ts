import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startDashboard, type Dashboard } from './launch-helper.ts';

/**
 * Scan on launch and the recommended selection, against a separate fixture dashboard
 * with default settings. Nothing here may start a cleanup.
 */
test.describe.configure({ mode: 'serial' });

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard();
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

test('opening the dashboard starts one read-only scan from the Overview', async ({ browser }) => {
  const page = await open(browser);
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  // Either the live scan hero or (fixture scans are fast) its results.
  await expect(
    page.getByText(/Scanning your developer storage|Recommended cleanup/).first(),
  ).toBeVisible({ timeout: 30_000 });
  await waitIdle(page);
  await expect(page.getByTestId('recommended-summary')).toBeVisible();
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-state', 'completed');
  // What the launch scan covered is in the report on the Scan page.
  await page.getByTestId('scan-status').getByRole('button', { name: 'View report' }).click();
  await expect(page.getByTestId('scan-report').getByTestId('launch-scope')).toContainText(
    'Media locations:',
  );
  // Refresh and a second tab join the launch scan instead of starting another one.
  await page.reload();
  const second = await open(browser);
  await expect(second.getByTestId('recommended-summary')).toBeVisible();
  const history = await api(page, '/api/history');
  expect(history.scans).toHaveLength(1);
  expect(history.cleanups).toHaveLength(0);
  expect(await fs.stat(path.join(d.fx.projects, 'rusty', 'target'))).toBeTruthy();
  await second.context().close();
  await page.context().close();
});

/** After a Smart Scan the Explorer opens on All storage; cleanup candidates are one tab away. */
async function toCandidates(page: Page) {
  await page.getByRole('tab', { name: /^Cleanup candidates/ }).click();
}

test('only verified low-risk items are preselected, and marked as recommended', async ({
  browser,
}) => {
  const page = await open(browser, '/#/explorer');
  await toCandidates(page);
  await page.getByLabel('Search', { exact: true }).fill('rusty');
  const rusty = page.getByRole('checkbox', { name: 'Select rusty/target' });
  await expect(rusty).toBeChecked();
  await expect(page.getByText('★ Recommended').first()).toBeVisible();
  // shared with the pnpm store (hard links): low risk but not recommended
  await page.getByLabel('Search', { exact: true }).fill('web-app/node_modules');
  await expect(
    page.getByRole('checkbox', { name: 'Select web-app/node_modules' }),
  ).not.toBeChecked();
  // high risk, protected and AI models are never preselected
  await page.getByLabel('Search', { exact: true }).fill('Archives');
  await expect(page.getByRole('checkbox', { name: 'Select Xcode Archives' })).not.toBeChecked();
  await page.getByLabel('Search', { exact: true }).fill('Hugging Face');
  await expect(page.getByRole('checkbox', { name: /Select Hugging Face/ })).not.toBeChecked();
  await page.getByLabel('Search', { exact: true }).fill('Claude Code');
  await expect(page.getByRole('checkbox', { name: 'Select Claude Code data' })).not.toBeChecked();
  const scan = await api(page, '/api/scans/latest');
  for (const c of scan.candidates.filter(
    (x: { recommendation: { recommended: boolean } }) => x.recommendation.recommended,
  ))
    expect(c.risk).toBe('low');
  await page.context().close();
});

test('a deselected recommendation stays deselected across reloads and rescans', async ({
  browser,
}) => {
  const page = await open(browser, '/#/explorer');
  await toCandidates(page);
  await page.getByLabel('Search', { exact: true }).fill('rusty');
  const rusty = page.getByRole('checkbox', { name: 'Select rusty/target' });
  await rusty.uncheck();
  await expect(page.getByText('Excluded by you')).toBeVisible();
  await page.reload();
  await toCandidates(page);
  await page.getByLabel('Search', { exact: true }).fill('rusty');
  await expect(page.getByRole('checkbox', { name: 'Select rusty/target' })).not.toBeChecked();
  // An item the user adds by hand (not recommended) must survive the rescan too.
  await page.getByLabel('Search', { exact: true }).fill('web-app/node_modules');
  await page.getByRole('checkbox', { name: 'Select web-app/node_modules' }).check();
  // Rescan from the Overview
  await page.goto('/#/overview');
  const before = (await api(page, '/api/scans/latest')).scanId;
  await page.getByRole('button', { name: 'Rescan' }).click();
  await expect
    .poll(async () => (await api(page, '/api/scans/latest')).scanId, { timeout: 30_000 })
    .not.toBe(before);
  await waitIdle(page);
  await page.goto('/#/explorer');
  await toCandidates(page);
  await page.getByLabel('Search', { exact: true }).fill('rusty');
  await expect(page.getByRole('checkbox', { name: 'Select rusty/target' })).not.toBeChecked();
  await page.getByLabel('Search', { exact: true }).fill('web-app/node_modules');
  await expect(page.getByRole('checkbox', { name: 'Select web-app/node_modules' })).toBeChecked();
  await page.getByLabel('Search', { exact: true }).fill('rusty');
  // An explicit "Select recommended" brings it back.
  await page.getByRole('button', { name: /Select recommended/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Select rusty/target' })).toBeChecked();
  await page.getByRole('button', { name: 'Select none' }).click();
  await expect(page.getByTestId('selection-summary').first()).toHaveText(/^0 selected/);
  // "Select none" is deliberate: a later scan must not select the recommended items again.
  await page.goto('/#/overview');
  const prev = (await api(page, '/api/scans/latest')).scanId;
  await page.getByRole('button', { name: 'Rescan' }).click();
  await expect
    .poll(async () => (await api(page, '/api/scans/latest')).scanId, { timeout: 30_000 })
    .not.toBe(prev);
  await waitIdle(page);
  await page.goto('/#/explorer');
  await toCandidates(page);
  await expect(page.getByTestId('selection-summary').first()).toHaveText(/^0 selected/);
  await page.context().close();
});

test('cleanup never starts on its own; review and confirmation stay mandatory', async ({
  browser,
}) => {
  const page = await open(browser, '/#/overview');
  // Recommended items are preselected (setting); otherwise the card offers to select them.
  const rec = page.getByTestId('recommended-summary');
  await expect(
    rec.getByRole('button', { name: /Select recommended|Review \d+ selected/ }),
  ).toBeVisible();
  if (await rec.getByRole('button', { name: /Select recommended/ }).count())
    await rec.getByRole('button', { name: /Select recommended/ }).click();
  await rec.getByRole('button', { name: /Review \d+ selected/ }).click();
  await expect(page.getByRole('heading', { name: '1. Review selection' })).toBeVisible();
  await expect(page.getByText('★ Recommended').first()).toBeVisible();
  // Nothing has run: no plan executed, no cleanup in history, files in place.
  const h = await api(page, '/api/history');
  expect(h.cleanups).toHaveLength(0);
  expect(await fs.stat(path.join(d.fx.projects, 'rusty', 'target'))).toBeTruthy();
  expect(await fs.stat(path.join(d.fx.home, '.npm', '_cacache'))).toBeTruthy();
  await page.context().close();
});

test('presentation mode: dark theme and masked paths without changing settings', async ({
  browser,
}) => {
  const p = await startDashboard(['--presentation']);
  try {
    const ctx = await browser.newContext({ baseURL: p.base, storageState: p.storageState });
    const page = await ctx.newPage();
    await page.goto('/#/settings');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: /Privacy on/ })).toBeDisabled();
    const settings = await page.evaluate(async () => {
      const { csrfToken } = await (await fetch('/api/session')).json();
      return (await fetch('/api/settings', { headers: { 'X-DSA-CSRF': csrfToken } })).json();
    });
    expect(settings.privacyMode).toBe(false);
    expect(settings.theme).toBe('system');
    await page.goto('/#/overview');
    await expect(page.getByText('Not shown in presentation mode').first()).toBeVisible({
      timeout: 30_000,
    });
    await page.goto('/#/explorer');
    await page.getByRole('tab', { name: /Browse disk/ }).click();
    await expect(page.getByRole('region', { name: 'Folder contents' })).toBeVisible();
    expect(await page.locator('body').innerText()).not.toContain(p.fx.root);
    await ctx.close();
  } finally {
    await p.close();
  }
});

test('the progress panel clears itself when the finish event never arrives (#52)', async ({
  browser,
}) => {
  // Reproduce the reload-during-save race deterministically: the page is told a scan is
  // running, but its event stream never delivers the end of that scan.
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  await page.route('**/api/events*', (r) =>
    r.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      body: `event: hello\ndata: ${JSON.stringify({
        activeScan: { scanId: 'scan_e2e_ghost', startedAt: new Date().toISOString() },
      })}\n\n`,
    }),
  );
  await page.goto('/');
  await waitIdle(page);
  // The server says nothing is running, so the panel goes and the stored result shows.
  await expect(page.getByTestId('live-scan')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('recommended-summary')).toBeVisible();
  await ctx.close();
});
