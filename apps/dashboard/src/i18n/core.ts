import { en } from './en.ts';
import { ar } from './ar.ts';

/**
 * Dashboard translations. English is the source language; Arabic is right-to-left.
 * Everything is bundled: no network calls and no remote translation service.
 *
 * Plurals follow Intl.PluralRules: a key `x` with a `count` looks up `x_zero`, `x_one`,
 * `x_two`, `x_few`, `x_many` or `x_other` for the active language, then falls back to
 * `x_other`. Placeholders are written `{name}`.
 */
export type Locale = 'en' | 'ar';
export type Dir = 'ltr' | 'rtl';

type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type RawKey = keyof typeof en;
export type MessageKey = RawKey extends infer K
  ? K extends `${infer B}_${PluralSuffix}`
    ? B
    : K
  : never;
export type Vars = Record<string, string | number>;
export type Messages = Record<string, string>;

export const LOCALES: ReadonlyArray<{ id: Locale; label: string; dir: Dir }> = [
  { id: 'en', label: 'English', dir: 'ltr' },
  { id: 'ar', label: 'العربية', dir: 'rtl' },
];
export const DICTIONARIES: Record<Locale, Messages> = { en, ar };
export const LOCALE_KEY = 'dsa-locale';

export const dirOf = (l: Locale): Dir => (l === 'ar' ? 'rtl' : 'ltr');
export const isLocale = (v: unknown): v is Locale => v === 'en' || v === 'ar';

/** Saved choice first; otherwise Arabic when the browser prefers it; otherwise English. */
export function detectLocale(saved: string | null, languages: readonly string[]): Locale {
  if (isLocale(saved)) return saved;
  const first = languages.find(Boolean)?.toLowerCase() ?? '';
  return first === 'ar' || first.startsWith('ar-') ? 'ar' : 'en';
}

/** BCP 47 tag for Intl: Arabic keeps Western digits so sizes, dates and the CLI agree. */
export const intlLocale = (l: Locale) => (l === 'ar' ? 'ar-u-nu-latn' : 'en');

const pluralRules: Partial<Record<Locale, Intl.PluralRules>> = {};

export function translate(locale: Locale, key: MessageKey, vars?: Vars): string {
  const dict = DICTIONARIES[locale];
  let msg: string | undefined;
  if (vars && typeof vars.count === 'number') {
    const rules = (pluralRules[locale] ??= new Intl.PluralRules(intlLocale(locale)));
    const form = vars.count === 0 && dict[`${key}_zero`] ? 'zero' : rules.select(vars.count);
    msg = dict[`${key}_${form}`] ?? dict[`${key}_other`];
    // No plural forms here: use this language's plain message before falling back to English.
    if (msg === undefined && locale !== 'en' && dict[key] === undefined)
      return translate('en', key, vars);
  }
  msg ??= dict[key];
  if (msg === undefined) return locale === 'en' ? key : translate('en', key, vars);
  return vars
    ? msg.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
    : msg;
}

// The active language for helpers that run outside components (formatters). The
// provider sets it before its children render, so they always agree with the context.
let current: Locale = 'en';
export const currentLocale = () => current;
/** Called by the provider; also used by tests. */
export function setCurrentLocale(l: Locale): void {
  current = l;
}
export const t = (key: MessageKey, vars?: Vars) => translate(current, key, vars);

/**
 * Wraps left-to-right text (paths, commands, sizes) in Unicode directional isolates
 * in right-to-left mode, so it is never reordered inside Arabic sentences. Display
 * only: never send the result to the server or the clipboard.
 */
export function ltr(s: string): string {
  return current === 'ar' && s ? `⁦${s}⁩` : s;
}
