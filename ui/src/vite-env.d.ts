/// <reference types="vite/client" />

interface RemoteeI18n {
  getLanguage?: () => string;
  setLanguage?: (language: string) => void;
  t?: (key: string, params?: Record<string, unknown>, options?: Record<string, unknown>) => string;
}

interface RemoteeScreenUser {
  id: number;
  username: string;
  displayName: string;
  role: string;
  avatarUrl?: string;
}

interface RemoteeReactScreens {
  mountDashboard: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountDashboard: () => void;
  refreshDashboard: () => Promise<void>;
  mountContainers: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountContainers: () => void;
  refreshContainers: () => Promise<void>;
  focusContainer: (name: string) => void;
  openStack: (id: number) => void;
  runContainerAction: (id: string, action: 'start' | 'stop' | 'restart' | 'remove', name?: string) => Promise<boolean>;
}

interface RemoteeCommandBridge {
  toast?: (message: string, type?: 'success' | 'warning' | 'error') => void;
  requestSecurityReauthentication?: () => Promise<void>;
  confirmAction?: (options: {
    title: string;
    message: string;
    detail?: string;
    confirmText?: string;
    tone?: 'info' | 'warning' | 'danger';
  }) => Promise<boolean>;
  reportDashboardDocker?: (docker: unknown) => void;
  reportDashboardMetrics?: (metrics: unknown) => void;
  reportDashboardMetricsError?: (message: string) => void;
}

declare global {
  interface Window {
    RemoteeI18n?: RemoteeI18n;
    RemoteeLegacyRuntimeLoaded?: boolean;
    RemoteeLegacyDependenciesReady?: boolean;
    RemoteeLegacyBootstrapped?: boolean;
    RemoteeLegacyBootstrap?: (user?: RemoteeScreenUser) => Promise<void>;
    RemoteeReactScreens?: RemoteeReactScreens;
    RemoteeCommandBridge?: RemoteeCommandBridge;
  }
}

export {};
