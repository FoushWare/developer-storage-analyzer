import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../../apps/dashboard/src/i18n/en.ts';
import { ar } from '../../apps/dashboard/src/i18n/ar.ts';
import {
  detectLocale,
  dirOf,
  ltr,
  setCurrentLocale,
  translate,
} from '../../apps/dashboard/src/i18n/core.ts';
import { recommendationReason, scanStatusLabel } from '../../apps/dashboard/src/serverText.ts';
import { bytes, CATEGORY_LABELS, FAMILIES } from '../../apps/dashboard/src/format.ts';

const PLURAL = /_(zero|one|two|few|many|other)$/;
const base = (k: string) => k.replace(PLURAL, '');
const placeholders = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const enKeys = Object.keys(en) as (keyof typeof en)[];
const arDict: Record<string, string> = ar;
const enDict: Record<string, string> = en;
const DASHBOARD = path.resolve('apps/dashboard/src');

afterEach(() => setCurrentLocale('en'));

describe('translation catalogues', () => {
  it('Arabic has every English message (plurals need at least an _other form)', () => {
    const missing = enKeys.filter((k) =>
      PLURAL.test(k) ? !(`${base(k)}_other` in arDict) : !(k in arDict),
    );
    expect(missing).toEqual([]);
  });

  it('Arabic has no keys that English lacks', () => {
    const enBases = new Set(enKeys.map(base));
    const extra = Object.keys(arDict).filter((k) => !enBases.has(base(k)));
    expect(extra).toEqual([]);
  });

  it('no message is empty', () => {
    for (const [k, v] of [...Object.entries(enDict), ...Object.entries(arDict)])
      expect(v.trim(), k).not.toBe('');
  });

  it('Arabic uses only placeholders that English defines, and keeps the non-count ones', () => {
    for (const k of Object.keys(arDict)) {
      const enMsg = enDict[k] ?? enDict[`${base(k)}_other`]!;
      const want = placeholders(enMsg);
      const got = placeholders(arDict[k]!);
      for (const p of got) expect(want.has(p), `${k}: unknown {${p}}`).toBe(true);
      // Arabic singular/dual forms may spell the number out, so {count} is optional there.
      for (const p of want)
        if (p !== 'count') expect(got.has(p), `${k}: missing {${p}}`).toBe(true);
    }
  });

  it('Arabic messages are actually translated (contain Arabic script)', () => {
    // Product and tool names stay as they are in every language.
    const same = new Set(['category.docker', 'category.homebrew', 'category.python']);
    const allowed = /^(category\.(go|ruby)|family\.js|apps\.source(Apple|AppStore|Homebrew))$/;
    const untranslated = Object.keys(arDict).filter(
      (k) =>
        /\p{L}/u.test(arDict[k]!) && // punctuation-only joiners are fine
        !/\p{Script=Arabic}/u.test(arDict[k]!) &&
        !same.has(k) &&
        !allowed.test(k),
    );
    expect(untranslated).toEqual([]);
  });

  it('every message key used in the dashboard exists', () => {
    const files = fs
      .readdirSync(DASHBOARD, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith('i18n'));
    const used = new Set<string>();
    for (const f of files) {
      const src = fs.readFileSync(path.join(DASHBOARD, f), 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z]+\.[a-zA-Z.-]+)'/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(200);
    const bases = new Set(enKeys.map(base));
    expect([...used].filter((k) => !bases.has(k))).toEqual([]);
  });
});

describe('language detection and direction', () => {
  it('prefers the saved choice, then an Arabic browser, else English', () => {
    expect(detectLocale('ar', ['en-US'])).toBe('ar');
    expect(detectLocale('en', ['ar-EG'])).toBe('en');
    expect(detectLocale(null, ['ar-EG', 'en'])).toBe('ar');
    expect(detectLocale(null, ['ar'])).toBe('ar');
    expect(detectLocale(null, ['en-GB', 'ar'])).toBe('en');
    expect(detectLocale('fr', [])).toBe('en');
    expect(detectLocale(null, ['arn'])).toBe('en');
  });

  it('Arabic is right-to-left, English left-to-right', () => {
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
  });
});

