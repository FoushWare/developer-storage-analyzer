import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startDashboard, type Dashboard } from './launch-helper.ts';
import { waitScanIdle } from './scan-helper.ts';

/**
 * v0.5.1 Actionable storage metrics, on a synthetic fixture: every cleanup figure opens what
 * it is made of, Potential savings breaks down by category, and the journey Overview →
 * Potential savings → category → inspect → select → review → confirm → results keeps the
 * selection and refreshes the figures. Cleanup only touches the fixture home.
 */
test.describe.configure({ mode: 'serial' });

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard([], async ({ home }) => {
    const project = path.join(home, 'Archive', 'extra-project');
    await fs.mkdir(path.join(project, 'node_modules', 'pkg'), { recursive: true });
    await fs.writeFile(path.join(project, 'package.json'), '{}');
    await fs.writeFile(path.join(project, 'package-lock.json'), '{}');
    await fs.writeFile(
      path.join(project, 'node_modules', 'pkg', 'index.js'),
      Buffer.alloc(3000000, 1),
    );
  });
});
test.afterAll(async () => d?.close());

async function open(browser: Browser, url = '/#/overview'): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  await page.goto(url);
  await waitScanIdle(page);
  await expect(page.getByTestId('kpi-reclaimable')).toBeVisible({ timeout: 30_000 });
  return page;
}
const figure = async (page: Page, id: string) =>
  (await page.getByTestId(id).locator('.t-figure').innerText()).trim();

