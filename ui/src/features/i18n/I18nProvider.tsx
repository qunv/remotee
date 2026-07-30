import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react';
import type { SettingsLanguage } from '../settings/settings-api';
import { useUiPreferences } from '../preferences/UiPreferencesProvider';

export interface TranslateOptions {
  count?: number;
  defaultValue?: string;
  language?: SettingsLanguage;
}

interface I18nContextValue {
  language: SettingsLanguage;
  locale: string;
  t: (key: string, params?: Record<string, unknown>, options?: TranslateOptions) => string;
  legacy: (value: unknown) => string;
  translateLegacyRoot: (root: ParentNode | Element | Document) => void;
  formatDate: (value: unknown, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: unknown, options?: Intl.NumberFormatOptions) => string;
  formatList: (values: unknown[], options?: Intl.ListFormatOptions) => string;
  formatRelativeTime: (value: unknown, now?: number) => string;
  compare: (left: unknown, right: unknown, options?: Intl.CollatorOptions) => number;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function engine(): RemoteeI18n {
  if (!window.RemoteeI18n) throw new Error('Remotee i18n runtime is unavailable.');
  return window.RemoteeI18n;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const { preferences } = useUiPreferences();
  const language = preferences.language;

  useLayoutEffect(() => {
    const runtime = engine();
    runtime.setLanguage(language, { persist: false });
    const legacyRoot = document.querySelector('[data-react-legacy-surfaces]');
    if (legacyRoot) runtime.translate(legacyRoot);
  }, [language]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('#app-shell');
    if (!root) return;
    const runtime = engine();
    const pending = new Set<Element>();
    let scheduled = false;
    let observer: MutationObserver;

    const flush = () => {
      scheduled = false;
      const roots = [...pending].filter((candidate) => candidate.isConnected);
      pending.clear();
      const topLevel = roots.filter((candidate) => !roots.some((other) => other !== candidate && other.contains(candidate)));
      topLevel.forEach((candidate) => runtime.translate(candidate));
      observer.takeRecords();
    };
    const schedule = (candidate: Element | null) => {
      if (candidate) pending.add(candidate);
      if (!scheduled) {
        scheduled = true;
        window.queueMicrotask(flush);
      }
    };

    runtime.translate(root);
    observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === 'characterData') {
          schedule(record.target.parentElement);
          return;
        }
        if (record.type === 'attributes') {
          schedule(record.target instanceof Element ? record.target : null);
          return;
        }
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) schedule(node);
          else schedule(node.parentElement);
        });
      });
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'data-i18n', 'data-i18n-attrs', 'data-i18n-params', 'data-i18n-count'],
    });
    return () => {
      observer.disconnect();
      pending.clear();
    };
  }, [language]);

  const t = useCallback((key: string, params: Record<string, unknown> = {}, options: TranslateOptions = {}) => {
    return engine().t(key, params, { ...options, language: options.language ?? language });
  }, [language]);

  const legacy = useCallback((value: unknown) => engine().legacy(value, language), [language]);
  const translateLegacyRoot = useCallback((root: ParentNode | Element | Document) => {
    engine().translate(root);
  }, []);
  const formatDate = useCallback((value: unknown, options?: Intl.DateTimeFormatOptions) => engine().formatDate(value, options, language), [language]);
  const formatNumber = useCallback((value: unknown, options?: Intl.NumberFormatOptions) => engine().formatNumber(value, options, language), [language]);
  const formatList = useCallback((values: unknown[], options?: Intl.ListFormatOptions) => engine().formatList(values, options, language), [language]);
  const formatRelativeTime = useCallback((value: unknown, now?: number) => engine().formatRelativeTime(value, now, language), [language]);
  const compare = useCallback((left: unknown, right: unknown, options?: Intl.CollatorOptions) => engine().compare(left, right, options, language), [language]);

  const value = useMemo<I18nContextValue>(() => ({
    language,
    locale: engine().getLocale(language),
    t,
    legacy,
    translateLegacyRoot,
    formatDate,
    formatNumber,
    formatList,
    formatRelativeTime,
    compare,
  }), [compare, formatDate, formatList, formatNumber, formatRelativeTime, language, legacy, t, translateLegacyRoot]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider.');
  return value;
}