describe('translate', () => {
  it('fills placeholders', () => {
    expect(translate('en', 'scanPage.removeAria', { path: '~/code' })).toBe('Remove ~/code');
    expect(translate('ar', 'scanPage.removeAria', { path: '~/code' })).toBe('إزالة ~/code');
  });

  it('picks Arabic plural forms (zero, one, two, few, many, other)', () => {
    const f = (n: number) => translate('ar', 'treemap.items', { count: n });
    expect(f(0)).toBe('لا عناصر');
    expect(f(1)).toBe('عنصر واحد');
    expect(f(2)).toBe('عنصران');
    expect(f(5)).toBe('5 عناصر');
    expect(f(11)).toBe('11 عنصرًا');
    expect(f(100)).toBe('100 عنصر');
  });

  it('Arabic counted nouns agree with every number (no "266 ملفات")', () => {
    const p = (n: number) => translate('ar', 'opp.personal', { count: n, size: 'X' });
    expect(p(1)).toBe('ملف شخصي كبير واحد (X)');
    expect(p(2)).toBe('ملفان شخصيان كبيران (X)');
    expect(p(7)).toBe('7 ملفات شخصية كبيرة (X)');
    expect(p(266)).toBe('266 ملفًا شخصيًا كبيرًا (X)');
    expect(p(300)).toBe('300 ملف شخصي كبير (X)');
    // Every Arabic key that puts the count before a noun has all six forms.
    const bases = new Set(
      Object.keys(arDict)
        .filter((k) => /_(few|many)$/.test(k))
        .map((k) => k.replace(PLURAL, '')),
    );
    for (const b of bases)
      for (const form of ['many', 'other'])
        expect(arDict, `${b}_${form}`).toHaveProperty(`${b}_${form}`);
  });

  it('English output is unchanged from the original dashboard wording', () => {
    expect(translate('en', 'live.warnings', { count: 1 })).toBe('1 warning so far');
    expect(translate('en', 'selection.summary', { count: 0, size: '0 B' })).toBe(
      '0 selected for review · est. 0 B',
    );
    expect(translate('en', 'cleanup.typeAria', { word: 'delete' })).toBe('Type delete to confirm');
  });
});

describe('right-to-left text isolation', () => {
  it('isolates paths and sizes only in Arabic', () => {
    expect(ltr('~/code/app')).toBe('~/code/app');
    expect(bytes(1_500_000)).toBe('1.5 MB');
    setCurrentLocale('ar');
    expect(ltr('~/code/app')).toBe('⁦~/code/app⁩');
    // Sizes keep Western digits and English units in Arabic.
    expect(bytes(1_500_000)).toBe('⁦1.5 MB⁩');
    expect(bytes(null)).toBe('غير معروف');
  });

  it('category and family names follow the active language', () => {
    expect(CATEGORY_LABELS.node).toBe('Node.js dependencies');
    expect(FAMILIES[0].label).toBe('JavaScript');
    setCurrentLocale('ar');
    expect(CATEGORY_LABELS.node).toBe('اعتماديات Node.js');
    expect(FAMILIES[2].label).toBe('مخرجات البناء');
    expect(Object.keys(CATEGORY_LABELS)).toContain('backups');
  });
});

describe('server texts', () => {
  const recommendSrc = fs.readFileSync(path.resolve('packages/safety/src/recommend.ts'), 'utf8');

  it('every fixed recommendation reason from the safety package has an Arabic translation', () => {
    const fixed = [...recommendSrc.matchAll(/no\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]!);
    expect(fixed.length).toBeGreaterThan(5);
    setCurrentLocale('ar');
    for (const r of fixed) expect(recommendationReason(r), r).toMatch(/\p{Script=Arabic}/u);
  });

  it('templated reasons keep their details and stay identical in English', () => {
    const samples = [
      'Low risk and reproducible: npm install',
      'Risk is medium; only low-risk items are recommended',
      'Cleaned by `brew cleanup`, which cannot be undone from the Trash',
      'Detection confidence is medium',
      'Size is partial; the saving is uncertain',
      'Covered by "web-app/node_modules"',
    ];
    for (const s of samples) expect(recommendationReason(s)).toBe(s);
    setCurrentLocale('ar');
    expect(recommendationReason(samples[0]!)).toBe('منخفض الخطورة ويمكن إعادة إنشائه: npm install');
    expect(recommendationReason(samples[2]!)).toContain('⁦brew cleanup⁩');
    expect(recommendationReason(samples[5]!)).toContain('web-app/node_modules');
    // Unknown text from the server is shown as sent, never dropped.
    expect(recommendationReason('Something new')).toBe('Something new');
  });

  it('statuses are translated in Arabic and unchanged in English', () => {
    expect(scanStatusLabel('completed')).toBe('completed');
    setCurrentLocale('ar');
    expect(scanStatusLabel('completed')).toBe('مكتمل');
    expect(scanStatusLabel('dry-run')).toBe('تشغيل تجريبي');
    expect(scanStatusLabel('weird')).toBe('weird');
  });
});