test('every cleanup figure opens what it is made of', async ({ browser }) => {
  const page = await open(browser);
  const scope = (s: string) => page.getByTestId(`sb-scope-${s}`);

  await page.getByTestId('kpi-discovered').click();
  await expect(page).toHaveURL(/#\/explorer$/);
  await expect(scope('all')).toHaveAttribute('aria-selected', 'true');

  await page.goto('/#/overview');
  await page.getByTestId('metric-recommended').click();
  await expect(scope('candidates')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('savings-showing')).toContainText('recommended');
  const rows = page.locator('table.data tbody tr');
  expect(await rows.count()).toBeGreaterThan(0);
  for (const r of await rows.all()) await expect(r).toContainText('Recommended');

  await page.goto('/#/overview');
  await page.getByTestId('metric-selected').click();
  await expect(page).toHaveURL(/#\/cleanup$/);

  await page.goto('/#/overview');
  await expect(page.getByTestId('metric-recovered')).toContainText('No cleanup yet');
  await page.getByTestId('metric-recovered').click();
  await expect(page).toHaveURL(/#\/history$/);

  await page.goto('/#/overview');
  await page.getByTestId('metric-trash').click();
  await expect(scope('trash')).toHaveAttribute('aria-selected', 'true');

  // The Scan results figures open the same places.
  await page.goto('/#/scan');
  await page.getByTestId('fig-analysed').getByRole('button').click();
  await expect(scope('all')).toHaveAttribute('aria-selected', 'true');
  await page.goto('/#/scan');
  await page.getByTestId('fig-recommended').getByRole('button').click();
  await expect(page.getByTestId('savings-showing')).toContainText('recommended');
  await page.context().close();
});

test('Potential savings breaks down by category and adds up to the figure', async ({ browser }) => {
  const page = await open(browser);
  const potential = await figure(page, 'kpi-reclaimable');
  // The Overview card lists the largest opportunities from the same rule.
  const card = page.getByTestId('opportunities');
  await expect(card.getByTestId('opportunities-all')).toContainText(potential);
  await expect(card.getByTestId('opportunity').first()).toBeVisible();
  await page.getByTestId('kpi-reclaimable').click();
  const b = page.getByTestId('savings-breakdown');
  await expect(b.getByTestId('savings-total')).toHaveText(potential);
  for (const name of [
    'Dependencies & build outputs',
    'Developer tools & caches',
    'Media & personal files',
    'Trash',
  ])
    await expect(b.getByRole('heading', { name, exact: true })).toBeVisible();
  if (process.env.DSA_SHOTS) await b.screenshot({ path: process.env.DSA_SHOTS + '/groups.png' });
  const more = b.getByTestId('savings-categories-more');
  if (await more.isVisible()) await more.click();
  const cats = b.getByTestId('savings-category');
  expect(await cats.count()).toBeGreaterThan(1);
  // Each category: size, item count, risk, method; personal files are listed apart.
  for (const c of await cats.all()) {
    await expect(c).toContainText(/\d+ items?/);
    await expect(c).toContainText(/Trash|tool|deleted/);
    await expect(c).toContainText(/risk|Risk/);
  }
  await expect(b.getByTestId('savings-also')).toContainText('not in this estimate');
  // Expand a category: its items, with details and Reveal.
  const node = b.locator('[data-testid="savings-category"][data-category="node"]');
  await node.getByTestId('savings-category-toggle').click();
  await expect(node.getByTestId('savings-category-toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const items = node.getByTestId('savings-category-items');
  await expect(items.getByRole('checkbox').first()).toBeVisible();
  await expect(items.getByRole('button', { name: /^Details for / }).first()).toBeVisible();
  await expect(items.getByRole('button', { name: /^Reveal .* in Finder$/ }).first()).toBeVisible();
  // "Show in the list" filters the table to that category.
  await node.getByTestId('savings-category-show').click();
  await expect(page.getByTestId('category-rail').locator('[data-category="node"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.context().close();
});

test('journey: Overview → Potential savings → category → select → review → confirm → results', async ({
  browser,
}) => {
  const page = await open(browser);
  const before = await figure(page, 'kpi-reclaimable');
  // Start from an empty selection so only the user's pick is cleaned.
  await page.getByTestId('kpi-reclaimable').click();
  await page.getByRole('button', { name: 'Select none' }).click();
  await expect(page.getByTestId('selection-summary').first()).toHaveText(/^0 selected/);
  // Overview → a category of the largest opportunities.
  await page.goto('/#/overview');
  await page.getByTestId('opportunities').locator('[data-category="node"]').click();
  await expect(page.getByTestId('category-rail').locator('[data-category="node"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Inspect the category in the breakdown and select one item.
  const node = page.locator('[data-testid="savings-category"][data-category="node"]');
  await node.getByTestId('savings-category-toggle').click();
  const box = node.getByTestId('savings-category-items').getByRole('checkbox').first();
  const name = ((await box.getAttribute('aria-label')) ?? '').replace(/^Select /, '');
  await box.check();
  await expect(page.getByTestId('selection-summary').first()).toHaveText(/^1 selected/);
  // The selection survives filters and navigation.
  await page.getByLabel('Search', { exact: true }).fill('zzz-no-match');
  await page.goto('/#/media');
  await page.goto('/#/overview');
  await expect(page.getByTestId('metric-selected')).toContainText('1 item to review');
  // Selected → the cleanup selection → review → confirm.
  await page.getByTestId('metric-selected').click();
  await expect(page.getByRole('button', { name: `Reveal ${name} in Finder` })).toBeVisible();
  await page.getByTestId('open-review').click();
  const review = page.getByTestId('cleanup-review');
  await expect(review.getByRole('radio', { name: /Move to Trash/ })).toBeChecked();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/executions', async (route) => {
    await gate;
    await route.continue();
  });
  await review.getByTestId('review-confirm').click();
  try {
    await expect(review.getByRole('progressbar')).toBeVisible();
    if (process.env.DSA_SHOTS)
      await review.screenshot({ path: process.env.DSA_SHOTS + '/progress.png' });
  } finally {
    release();
  }
  // Optional restart note, dismissable; it never claims to free space or empty the Trash.
  const restart = page.getByRole('dialog', { name: 'Cleanup finished' });
  await expect(restart).toBeVisible();
  await expect(restart).toContainText('optional');
  if (process.env.DSA_SHOTS)
    await restart.screenshot({ path: process.env.DSA_SHOTS + '/finished.png' });
  await expect(restart.getByRole('button', { name: 'Open Trash' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.dismiss());
  await restart.getByRole('button', { name: /Restart Mac/ }).click();
  await expect(restart).toBeVisible();
  await restart.getByRole('button', { name: 'Got it' }).click();
  await expect(restart).toBeHidden();
  await expect(page.getByRole('heading', { name: /Result: completed/ })).toBeVisible();
  // Results: moved to the Trash is told apart from measured recovery; figures refresh.
  await page.goto('/#/overview');
  await expect(page.getByTestId('metric-recovered')).toContainText('moved to the Trash');
  await expect(page.getByTestId('stale-inventory')).toBeVisible();
  await expect(page.getByTestId('metric-selected')).toContainText('Nothing selected yet');
  await expect
    .poll(async () => figure(page, 'kpi-reclaimable'), { timeout: 10_000 })
    .not.toBe(before);
  await page.context().close();
});

test('figures fit from 1440 px down to 768 px, in English and Arabic', async ({ browser }) => {
  for (const locale of ['en', 'ar'] as const) {
    const ctx = await browser.newContext({
      baseURL: d.base,
      storageState: d.storageState,
      viewport: { width: 1440, height: 900 },
    });
    await ctx.addInitScript((l) => localStorage.setItem('dsa-locale', l), locale);
    const page = await ctx.newPage();
    // The longest hint: the Trash could not be listed (needs Extended Storage Access).
    await page.route('**/api/scans/latest', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      if (body?.inventory)
        body.inventory.unscanned = [
          ...body.inventory.unscanned,
          {
            path: `${body.inventory.roots[0]?.path ?? '/h'}/.Trash`,
            reason: 'needs-extended-access',
          },
        ];
      await route.fulfill({ response: res, json: body });
    });
    await page.goto('/#/overview');
    await expect(page.getByTestId('metric-links')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('metric-trash')).toContainText('—');
    for (const width of [1440, 1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 900 });
      const r = await page.evaluate(() => {
        const clipped = [...document.querySelectorAll('[data-testid="metric-links"] *')]
          .filter((e) => e.children.length === 0 && (e.textContent ?? '').trim())
          .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
          .map((e) => e.textContent);
        return {
          clipped,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(r.clipped, `${locale} ${width}px`).toEqual([]);
      expect(r.overflow, `${locale} ${width}px`).toBeLessThanOrEqual(1);
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

test('review measured storage and configure project and media scans', async ({ browser }) => {
  const page = await open(browser);
  await page.getByTestId('explore-developer').click();
  await page.getByTestId('dev-usage').locator('button[data-testid^="inspect-"]').first().click();
  await expect(page.getByTestId('sb-scope-all')).toHaveAttribute('aria-selected', 'true');
  for (const mode of ['developer', 'media']) {
    await page.goto('/#/overview');
    await page.getByTestId('configure-' + mode).click();
    await expect(page.getByTestId('scan-advanced-options')).toHaveJSProperty('open', true);
    if (mode === 'developer')
      await expect(page.getByTestId('scan-project-locations')).toBeVisible();
  }
  await page.context().close();
});

test('checks dependencies outside project roots and updates potential savings', async ({
  browser,
}) => {
  const page = await open(browser);
  const before = await figure(page, 'kpi-reclaimable');
  const box = page.getByTestId('project-savings');
  await box.locator('summary').click();
  await expect(box).toContainText('extra-project');
  const settled = page.waitForResponse(
    (r) => r.url().includes('/api/scans') && r.request().method() === 'POST',
  );
  await box.getByRole('button', { name: 'Scan with these folders' }).click();
  await settled;
  await waitScanIdle(page);
  await page.goto('/#/overview');
  await expect(page.getByTestId('project-savings').locator('summary')).toHaveCount(0);
  await expect.poll(() => figure(page, 'kpi-reclaimable')).not.toEqual(before);
  await page.getByTestId('kpi-reclaimable').click();
  await page
    .getByTestId('project-savings')
    .getByRole('button', { name: /included in potential savings/ })
    .click();
  await expect(page.getByTestId('project-list')).toContainText('extra-project');
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('oldest');
  await page.context().close();
});
