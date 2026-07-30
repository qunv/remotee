import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { settingsApi, type UiPreferences } from '../settings-api';
import { normalizePreferences, settingsDefaults, updatePreference } from '../settings-model';
import { settingsQueryKey, useSettings } from './useSettings';

export type SettingsSaveState = 'loading' | 'local' | 'saving' | 'saved' | 'error';

export function useSettingsPreferences() {
  const queryClient = useQueryClient();
  const query = useSettings();
  const initial = normalizePreferences(window.RemoteeCommandBridge?.getUiSettings?.() as UiPreferences | undefined);
  const [preferences, setPreferences] = useState(initial);
  const [saveState, setSaveState] = useState<SettingsSaveState>('loading');
  const mounted = useRef(true);
  const timer = useRef<number | null>(null);
  const pending = useRef<UiPreferences | null>(null);
  const saving = useRef(false);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const mutation = useMutation({ mutationFn: settingsApi.update });

  const applyPreview = useCallback((next: UiPreferences, restartPolling = false) => {
    return normalizePreferences(window.RemoteeCommandBridge?.previewUiSettings?.(next, restartPolling) as UiPreferences | undefined ?? next);
  }, []);

  const finishSave = useCallback(async (next: UiPreferences, response: Awaited<ReturnType<typeof settingsApi.update>>) => {
    const saved = normalizePreferences(response.preferences ?? next);
    queryClient.setQueryData(settingsQueryKey, { hasUserPreferences: true, preferences: saved });
    await queryClient.invalidateQueries({ queryKey: ['dashboard', 'settings'] });
    applyPreview(saved, true);
    if (mounted.current) {
      setPreferences(saved);
      setSaveState('saved');
    }
  }, [applyPreview, queryClient]);

  const flush = useCallback(async () => {
    if (saving.current) return;
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    saving.current = true;
    try {
      const response = await mutation.mutateAsync(next);
      await finishSave(next, response);
    } catch (error) {
      if (mounted.current) setSaveState('error');
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể lưu cài đặt.', 'error');
    } finally {
      saving.current = false;
      if (pending.current) {
        timer.current = window.setTimeout(() => void flushRef.current(), 120);
      }
    }
  }, [finishSave, mutation]);
  flushRef.current = flush;

  const scheduleSave = useCallback((next: UiPreferences) => {
    pending.current = next;
    if (timer.current) window.clearTimeout(timer.current);
    if (mounted.current) setSaveState('saving');
    timer.current = window.setTimeout(() => void flushRef.current(), 350);
  }, []);

  const update = useCallback(<K extends keyof UiPreferences>(key: K, value: UiPreferences[K], restartPolling = false) => {
    setPreferences((current) => {
      const next = updatePreference(current, key, value);
      applyPreview(next, restartPolling);
      scheduleSave(next);
      return next;
    });
  }, [applyPreview, scheduleSave]);

  const reset = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    pending.current = null;
    if (mounted.current) setSaveState('saving');
    try {
      const defaults = normalizePreferences(settingsDefaults);
      const response = await mutation.mutateAsync(defaults);
      await finishSave(defaults, response);
      window.RemoteeCommandBridge?.toast?.('Đã khôi phục cài đặt mặc định.', 'success');
      return true;
    } catch (error) {
      if (mounted.current) setSaveState('error');
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể khôi phục cài đặt.', 'error');
      return false;
    }
  }, [finishSave, mutation]);

  useEffect(() => {
    if (!query.data || pending.current || saving.current || mutation.isPending) return;
    const bridge = normalizePreferences(window.RemoteeCommandBridge?.getUiSettings?.() as UiPreferences | undefined);
    const next = query.data.hasUserPreferences ? normalizePreferences(query.data.preferences) : bridge;
    setPreferences(applyPreview(next, true));
    setSaveState(query.data.hasUserPreferences ? 'saved' : 'local');
  }, [applyPreview, mutation.isPending, query.data]);

  useEffect(() => {
    if (query.error && !query.data && !pending.current && !saving.current) setSaveState('local');
  }, [query.data, query.error]);

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ preferences?: UiPreferences }>).detail;
      if (!detail?.preferences) return;
      setPreferences(normalizePreferences(detail.preferences));
    };
    window.addEventListener('remotee-ui-settings-change', sync);
    return () => window.removeEventListener('remotee-ui-settings-change', sync);
  }, []);

  useEffect(() => () => {
    mounted.current = false;
    if (timer.current) window.clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (next) {
      void settingsApi.update(next).then((response) => finishSave(next, response)).catch(() => {});
    }
  }, [finishSave]);

  return { query, preferences, saveState, saving: mutation.isPending || saving.current, update, reset };
}
