import { test, expect } from '@playwright/test';
import { startDashboard } from './launch-helper.ts';
import { waitScanIdle } from './scan-helper.ts';
for (const [lang, width] of [
  ['en', 1440],
  ['en', 390],
  ['ar', 1440],
  ['ar', 390],
] as const) {
  test('cleanup discovery ' + lang + width, async ({ browser }) => {
    const d = await startDashboard();
    const ctx = await browser.newContext({
      baseURL: d.base,
      storageState: d.storageState,
      viewport: { width, height: 950 },
    });
    try {
      await ctx.addInitScript((l) => {
        localStorage.setItem('dsa-theme', l === 'ar' ? 'light' : 'dark');
        localStorage.setItem('dsa-locale', l);
      }, lang);
      const page = await ctx.newPage();
      let executions = 0;
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().includes('/api/executions')) executions++;
      });
      await page.goto('/#/overview');
      await waitScanIdle(page);
      const bar = page.getByTestId('selection-bar'),
        open = bar.getByTestId('open-cleanup-explorer'),
        dialog = page.getByTestId('cleanup-explorer');
      await expect(open).toBeEnabled();
      const shot = async (key: string) => {
        if (process.env.V2_SHOTS)
          await page.screenshot({
            path: 'docs/images/overview-v2/' + key + '-' + lang + width + '.png',
          });
      };
      await shot('overview');
      if (lang === 'en' && width === 1440) {
        await page.getByRole('button', { name: /Manual review · occupied/ }).click();
        await expect(
          dialog.getByRole('button', { name: 'Review project', exact: true }).first(),
        ).toBeVisible();
        await dialog.getByRole('searchbox').fill('web-app');
        await dialog.getByRole('button', { name: 'Review project', exact: true }).first().click();
        await dialog
          .getByRole('button', { name: /Inspect local metadata/ })
          .first()
          .click();
        await expect(
          dialog.getByRole('button', { name: 'Move entire project to Trash' }),
        ).toHaveCount(0);
        await expect(dialog.getByText(/Entries inspected/)).toBeVisible();
        await shot('project');
        await dialog.getByRole('searchbox').fill('');
        await dialog.getByLabel('Category', { exact: true }).selectOption('');
        await dialog.locator('.ce-group').filter({ hasText: 'Local projects' }).click();
        await page.keyboard.press('Escape');
      }
      await open.click();
      const review = dialog.getByTestId('ce-review');
      await expect(review).toBeEnabled();
      const packages = dialog
        .locator('.ce-group')
        .filter({ hasText: lang === 'ar' ? 'مديري الحزم' : 'Package manager' });
      await packages.click();
      await shot('review');
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      if (lang === 'ar' || width === 390) return;
      await bar.getByRole('button', { name: 'Clear', exact: true }).click();
      await open.press('Enter');
      await expect(review).toBeDisabled();
      await expect(dialog.getByText(/Project dependencies \(/)).toBeVisible();
      await expect(dialog.getByText(/Media & personal files \(/)).toBeVisible();
      const bulk = dialog
        .locator('section')
        .filter({ has: page.locator('label').filter({ hasText: /Low [0-9]+\/([2-9]|\d{2,})/ }) })
        .first();
      const groupCheck = bulk.locator('label input').first();
      await groupCheck.check();
      await bulk.locator('.ce-group').click();
      if (!(await bulk.locator('.ce-row input:checked').count()))
        await bulk.locator('button.linklike[aria-expanded]').first().click();
      await bulk.locator('.ce-row input:checked').first().uncheck();
      await expect(groupCheck).toHaveJSProperty('indeterminate', true);
      for (const nested of await bulk.locator('button.linklike[aria-expanded=true]').all())
        await nested.click();
      await bulk.locator('.ce-group').click();
      await dialog.getByRole('button', { name: 'Clear', exact: true }).click();
      const check = dialog.locator('.ce-row input[type=checkbox]:enabled').first();
      await check.check();
      await expect(review).toBeEnabled();
      await check.uncheck();
      await expect(review).toBeDisabled();
      await dialog.getByLabel('Category', { exact: true }).selectOption('deps');
      await dialog.getByLabel('Sort', { exact: true }).selectOption('name');
      await dialog.locator('.ce-group').click();
      await expect(dialog.locator('input:disabled').first()).toBeVisible();
      await dialog.getByLabel('Risk', { exact: true }).selectOption('protected');
      await expect(dialog.locator('input[type=checkbox]:enabled')).toHaveCount(0);
      await dialog.getByLabel('Risk', { exact: true }).selectOption('');
      const search = dialog.getByRole('searchbox');
      await search.fill('web-app');
      const project = dialog.locator('button.linklike[aria-expanded]').first();
      await project.click();
      const dep = dialog.getByRole('checkbox', { name: /node_modules/ }).first();
      await project.click();
      await expect(dep).toBeHidden();
      await project.click();
      await dep.check();
      await dep
        .locator('xpath=../..')
        .getByRole('button', { name: 'Explorer', exact: true })
        .click();
      await expect(page).toHaveURL(/explorer/);
      await expect(open).toContainText('Return to review');
      await open.click();
      await expect(dep).toBeChecked();
      await expect(search).toHaveValue('web-app');
      await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue('deps');
      await expect(page.getByTestId('cleanup-review')).not.toBeVisible();
      await review.click();
      await expect(page.getByTestId('cleanup-review')).toBeVisible();
      await expect(page.getByTestId('review-figures').locator('dd').first()).toHaveText('1');
      expect(executions).toBe(0);
    } finally {
      await ctx.close();
      await d.close();
    }
  });
}
