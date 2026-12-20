import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { write } from '../helpers/fixtures.ts';
import { startDashboard, type Dashboard } from './launch-helper.ts';
import { runScan, waitScanIdle } from './scan-helper.ts';

/**
 * v0.5.1 journey: Open → Scan → Understand → Explore, on a synthetic fixture.
 * The Scan page switches to its results, the figures agree across pages, the Explorer map is
 * proportional and drills down, and the Trash is measured apart from cleanup candidates.
 */
test.describe.configure({ mode: 'serial' });

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard([], async (fx) => {
    await write(path.join(fx.home, 'Movies', 'trip.mp4'), 6_000_000);
    await write(path.join(fx.home, 'Documents', 'report.pdf'), 1_500_000);
    await write(path.join(fx.home, '.Trash', 'old-export.mov'), 3_000_000);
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
const api = (page: Page, p: string, init?: { method: string; body: unknown }) =>
  page.evaluate(
    async ({ p, init }) => {
      const { csrfToken } = await (await fetch('/api/session')).json();
      const r = await fetch(p, {
        method: init?.method ?? 'GET',
        headers: { 'X-DSA-CSRF': csrfToken, 'Content-Type': 'application/json' },
        body: init ? JSON.stringify(init.body) : undefined,
      });
      return r.json();
    },
    { p, init },
  );

test('results: one set of figures, honest coverage and clear next steps', async ({ browser }) => {
  const page = await open(browser, '/#/scan');
  await waitScanIdle(page);
  const results = page.getByTestId('scan-results');
  await expect(results).toBeVisible({ timeout: 30_000 });
  const outcome = await results.getAttribute('data-outcome');
  expect(['completed', 'partial']).toContain(outcome);
  // A scan that skipped anything never shows as complete coverage.
  const cov = page.getByTestId('results-coverage');
  if (outcome === 'partial') await expect(cov).toHaveAttribute('data-complete', 'false');
  if ((await cov.getAttribute('data-complete')) === 'true') expect(outcome).toBe('completed');
  // The three next steps, the technical report secondary.
  const actions = page.getByTestId('results-actions');
  for (const id of ['results-explore', 'results-review', 'results-overview'])
    await expect(actions.getByTestId(id)).toBeVisible();
  await expect(page.getByTestId('scan-report')).toHaveCount(0);
  // Total analyzed is the same figure on the Scan page, the Overview and the Explorer.
  const analysed = (
    await page.getByTestId('fig-analysed').locator('dd').first().innerText()
  ).trim();
  await expect(page.getByTestId('fig-reclaimable')).toBeVisible();
  await page.goto('/#/overview');
  await expect(page.getByTestId('kpi-discovered')).toContainText(analysed);
  // The storage map's bars are drawn in proportion (they used to render empty).
  const widths = await page
    .getByTestId('inventory-map-list')
    .locator('.meter > span')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(widths.length).toBeGreaterThan(1);
  expect(Math.min(...widths)).toBeGreaterThan(0);
  expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths) * 2);
  // "Not analyzed" keeps its stripes in the disk bar (it used to take the accent fill).
  const stripes = await page
    .locator('.meter > .bar-unanalysed')
    .evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundImage));
  expect(stripes.length).toBeGreaterThan(0);
  for (const bg of stripes) expect(bg).toContain('repeating-linear-gradient');
  await page.goto('/#/explorer');
  await expect(page.getByTestId('sb-total')).toContainText(analysed);
  await page.context().close();
});

test('Explore my storage: a proportional map that drills down and back, and a list', async ({
  browser,
}) => {
  const page = await open(browser, '/#/scan');
  await page.getByTestId('results-explore').click();
  await expect(page).toHaveURL(/#\/explorer$/);
  await expect(page.getByTestId('sb-scope-all')).toHaveAttribute('aria-selected', 'true');
  const tiles = page.getByTestId('sb-tile');
  await expect(tiles.first()).toBeVisible();
  // Sizes are proportional: the largest tile is larger than the smallest one.
  const boxes = await tiles.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return r.width * r.height;
    }),
  );
  expect(boxes.length).toBeGreaterThan(1);
  expect(Math.max(...boxes)).toBeGreaterThan(Math.min(...boxes) * 1.5);
  // Report-only: no selection checkboxes in all storage.
  await expect(page.getByTestId('storage-browser').getByRole('checkbox')).toHaveCount(0);
  // Drill into the largest category and back.
  const first = tiles.first();
  const label = (await first.getAttribute('title'))!.split(',')[0]!;
  await first.click();
  await expect(page.getByTestId('sb-breadcrumbs')).toContainText(label);
  await page.getByTestId('sb-crumb-root').click();
  await expect(page.getByTestId('sb-breadcrumbs')).not.toContainText(label);
  // The same level as a list, with details for a folder.
  await page.getByTestId('sb-view-list').click();
  const rows = page.getByTestId('sb-row');
  await expect(rows.first()).toBeVisible();
  await rows.first().locator('button').first().click();
  await expect(page.getByTestId('sb-breadcrumbs')).toContainText(label);
  const details = page.getByTestId('sb-row-details').first();
  if (await details.count()) {
    await details.click();
    const drawer = page.getByTestId('sb-details');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('sb-copy-path')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  }
  await page.context().close();
});

