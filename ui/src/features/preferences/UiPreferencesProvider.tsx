import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { RemoteeUser } from '../../lib/api';
import { settingsApi, type UiPreferences } from '../settings/settings-api';
import { normalizePreferences, preferencesEqual, resolvedTheme } from '../settings/settings-model';
import { settingsQueryKey, useSettings } from '../settings/hooks/useSettings';
import { loadCachedPreferences, persistCachedPreferences } from './preferences-cache';
import { applyPreferencesToDocument, broadcastPreferences } from './preferences-dom';

interface UiPreferencesContextValue {
  preferences: UiPreferences;
  resolvedTheme: 'light' | 'dark';
  loading: boolean;
  error: unknown;
  preview: (preferences: UiPreferences, restartPolling?: boolean, source?: string) => UiPreferences;
  toggleTheme: () => void;
  refresh: () => Promise<unknown>;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null);

export function UiPreferencesProvider({ user, children }: { user: RemoteeUser; children: ReactNode }) {
  const queryClient = useQueryClient();
  const settingsQuery = useSettings();
  const [preferences, setPreferences] = useState<UiPreferences>(() => loadCachedPreferences(user.username));
  const preferencesRef = useRef(preferences);
  const saveTimer = useRef<number | null>(null);
  const saveGeneration = useRef(0);
  const loadErrorReported = useRef(false);
  const { mutate: mutateTheme } = useMutation({ mutationFn: settingsApi.update });

  const commit = useCallback((value: UiPreferences, source: string, restartPolling = false): UiPreferences => {
    const next = normalizePreferences(value);
    preferencesRef.current = next;
    setPreferences((current) => preferencesEqual(current, next) ? current : next);
    persistCachedPreferences(user.username, next);
    applyPreferencesToDocument(next);
    broadcastPreferences(next, source);
    if (restartPolling) void window.RemoteeReactScreens?.refreshDashboard?.();
    return next;
  }, [user.username]);

  const preview = useCallback((value: UiPreferences, restartPolling = false, source = 'react-preview') => {
    return commit(value, source, restartPolling);
  }, [commit]);

  const saveTheme = useCallback((next: UiPreferences) => {
    const generation = ++saveGeneration.current;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      mutateTheme(next, {
        onSuccess: (response) => {
          if (generation !== saveGeneration.current) return;
          const saved = commit(response.preferences ?? next, 'react-theme-save');
          queryClient.setQueryData(settingsQueryKey, { hasUserPreferences: true, preferences: saved });
          void queryClient.invalidateQueries({ queryKey: ['dashboard', 'settings'] });
        },
        onError: (error) => {
          if (generation !== saveGeneration.current) return;
          window.systemToast?.(error instanceof Error ? error.message : 'Không thể lưu giao diện.', 'error');
        },
      });
    }, 350);
  }, [commit, mutateTheme, queryClient]);

  const toggleTheme = useCallback(() => {
    const current = preferencesRef.current;
    const next = commit({
      ...current,
      themeMode: resolvedTheme(current) === 'dark' ? 'light' : 'dark',
    }, 'react-theme-toggle');
    saveTheme(next);
  }, [commit, saveTheme]);

  useLayoutEffect(() => {
    commit(preferencesRef.current, 'react-cache');
  }, [commit]);

  useEffect(() => {
    const data = settingsQuery.data;
    if (!data) return;
    const next = data.hasUserPreferences
      ? normalizePreferences(data.preferences)
      : loadCachedPreferences(user.username);
    commit(next, data.hasUserPreferences ? 'react-database' : 'react-local');
  }, [commit, settingsQuery.data, user.username]);

  useEffect(() => {
    if (!settingsQuery.error || loadErrorReported.current) return;
    loadErrorReported.current = true;
    window.systemToast?.(`Không thể đồng bộ cài đặt từ database: ${settingsQuery.error instanceof Error ? settingsQuery.error.message : 'Yêu cầu không thành công.'}`, 'error');
  }, [settingsQuery.error]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const syncSystemTheme = () => {
      if (preferencesRef.current.themeMode === 'system') commit(preferencesRef.current, 'react-system-theme');
    };
    media?.addEventListener?.('change', syncSystemTheme);
    return () => media?.removeEventListener?.('change', syncSystemTheme);
  }, [commit]);

  useEffect(() => {
    const syncI18n = () => applyPreferencesToDocument(preferencesRef.current);
    window.addEventListener('remotee-i18n-ready', syncI18n);
    return () => window.removeEventListener('remotee-i18n-ready', syncI18n);
  }, []);

  const refresh = useCallback(() => settingsQuery.refetch(), [settingsQuery.refetch]);

  useLayoutEffect(() => {
    const adapter: RemoteePreferencesApi = Object.freeze({
      get: () => preferencesRef.current,
      preview,
      toggleTheme,
      refresh,
    });
    window.RemoteePreferences = adapter;
    return () => {
      if (window.RemoteePreferences === adapter) delete window.RemoteePreferences;
    };
  }, [preview, refresh, toggleTheme]);

  useEffect(() => () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveGeneration.current += 1;
  }, []);

  const value = useMemo<UiPreferencesContextValue>(() => ({
    preferences,
    resolvedTheme: resolvedTheme(preferences),
    loading: settingsQuery.isPending,
    error: settingsQuery.error,
    preview,
    toggleTheme,
    refresh,
  }), [preferences, preview, refresh, settingsQuery.error, settingsQuery.isPending, toggleTheme]);

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences(): UiPreferencesContextValue {
  const value = useContext(UiPreferencesContext);
  if (!value) throw new Error('useUiPreferences must be used inside UiPreferencesProvider.');
  return value;
}
