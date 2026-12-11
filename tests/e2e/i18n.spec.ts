import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Arabic and English: the language switch, right-to-left layout, translated screens,
 * safety wording and privacy in Arabic. Runs against the same fixture dashboard as
 * dashboard.spec.ts; it never runs a real (non dry-run) cleanup.
 */
const env = () =>
  JSON.parse(readFileSync(path.resolve('tests/e2e/.state/env.json'), 'utf8')) as {
    base: string;
    home: string;
    projects: string;
  };
const shots = path.resolve('docs/screenshots');
async function shot(page: Page, name: string) {
  if (!process.env.DSA_SCREENSHOTS) return;
  await fs.mkdir(shots, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: false });
}

const PAGES = [
  'overview',
  'scan',
  'explorer',
  'projects',
  'personal',
  'cleanup',
  'applications',
  'duplicates',
  'history',
  'settings',
] as const;
const AR = /\p{Script=Arabic}/u;

test.describe.configure({ mode: 'serial' });

const inArabic = (page: Page) => page.addInitScript(() => localStorage.setItem('dsa-locale', 'ar'));

/** Makes sure the fixture has a finished scan (this spec can also run on its own). */
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/');
  await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const h = { 'X-DSA-CSRF': csrfToken, 'Content-Type': 'application/json' };
    const idle = async () => {
      for (let i = 0; i < 120; i++) {
        const r = await (await fetch('/api/scans/active', { headers: h })).json();
        if (!r.active) return;
        await new Promise((res) => setTimeout(res, 250));
      }
    };
    await idle();
    const latest = await fetch('/api/scans/latest', { headers: h });
    if (latest.ok && (await latest.json())) return;
    const { roots } = await (await fetch('/api/scans/default-roots', { headers: h })).json();
    await fetch('/api/scans', { method: 'POST', headers: h, body: JSON.stringify({ roots }) });
    await new Promise((res) => setTimeout(res, 300));
    await idle();
  });
  await page.close();
});

test('the language switch changes lang, dir, title and text, and is remembered', async ({
  page,
}) => {
  await page.goto('/#/overview');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();

  await page.getByTestId('language-switch').first().selectOption('ar');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'نظرة عامة', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' })).toBeVisible();
  await expect(page).toHaveTitle('نظرة عامة · محلّل مساحة التخزين للمطوّرين');
  expect(await page.evaluate(() => localStorage.getItem('dsa-locale'))).toBe('ar');

  // Remembered after a reload, and on other pages.
  await page.reload();
  await expect(html).toHaveAttribute('dir', 'rtl');
  await page.getByRole('link', { name: 'الإعدادات' }).click();
  await expect(page.getByRole('heading', { name: 'الإعدادات', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'اللغة' })).toBeVisible();

  // Back to English from the switch on the Settings page.
  await page.getByTestId('language-switch').last().selectOption('en');
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.reload();
  await expect(html).toHaveAttribute('lang', 'en');
});

