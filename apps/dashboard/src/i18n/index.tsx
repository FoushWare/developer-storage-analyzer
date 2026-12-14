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
      <span aria-hidden="true" className="subtle absolute start-2.5 flex">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        >
          <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        </svg>
      </span>
      <span className="sr-only">{tr('nav.language')}</span>
      <select
        className="input w-full ps-8"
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
