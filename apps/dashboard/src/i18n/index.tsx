import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  detectLocale,
  dirOf,
  isLocale,
  LOCALE_KEY,
  LOCALES,
  setCurrentLocale,
  translate,
  type Dir,
  type Locale,
  type MessageKey,
  type Vars,
} from './core.ts';

export * from './core.ts';

interface I18n {
  locale: Locale;
  dir: Dir;
  setLocale(l: Locale): void;
  t(key: MessageKey, vars?: Vars): string;
}
const Ctx = createContext<I18n | null>(null);

function initialLocale(): Locale {
  try {
    return detectLocale(localStorage.getItem(LOCALE_KEY), navigator.languages ?? []);
  } catch {
    return 'en';
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  setCurrentLocale(locale);
  useEffect(() => {
    const el = document.documentElement;
    el.lang = locale;
    el.dir = dirOf(locale);
  }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    try {
      localStorage.setItem(LOCALE_KEY, l);
    } catch {
      /* storage unavailable: the choice lasts for this tab only */
    }
    setLocaleState(l);
  }, []);
  const value = useMemo<I18n>(
    () => ({
      locale,
      dir: dirOf(locale),
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale, setLocale],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
/** Shorthand: the translate function for the active language. */
export const useT = () => useI18n().t;

/** Language picker: a native select, labelled in both languages. */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const { locale, setLocale, t: tr } = useI18n();
  return (
    <label className={`relative flex items-center gap-1 text-sm ${className}`}>
      <span aria-hidden="true">🌐</span>
      <span className="sr-only">{tr('nav.language')}</span>
      <select
        className="input w-full"
        value={locale}
        onChange={(e) => isLocale(e.target.value) && setLocale(e.target.value)}
        data-testid="language-switch"
      >
        {LOCALES.map((l) => (
          <option key={l.id} value={l.id} lang={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
