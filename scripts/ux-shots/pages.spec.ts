import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from '@playwright/test';

/**
 * Every page of the dashboard in English and Arabic, dark and light, on the synthetic demo
 * home (privacy mode on). Used for the before/after comparison of the dashboard redesign:
 *   SHOTS_PHASE=pages SHOTS_OUT=before pnpm exec playwright test -c scripts/ux-shots/playwright.config.ts --trace off
 */
const OUT = path.resolve('scripts/ux-shots/.out', process.env.SHOTS_OUT ?? 'pages');
const PAGES = [
  'overview',
  'scan',
  'explorer',
  'projects',
  'media',
  'applications',
  'duplicates',
  'cleanup',
  'history',
  'settings',
].filter((p) => !process.env.SHOTS_PAGES || process.env.SHOTS_PAGES.split(',').includes(p));

for (const theme of ['dark', 'light'] as const)
  for (const locale of ['en', 'ar'] as const)
    if (
      !process.env.SHOTS_QUICK ||
      (theme === 'dark' && locale === 'en') ||
      (theme === 'light' && locale === 'ar')
    )
      test(`pages ${locale} ${theme}`, async ({ page }) => {
        await page.addInitScript(
          ({ l, th }: { l: string; th: string }) => {
            localStorage.setItem('dsa-locale', l);
            localStorage.setItem('dsa-theme', th);
            sessionStorage.removeItem('dsa-media-filters');
          },
          { l: String(locale), th: String(theme) },
        );
        await fs.mkdir(OUT, { recursive: true });
        for (const [i, p] of PAGES.entries()) {
          await page.goto(`/#/${p}`);
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.waitForTimeout(1200);
          const name = `${String(i + 1).padStart(2, '0')}-${p}-${locale}-${theme}`;
          await page.screenshot({ path: path.join(OUT, `${name}.png`) });
          if (theme === 'dark' && locale === 'en') {
            // The app shell scrolls its content pane; let the page grow for a full capture.
            const style = await page.addStyleTag({
              content:
                '.shell{height:auto!important;min-height:100dvh}.content,.content-scroll{overflow:visible!important;height:auto!important}',
            });
            await page.screenshot({ path: path.join(OUT, `${name}-full.png`), fullPage: true });
            await style.evaluate((el) => (el as Element).remove());
          }
        }
      });
