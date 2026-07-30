import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RemoteeUser } from '../../lib/api';
import type { DockerDashboard, SystemMetricsSnapshot } from '../dashboard/dashboard-api';
import { normalizePreferences, settingsDefaults } from '../settings/settings-model';
import type { UiPreferences } from '../settings/settings-api';
import { useSettings } from '../settings/hooks/useSettings';
import { notificationApi } from './notification-api';
import { createNotificationState, notificationReducer, persistNotificationState } from './notification-model';
import type { ChatNotificationInput, NotificationItem, RemoteeNotificationsApi } from './notification-types';
import './notifications.css';

interface NotificationContextValue {
  items: NotificationItem[];
  visibleItems: NotificationItem[];
  unreadCount: number;
  open: boolean;
  showAll: boolean;
  docker: { online: boolean | null; message: string };
  updatedAt: number | null;
  language: 'vi' | 'en';
  toggleOpen: () => void;
  close: () => void;
  toggleShowAll: () => void;
  togglePin: (id: string) => void;
  openChat: (conversationId: number) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ user, children }: { user: RemoteeUser; children: ReactNode }) {
  const [state, dispatch] = useReducer(notificationReducer, user.username, createNotificationState);
  const settingsQuery = useSettings();
  const [preferences, setPreferences] = useState<UiPreferences>(() => normalizePreferences(window.RemoteeCommandBridge?.getUiSettings?.() as UiPreferences | undefined ?? settingsDefaults));
  const [activeScreen, setActiveScreen] = useState(() => screenFromPath(window.location.pathname));

  useEffect(() => {
    if (!settingsQuery.data) return;
    setPreferences(normalizePreferences(settingsQuery.data.preferences));
  }, [settingsQuery.data]);

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ preferences?: UiPreferences }>).detail;
      if (detail?.preferences) setPreferences(normalizePreferences(detail.preferences));
    };
    window.addEventListener('remotee-ui-settings-change', sync);
    return () => window.removeEventListener('remotee-ui-settings-change', sync);
  }, []);

  useEffect(() => {
    const sync = () => setActiveScreen(screenFromPath(window.location.pathname));
    window.addEventListener('remotee-navigation-change', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('remotee-navigation-change', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const healthQuery = useQuery({
    queryKey: ['notifications', 'health', user.id],
    queryFn: ({ signal }) => notificationApi.health(signal),
    enabled: activeScreen !== 'dashboard',
    refetchInterval: activeScreen === 'dashboard' ? false : preferences.healthRefreshSeconds * 1000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    const snapshot = healthQuery.data;
    if (!snapshot) return;
    dispatch({ type: 'mark-updated', observedAt: snapshot.checkedAt });
    if (snapshot.docker) dispatch({ type: 'report-docker', docker: snapshot.docker, observedAt: snapshot.checkedAt });
    if (snapshot.metrics?.available) dispatch({ type: 'report-metrics', metrics: snapshot.metrics, preferences });
    else dispatch({ type: 'report-metrics-error', message: snapshot.metricsError || 'Máy chủ không cung cấp được dữ liệu tài nguyên hệ thống.', observedAt: snapshot.checkedAt });
  }, [healthQuery.data, preferences]);

  useEffect(() => {
    persistNotificationState(user.username, state);
  }, [state.conditions, state.items, user.username]);

  const notifyChat = useCallback((notification: ChatNotificationInput) => dispatch({ type: 'notify-chat', notification }), []);
  const reportDocker = useCallback((docker: DockerDashboard) => dispatch({ type: 'report-docker', docker }), []);
  const reportMetrics = useCallback((metrics: SystemMetricsSnapshot) => dispatch({ type: 'report-metrics', metrics, preferences }), [preferences]);
  const reportMetricsError = useCallback((message: string) => dispatch({ type: 'report-metrics-error', message }), []);

  useLayoutEffect(() => {
    const adapter: RemoteeNotificationsApi = Object.freeze({ notifyChat, reportDocker, reportMetrics, reportMetricsError });
    window.RemoteeNotifications = adapter;
    return () => {
      if (window.RemoteeNotifications === adapter) delete window.RemoteeNotifications;
    };
  }, [notifyChat, reportDocker, reportMetrics, reportMetricsError]);

  const close = useCallback(() => dispatch({ type: 'close' }), []);
  const toggleOpen = useCallback(() => dispatch({ type: 'toggle-open' }), []);
  const toggleShowAll = useCallback(() => dispatch({ type: 'toggle-show-all' }), []);
  const togglePin = useCallback((id: string) => dispatch({ type: 'toggle-pin', id }), []);
  const openChat = useCallback((conversationId: number) => {
    dispatch({ type: 'open-chat', conversationId });
    window.dispatchEvent(new CustomEvent('remotee-react-chat-open-pip', { detail: { id: conversationId } }));
  }, []);

  useEffect(() => {
    if (!state.open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!(event.target as Element).closest?.('#notification-center')) close();
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      window.requestAnimationFrame(() => document.getElementById('notification-button')?.focus());
    };
    document.addEventListener('click', closeOutside);
    document.addEventListener('keydown', closeEscape, true);
    return () => {
      document.removeEventListener('click', closeOutside);
      document.removeEventListener('keydown', closeEscape, true);
    };
  }, [close, state.open]);

  const value = useMemo<NotificationContextValue>(() => ({
    items: state.items,
    visibleItems: state.showAll ? state.items : state.items.slice(0, 4),
    unreadCount: state.items.filter((item) => !item.read).length,
    open: state.open,
    showAll: state.showAll,
    docker: state.docker,
    updatedAt: state.updatedAt,
    language: preferences.language,
    toggleOpen,
    close,
    toggleShowAll,
    togglePin,
    openChat,
  }), [close, openChat, preferences.language, state, toggleOpen, togglePin, toggleShowAll]);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications(): NotificationContextValue {
  const value = useContext(NotificationContext);
  if (!value) throw new Error('useNotifications must be used inside NotificationProvider.');
  return value;
}

function screenFromPath(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return normalized === '/' ? 'dashboard' : normalized.slice(1).split('/')[0] || 'dashboard';
}