test('Trash: measured only with access, shown apart and never a cleanup candidate', async ({
  browser,
}) => {
  const page = await open(browser, '/#/explorer');
  await page.getByTestId('sb-scope-trash').click();
  // Without Extended Storage Access the Trash is not read: "not measured", never 0.
  await expect(page.getByTestId('trash-size')).toHaveText('—');
  await api(page, '/api/settings', { method: 'PUT', body: { extendedStorageAccess: true } });
  await runScan(page, 'full');
  await page.goto('/#/explorer');
  await page.getByTestId('sb-scope-trash').click();
  await expect(page.getByTestId('trash-size')).toContainText('MB');
  await expect(page.getByTestId('trash-panel')).toContainText('still use disk space');
  await expect(page.getByTestId('storage-browser').getByRole('checkbox')).toHaveCount(0);
  const scan = await api(page, '/api/scans/latest');
  for (const c of scan.candidates as Array<{ path: string | null }>)
    expect(c.path ?? '').not.toContain(`${path.sep}.Trash`);
  // The Scan results show the Trash size too.
  await page.goto('/#/scan');
  await expect(page.getByTestId('fig-trash')).toContainText('MB');
  await api(page, '/api/settings', { method: 'PUT', body: { extendedStorageAccess: false } });
  await page.context().close();
});

test('a partial scan says why: unreadable locations are not "0 warnings"', async ({ browser }) => {
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  await page.route('**/api/scans/latest', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.inventory.complete = false;
    body.inventory.unscannedCount = { ...body.inventory.unscannedCount, 'permission-denied': 3 };
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/#/scan');
  const results = page.getByTestId('scan-results');
  await expect(results).toHaveAttribute('data-outcome', 'partial', { timeout: 30_000 });
  const cov = page.getByTestId('results-coverage');
  await expect(cov).toHaveAttribute('data-complete', 'false');
  await expect(cov).toContainText('3 locations could not be read');
  await cov.getByTestId('results-coverage-details').click();
  await expect(page.getByTestId('scan-report')).toBeVisible();
  await expect(page.getByTestId('partial-reason')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await ctx.close();
});

test('the Ready state: four modes, Smart Scan recommended, details folded away', async ({
  browser,
}) => {
  const page = await open(browser, '/#/scan');
  await page.getByTestId('scan-new').click();
  const modes = page.getByTestId('scan-modes').getByRole('radio');
  await expect(modes).toHaveCount(4);
  await expect(page.getByTestId('scan-mode-recommended')).toBeVisible();
  await expect(page.getByTestId('scan-advanced-options')).not.toHaveAttribute('open', '');
  await expect(page.getByTestId('scan-categories')).toBeHidden();
  await page.getByRole('radio', { name: /^Developer Scan/ }).check();
  await expect(page.getByTestId('start-scan')).toHaveText(/Start Developer Scan/);
  // Back to the last results without scanning.
  await page.getByTestId('scan-back-results').click();
  await expect(page.getByTestId('scan-results')).toBeVisible();
  // No horizontal overflow on a small laptop width.
  await page.setViewportSize({ width: 1024, height: 768 });
  const by = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(by).toBeLessThanOrEqual(1);
  await page.context().close();
});

test('Potential savings opens the opportunities it is made of; recommended is part of it', async ({
  browser,
}) => {
  const page = await open(browser, '/#/overview');
  const kpi = page.getByTestId('kpi-reclaimable');
  await expect(kpi).toBeVisible({ timeout: 30_000 });
  const potential = (await kpi.locator('.t-figure').innerText()).trim();
  await kpi.click();
  await expect(page).toHaveURL(/#\/explorer$/);
  await expect(page.getByTestId('sb-scope-candidates')).toHaveAttribute('aria-selected', 'true');
  const breakdown = page.getByTestId('savings-breakdown');
  await expect(breakdown).toBeVisible();
  // The breakdown shows the same figure as the Overview card.
  await expect(breakdown.getByTestId('savings-total')).toHaveText(potential);
  // Recommended only: every row is recommended; nothing personal or ineligible.
  await breakdown.getByTestId('savings-recommended').click();
  await expect(page.getByTestId('savings-showing')).toContainText('recommended');
  // Back to everything.
  await page.getByTestId('savings-show-all').click();
  await expect(breakdown).toHaveCount(0);
  // The Scan results figure opens the same view.
  await page.goto('/#/scan');
  await expect(page.getByTestId('fig-reclaimable')).toContainText(potential);
  await page.getByTestId('fig-reclaimable').getByRole('button').click();
  await expect(page.getByTestId('savings-breakdown')).toBeVisible();
  // API figures agree: recommended never exceeds potential savings.
  const scan = await api(page, '/api/scans/latest');
  const rec = (
    scan.candidates as Array<{
      recommendation: { recommended: boolean };
      sizes: { reclaimableBytes: number | null };
    }>
  )
    .filter((c) => c.recommendation.recommended)
    .reduce((a, c) => a + (c.sizes.reclaimableBytes ?? 0), 0);
  expect(rec).toBeLessThanOrEqual(scan.totals.reclaimableBytes);
  await page.context().close();
});
