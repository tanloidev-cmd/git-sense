import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from '@git-sense/shared';
import { translations, type TranslationKey } from './translations.js';

const STORAGE_KEY = 'git-sense:locale';
const DATE_LOCALES: Record<Locale, string> = { en: 'en-US', vi: 'vi-VN' };

type TranslationParams = Record<string, string | number>;

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  formatDate: (date: Date | string, options?: Intl.DateTimeFormatOptions) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'vi') return stored;
  } catch {
    // Storage may be unavailable in privacy-restricted contexts.
  }

  const preferred = typeof navigator === 'undefined' ? '' : (navigator.languages?.[0] ?? navigator.language);
  return preferred.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Keep the in-memory preference when persistence is unavailable.
    }
  }, [locale]);

  const value = useMemo<I18nValue>(() => ({
    locale,
    setLocale,
    toggleLocale: () => setLocale((current) => (current === 'en' ? 'vi' : 'en')),
    t: (key, params) => interpolate(translations[locale][key] ?? translations.en[key], params),
    formatDate: (date, options) => new Intl.DateTimeFormat(DATE_LOCALES[locale], options).format(
      typeof date === 'string' ? new Date(date) : date,
    ),
  }), [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}
