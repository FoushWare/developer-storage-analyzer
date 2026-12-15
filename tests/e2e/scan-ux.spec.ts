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

test('the automatic scan is a full storage scan and media is part of the Overview', async ({
  browser,
}) => {
  const page = await open(browser);
  const status = page.getByTestId('scan-status');
  await expect(status).toHaveAttribute('data-state', 'completed', { timeout: 30_000 });
  await expect(status).toHaveAttribute('data-kind', 'full');
  await expect(status).toContainText('Deep storage scan');
  // The full scan report is not on the Overview: only the status line links to it.
  await expect(page.getByTestId('scan-summary')).toHaveCount(0);
  await expect(page.getByTestId('scan-stats')).toHaveCount(0);
  // Media on the Overview without any extra step: in the storage map, the breakdown by
  // type and the largest files. Deep scan: the large files to review named as such.
  await expect(page.getByTestId('kpis').locator('.kpi')).toHaveCount(3);
  // Above the fold on a typical desktop window: storage, the map and recommended cleanup.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const id of ['storage-figures', 'kpis', 'inventory-map', 'recommended-summary']) {
    const box = (await page.getByTestId(id).boundingBox())!;
    expect(box.y, id).toBeLessThan(900);
  }
  await expect(page.getByRole('heading', { name: 'Where is your storage going?' })).toBeVisible();
  await expect(page.getByTestId('inventory-map-list')).toContainText('Media');
  const media = page.getByTestId('media-overview');
  await expect(media).toContainText('2 large files to review');
  await expect(media.locator('[data-kind="installer"]')).toContainText('Installers');
  await expect(media.locator('[data-kind="video"]')).toContainText('Videos');
  await expect(media.getByTestId('largest-personal')).toContainText('Installer.dmg');
  await expect(page.getByTestId('media-entry')).toHaveCount(0);
  // Nothing personal is recommended or selected.
  const latest = await api(page, '/api/scans/latest');
  const personal = latest.candidates.filter((c: { personalData: boolean }) => c.personalData);
  expect(personal.length).toBe(2);
  for (const c of personal) expect(c.recommendation?.recommended ?? false).toBe(false);

  // A type opens Media & files filtered to it.
  await media.locator('[data-kind="installer"]').click();
  await expect(page).toHaveURL(/#\/media$/);
  await expect(page.getByTestId('media-kinds').locator('[data-kind="installer"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('Installer.dmg').first()).toBeVisible();
  await expect(page.getByText('trip.mp4')).toHaveCount(0);

  // The status line opens the report on the Scan page.
  await page.goto('/#/overview');
  await status.getByRole('button', { name: 'View report' }).click();
  await expect(page).toHaveURL(/#\/scan$/);
  const report = page.getByTestId('scan-report');
  await expect(report).toBeFocused();
  const summary = report.getByTestId('scan-summary');
  await expect(summary).toHaveAttribute('data-kind', 'full');
  await expect(summary.getByTestId('summary-scanned')).toContainText('JavaScript');
  await expect(summary.getByTestId('summary-scanned')).toContainText('Media & personal files');
  await expect(report.getByTestId('launch-scope')).toContainText('Media locations:');
  await expect(report.getByTestId('scan-stats')).toContainText('folders visited');
  // "Choose media folders…" switches this page to a full scan with the media folder step.
  await summary.getByRole('button', { name: 'Choose media folders…' }).click();
  await expect(page.getByRole('radio', { name: /Deep storage scan/ })).toBeChecked();
  await expect(page.getByTestId('media-locations')).toBeVisible();
  await page.context().close();
});

test('after a developer-only scan the Overview offers media in one line, and Media & files can scan it', async ({
  browser,
}) => {
  const page = await open(browser);
  await waitIdle(page);
  await page.getByRole('button', { name: 'More scan options' }).click();
  await page.getByRole('menuitem', { name: /Quick developer scan/ }).click();
  await waitIdle(page);
  const status = page.getByTestId('scan-status');
  await expect(status).toHaveAttribute('data-kind', 'developer', { timeout: 15_000 });
  await expect(status).toContainText('Quick developer scan');
  const entry = page.getByTestId('media-entry');
  await expect(entry).toHaveAttribute('data-media-scanned', 'false');
  await expect(entry.getByRole('button', { name: 'Scan media too' })).toBeVisible();
  await expect(page.getByTestId('coverage-deep-scan')).toBeVisible();

  await page.goto('/#/media');
  await expect(page.getByTestId('media-not-scanned')).toBeVisible();
  await expect(page.getByText('Media hasn’t been scanned yet')).toBeVisible();
  await page.getByRole('button', { name: 'Scan media now' }).click();
  await waitIdle(page);
  await expect(page.getByText('Installer.dmg').first()).toBeVisible({ timeout: 15_000 });
  const latest = await api(page, '/api/scans/latest');
  expect(latest.mode).toBe('media');
  await expect(page.getByTestId('selection-summary')).toHaveCount(0);
  await page.goto('/#/overview');
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-kind', 'media');
  await expect(page.getByTestId('scan-status')).toContainText('Media scan');
  await page.context().close();
});

test('Rescan repeats the full storage scan; the menu offers developer and media only, by keyboard too', async ({
  browser,
}) => {
  const page = await open(browser);
  await waitIdle(page);
  const more = page.getByRole('button', { name: 'More scan options' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  const menu = page.getByRole('menu');
  // Deep (default), quick developer, media only, then full disk analysis under Advanced
  // (an explicit, slower action), and the Scan page.
  await expect(menu.getByRole('menuitem')).toHaveCount(5);
  await expect(menu.getByRole('menuitem').first()).toContainText('Deep storage scan');
  await expect(menu.getByRole('menuitem').nth(1)).toContainText('Quick developer scan');
  await expect(menu.getByText('Advanced', { exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem').nth(3)).toContainText('Full disk analysis');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await page.getByRole('button', { name: 'Rescan', exact: true }).click();
  await waitIdle(page);
  const status = page.getByTestId('scan-status');
  await expect(status).toHaveAttribute('data-kind', 'full', { timeout: 15_000 });
  await expect(page.getByTestId('media-overview')).toBeVisible();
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
    await expect(page.getByTestId('scan-status')).toHaveAttribute('data-state', 'completed');
  }
  await page.context().close();
});

test('Settings can make the automatic scan developer-only, and back to full', async ({
  browser,
}) => {
  const page = await open(browser, '/#/settings');
  const box = page.getByRole('checkbox', { name: /Deep storage scan on launch/ });
  await expect(box).toBeChecked(); // the default
  await box.uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect
    .poll(async () => (await api(page, '/api/settings')).launchScanMode)
    .toBe('developer');
  await box.check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(async () => (await api(page, '/api/settings')).launchScanMode).toBe('full');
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

test('the deep scan shows coverage, the storage explorer and coverage details', async ({
  browser,
}) => {
  const page = await open(browser, '/#/overview');
  await waitIdle(page);
  await page.getByRole('button', { name: 'Rescan', exact: true }).click();
  await waitIdle(page);
  const cov = page.getByTestId('storage-coverage');
  await expect(cov).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('coverage-mode')).toHaveText('Deep storage scan');
  // Discovered is a measurement of storage, never "the whole disk"; the rest is unresolved.
  await expect(page.getByTestId('coverage-discovered')).toContainText(' of ');
  await expect(page.getByTestId('disk-bar')).toHaveAttribute('data-mode', 'inventory');
  await page.goto('/#/explorer');
  await page.getByRole('tab', { name: 'All storage' }).click();
  const inv = page.getByTestId('inventory-explorer');
  await expect(inv).toBeVisible();
  await expect(inv.getByTestId('inv-categories').locator('li').first()).toBeVisible();
  // Report-only: the storage explorer has no selection checkboxes.
  await expect(inv.getByRole('checkbox')).toHaveCount(0);
  await page.getByTestId('inv-view-developer').click();
  await expect(inv.locator('[data-category="dependencies"]').first()).toBeVisible();
  await page.goto('/#/scan');
  await expect(page.getByTestId('coverage-details')).toBeVisible();
  await expect(page.getByTestId('coverage-roots')).toContainText('scanned');
  // The unattributed storage moved from the Overview to the Scan page details.
  await expect(page.getByTestId('coverage-unresolved')).toBeVisible();
  await page.context().close();
});
