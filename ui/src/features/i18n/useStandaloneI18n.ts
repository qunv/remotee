import { useCallback, useMemo, useSyncExternalStore } from 'react';

export type StandaloneLanguage = 'vi' | 'en';
export type StandaloneTranslate = (key: string, vi: string, en: string, params?: Record<string, unknown>) => string;

function snapshot(): StandaloneLanguage {
  return window.RemoteeI18n?.getLanguage?.() === 'en' || document.documentElement.lang === 'en' ? 'en' : 'vi';
}

function subscribe(notify: () => void): () => void {
  const onLanguageChange = () => notify();
  const onStorage = (event: StorageEvent) => {
    if (event.key === 'remotee-language' || event.key === 'remotee-ui-settings') notify();
  };
  document.addEventListener('remotee-language-change', onLanguageChange);
  window.addEventListener('storage', onStorage);
  return () => {
    document.removeEventListener('remotee-language-change', onLanguageChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useStandaloneI18n() {
  const language = useSyncExternalStore(subscribe, snapshot, snapshot);
  const locale = language === 'en' ? 'en-US' : 'vi-VN';
  const t = useCallback((key: string, params: Record<string, unknown> = {}, options: { defaultValue?: string } = {}) => {
    return window.RemoteeI18n?.t?.(key, params, { ...options, language }) ?? options.defaultValue ?? key;
  }, [language]);
  const tx = useCallback<StandaloneTranslate>((key, vi, en, params = {}) => {
    const fallback = language === 'en' ? en : vi;
    const translated = window.RemoteeI18n?.t?.(key, params, { defaultValue: fallback, language });
    return translated && translated !== key ? translated : fallback;
  }, [language]);
  const formatDate = useCallback((value: unknown, options?: Intl.DateTimeFormatOptions) => {
    return window.RemoteeI18n?.formatDate?.(value, options, language) ?? new Intl.DateTimeFormat(locale, options).format(new Date(value as string | number | Date));
  }, [language, locale]);
  const formatRelativeTime = useCallback((value: unknown, now?: number) => {
    return window.RemoteeI18n?.formatRelativeTime?.(value, now, language) ?? String(value ?? '–');
  }, [language]);
  const compare = useCallback((left: unknown, right: unknown, options?: Intl.CollatorOptions) => {
    return window.RemoteeI18n?.compare?.(left, right, options, language) ?? new Intl.Collator(locale, options).compare(String(left ?? ''), String(right ?? ''));
  }, [language, locale]);

  return useMemo(() => ({ language, locale, t, tx, formatDate, formatRelativeTime, compare }), [compare, formatDate, formatRelativeTime, language, locale, t, tx]);
}