test('an Arabic browser opens in Arabic; a saved choice wins', async ({ browser }) => {
  const env0 = env();
  const state = path.resolve('tests/e2e/.state/storage.json');
  const ctx = await browser.newContext({
    locale: 'ar-EG',
    storageState: state,
    baseURL: env0.base,
  });
  const page = await ctx.newPage();
  await page.goto('/#/overview');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.evaluate(() => localStorage.setItem('dsa-locale', 'en'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await ctx.close();
});

test('every page is translated: headings, buttons, column headers and navigation', async ({
  page,
}) => {
  await inArabic(page);
  for (const p of PAGES) {
    await page.goto(`/#/${p}`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(AR);
    const english = await page.evaluate(() => {
      const els = document.querySelectorAll(
        'h1, h2, th, nav[aria-label] > a, button.btn, label > span.font-medium, legend, .card dt',
      );
      return [...els]
        .map((e) => (e as HTMLElement).innerText.trim())
        .filter((s) => /[A-Za-z]{3,}/.test(s) && !/\p{Script=Arabic}/u.test(s));
    });
    // Only names (tools, items, paths) may stay in Latin script, and they never stand alone
    // in these UI elements.
    expect(english, `untranslated on ${p}`).toEqual([]);
  }
});

test('right-to-left layout mirrors the sidebar and keeps paths left to right', async ({ page }) => {
  await inArabic(page);
  await page.goto('/#/explorer');
  const nav = await page.getByRole('navigation', { name: 'التنقل الرئيسي' }).boundingBox();
  const main = await page.locator('#main').boundingBox();
  expect(nav && main).toBeTruthy();
  // The sidebar sits on the right in Arabic.
  expect(nav!.x).toBeGreaterThan(main!.x);
  // Table headers align to the start (right) edge.
  const th = page.locator('table.data th').first();
  await expect(th).toBeVisible();
  expect(await th.evaluate((e) => getComputedStyle(e).textAlign)).toBe('start');
  expect(await th.evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');

  // Item details: the location is an isolated left-to-right path.
  await page
    .getByRole('button', { name: /^تفاصيل / })
    .first()
    .click();
  const loc = page.getByTestId('detail-location');
  await expect(loc).toHaveAttribute('dir', 'ltr');
  await expect(loc).toHaveText(/^⁦?(~|\/)/);
  await page.keyboard.press('Escape');

  // English mirrors back.
  await page.evaluate(() => localStorage.setItem('dsa-locale', 'en'));
  await page.addInitScript(() => localStorage.setItem('dsa-locale', 'en'));
  await page.reload();
  const nav2 = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  const main2 = await page.locator('#main').boundingBox();
  expect(nav2!.x).toBeLessThan(main2!.x);
});

test('Arabic on a phone-sized viewport has no horizontal overflow', async ({ page }) => {
  await inArabic(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of PAGES) {
    await page.goto(`/#/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const by = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(by, p).toBeLessThanOrEqual(1);
  }
});

test('Arabic cleanup keeps every safety step: Trash vs permanent, typed "delete", dry run', async ({
  page,
}) => {
  await inArabic(page);
  await page.goto('/#/explorer');
  // A low-risk item, so the only extra step is the typed confirmation.
  await page.getByRole('combobox', { name: 'الخطورة' }).selectOption('low');
  const box = page.locator('table.data input[type=checkbox]:not([disabled])').first();
  await expect(box).toBeVisible();
  if (!(await box.isChecked())) await box.check();
  await page.goto('/#/cleanup');
  await expect(page.getByRole('heading', { name: '1. مراجعة التحديد' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /النقل إلى سلة المهملات/ })).toBeVisible();

  // Permanent deletion: the typed word stays "delete"; an Arabic word does not unlock it.
  await page.getByRole('radio', { name: /حذف نهائي/ }).check();
  await page.getByRole('button', { name: 'إنشاء خطة التنظيف' }).click();
  await expect(page.getByRole('heading', { name: '3. مراجعة الخطة' })).toBeVisible();
  const confirm = page.getByRole('textbox', { name: 'اكتب delete للتأكيد' });
  const run = page.getByRole('button', { name: 'حذف نهائي…' });
  await expect(confirm).toHaveAttribute('dir', 'ltr');
  await expect(run).toBeDisabled();
  await confirm.fill('حذف');
  await expect(run).toBeDisabled();
  await confirm.fill('delete');
  await expect(run).toBeEnabled();
  // Dry run only: nothing is deleted by this test.
  await page.getByRole('button', { name: 'تشغيل تجريبي', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'نتيجة التشغيل التجريبي — لم يتغير شيء' }),
  ).toBeVisible();

  // Back to Trash mode for the screenshot; the plan is regenerated.
  await page.getByRole('radio', { name: /النقل إلى سلة المهملات/ }).check();
  await page.getByRole('button', { name: 'إنشاء خطة التنظيف' }).click();
  await expect(page.getByRole('button', { name: 'تشغيل التنظيف…' })).toBeEnabled();
  await shot(page, 'ar-cleanup-review');
});

test('privacy mode masks the home folder in Arabic too', async ({ page }) => {
  await inArabic(page);
  await page.goto('/#/explorer');
  const toggle = page.getByRole('button', { name: /^الخصوصية/ });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const home = env().home;
  const user = path.basename(home);
  for (const p of ['explorer', 'projects', 'scan', 'overview'] as const) {
    await page.goto(`/#/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(AR);
    const text = await page.locator('body').innerText();
    expect(text, p).not.toContain(home);
    expect(text, p).not.toContain(`/${user}/`);
  }
  // Privacy-safe Arabic screenshots for docs (only with DSA_SCREENSHOTS=1).
  for (const p of ['overview', 'explorer', 'settings'] as const) {
    await page.goto(`/#/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, `ar-${p}`);
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