describe('safety wording', () => {
  it('the typed confirmation word stays "delete" in every language', () => {
    // The typed confirmation lives in the cleanup review dialog (#103).
    const review = fs.readFileSync(path.join(DASHBOARD, 'components/CleanupReview.tsx'), 'utf8');
    expect(review).toContain("const CONFIRM_WORD = 'delete';");
    expect(review.match(/=== CONFIRM_WORD/g)?.length).toBe(1);
    const cleanup = fs.readFileSync(path.join(DASHBOARD, 'pages/Cleanup.tsx'), 'utf8');
    expect(cleanup).not.toMatch(/CONFIRM_WORD/);
    expect(translate('ar', 'cleanup.typeAria', { word: 'delete' })).toContain('delete');
  });

  it('Arabic keeps Trash and permanent deletion distinct', () => {
    expect(arDict['details.moveToTrash']).toContain('سلة المهملات');
    expect(arDict['details.deletePermanently']).toContain('نهائي');
    expect(arDict['cleanup.cannotRestore']).toMatch(/لا يمكن/);
  });
});

describe('scanner texts in Arabic', () => {
  it('cover every built-in scanner and fall back to English otherwise', async () => {
    const { ALL_SCANNERS } = await import('@dsa/scanners');
    const { SCANNER_TEXT_AR, scannerText } =
      await import('../../apps/dashboard/src/i18n/scanners.ts');
    const { setCurrentLocale } = await import('../../apps/dashboard/src/i18n/core.ts');
    const arabic = /[؀-ۿ]/;
    for (const s of ALL_SCANNERS) {
      const ar = SCANNER_TEXT_AR[s.id];
      expect(ar, s.id).toBeDefined();
      expect(ar!.description, s.id).toMatch(arabic);
      expect(ar!.riskPolicy, s.id).toMatch(arabic);
    }
    expect(Object.keys(SCANNER_TEXT_AR).sort()).toEqual(ALL_SCANNERS.map((s) => s.id).sort());
    const s = ALL_SCANNERS[0]!;
    try {
      setCurrentLocale('ar');
      expect(scannerText(s).name).toBe(SCANNER_TEXT_AR[s.id]!.name);
      expect(scannerText({ ...s, id: 'custom' }).name).toBe(s.name);
      setCurrentLocale('en');
      expect(scannerText(s).name).toBe(s.name);
    } finally {
      setCurrentLocale('en');
    }
  });
});

describe('plural fallback', () => {
  it('uses the Arabic message with a count before falling back to English', () => {
    const s = translate('ar', 'cov.fdaWhy', { count: 51 });
    expect(s).toContain('51');
    expect(s).toBe(ar['cov.fdaWhy'].replace('{count}', '51'));
    expect(translate('ar', 'cov.cloudOnly', { count: 3, size: '1 MB' })).not.toMatch(/cloud/);
  });
});

describe('Arabic item names', () => {
  it('translates generic words and keeps technology names, paths and file names', async () => {
    const { arabicItemName } = await import('../../apps/dashboard/src/i18n/itemNames.ts');
    expect(arabicItemName('Corepack cache')).toBe('ذاكرة Corepack المؤقتة');
    expect(arabicItemName('Simulator logs')).toBe('سجلات المحاكي');
    expect(arabicItemName('Go build cache')).toBe('ذاكرة Go المؤقتة للبناء');
    expect(arabicItemName('Go module cache')).toBe('ذاكرة Go المؤقتة للوحدات');
    expect(arabicItemName('Composer cache (legacy location)')).toBe(
      'ذاكرة Composer المؤقتة (الموقع القديم)',
    );
    expect(arabicItemName('Ollama models')).toBe('نماذج Ollama');
    // Paths, project folders and file names are never changed.
    for (const kept of ['web-app/node_modules', 'rusty/target', 'IMG_4190.jpg', 'next-site/.next'])
      expect(arabicItemName(kept)).toBe(kept);
  });
});
