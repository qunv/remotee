/// <reference types="vite/client" />

interface RemoteeI18n {
  supportedLanguages: readonly string[];
  getLanguage: () => 'vi' | 'en';
  getLocale: (language?: string) => string;
  setLanguage: (language: string, options?: { persist?: boolean; dispatch?: boolean }) => 'vi' | 'en';
  has: (key: string, language?: string) => boolean;
  t: (key: string, params?: Record<string, unknown>, options?: { count?: number; defaultValue?: string; language?: string }) => string;
  legacy: (value: unknown, language?: string) => string;
  translate: (root?: ParentNode | Element | Document) => void;
  formatDate: (value: unknown, options?: Intl.DateTimeFormatOptions, language?: string) => string;
  formatNumber: (value: unknown, options?: Intl.NumberFormatOptions, language?: string) => string;
  formatList: (values: unknown[], options?: Intl.ListFormatOptions, language?: string) => string;
  formatRelativeTime: (value: unknown, now?: number, language?: string) => string;
  compare: (left: unknown, right: unknown, options?: Intl.CollatorOptions, language?: string) => number;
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
  mountFiles: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountFiles: () => void;
  refreshFiles: () => Promise<void>;
  navigateFiles: (volume: string, path: string, highlight?: string) => void;
  previewFile: (volume: string, path: string) => void;
  shareFile: (item: { name: string; path: string; directory: boolean; size: number; modifiedAt: string; type?: string }) => void;
  mountChat: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountChat: () => void;
  refreshChat: () => Promise<void>;
  openChatConversation: (id: number) => void;
  openChatPip: (id: number) => void;
  startDirectChat: (userId: number) => Promise<number>;
  mountMembers: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountMembers: () => void;
  refreshMembers: () => Promise<void>;
  mountProfile: (container: HTMLElement, user: RemoteeScreenUser, profileId: number) => void;
  unmountProfile: () => void;
  refreshProfile: () => Promise<void>;
  mountAccess: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountAccess: () => void;
  refreshAccess: () => Promise<void>;
  mountActivity: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountActivity: () => void;
  refreshActivity: () => Promise<void>;
  mountSettings: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountSettings: () => void;
  refreshSettings: () => Promise<void>;
  mountSecurity: (container: HTMLElement, user: RemoteeScreenUser) => void;
  unmountSecurity: () => void;
  refreshSecurity: () => Promise<void>;
}

interface RemoteeUiPreferences {
  version: number;
  language: 'vi' | 'en';
  themeMode: 'light' | 'dark' | 'system';
  accent: 'blue' | 'indigo' | 'violet' | 'emerald' | 'amber' | 'rose';
  density: 'comfortable' | 'compact';
  fontSize: 'standard' | 'large' | 'extra-large';
  reduceMotion: boolean;
  showContacts: boolean;
  dashboardRefreshSeconds: 3 | 5 | 10 | 30;
  healthRefreshSeconds: 5 | 10 | 30 | 60;
  warningThreshold: number;
  criticalThreshold: number;
}

interface RemoteePreferencesApi {
  get: () => RemoteeUiPreferences;
  preview: (preferences: RemoteeUiPreferences, restartPolling?: boolean, source?: string) => RemoteeUiPreferences;
  toggleTheme: () => void;
  refresh: () => Promise<unknown>;
}

interface RemoteeReactSecurity {
  requestReauthentication: () => Promise<void>;
}

interface RemoteeScreenRoute {
  screen: 'dashboard' | 'activity' | 'containers' | 'files' | 'security' | 'users' | 'chat' | 'members' | 'profile' | 'settings';
  profileId: number | null;
  filePath: string;
  fileVolumeId: string;
}

interface RemoteeNavigationOptions {
  history?: 'push' | 'replace' | 'none';
  profileId?: number;
  filePath?: string;
  fileVolumeId?: string;
}

interface RemoteeNavigationApi {
  canOpenScreen: (screen: string) => boolean;
  navigate: (screen: string, options?: RemoteeNavigationOptions) => Promise<boolean>;
  refresh: () => Promise<void>;
  getRoute: () => RemoteeScreenRoute;
}

interface RemoteeLegacyScreenAdapter {
  beforeUnmount?: (screen: RemoteeScreenRoute['screen']) => Promise<void> | void;
  syncRoute?: (route: RemoteeScreenRoute) => void;
  handleLocationChange?: (route: RemoteeScreenRoute) => Promise<void> | void;
}

interface RemoteeFeedbackToastOptions {
  duration?: number;
  title?: string;
  icon?: 'check' | 'error' | 'warning' | 'info' | 'question';
}

interface RemoteeFeedbackConfirmOptions {
  title?: string;
  message?: string;
  detail?: string;
  kicker?: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'info' | 'success';
  icon?: 'check' | 'error' | 'warning' | 'info' | 'question';
}

interface RemoteeFeedbackPromptOptions extends RemoteeFeedbackConfirmOptions {
  label?: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  inputType?: string;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  hint?: string;
  select?: boolean;
}

interface RemoteeFeedbackApi {
  toast: (message: string, tone?: 'success' | 'error' | 'warning' | 'info', options?: RemoteeFeedbackToastOptions) => void;
  confirm: (options?: RemoteeFeedbackConfirmOptions) => Promise<boolean>;
  prompt: (options?: RemoteeFeedbackPromptOptions) => Promise<string | null>;
}

interface RemoteeModalHostApi {
  open: (target: HTMLElement | string, options?: { focus?: string; replace?: boolean; unlockBody?: boolean }) => HTMLElement | null;
  close: (target: HTMLElement | string, options?: { clearStack?: boolean; returnFocusSelector?: string; restoreFocus?: boolean }) => boolean;
  closeHost: (target: HTMLElement | string, options?: { clearStack?: boolean; returnFocusSelector?: string; restoreFocus?: boolean }) => boolean;
  isOpen: (target: HTMLElement | string) => boolean;
  contains: (target: HTMLElement | string) => boolean;
  syncBodyLock: () => void;
}

interface RemoteeNotificationsApi {
  notifyChat: (notification: { conversationId: number; lastMessageId: number; title: string; message: string; createdAt: string }) => void;
  reportDocker: (docker: unknown) => void;
  reportMetrics: (metrics: unknown) => void;
  reportMetricsError: (message: string) => void;
}

interface RemoteeFriendsApi {
  refresh: () => Promise<void>;
  openSidebar: () => void;
  closeSidebar: () => void;
  closePanels: () => void;
}

interface RemoteeCommandBridge {
  api?: <T = unknown>(path: string, options?: RequestInit) => Promise<T>;
  toast?: (message: string, type?: 'success' | 'warning' | 'error') => void;
  isAuthenticated?: () => boolean;
  canOpenScreen?: (screen: string) => boolean;
  navigate?: (screen: string) => Promise<unknown>;
  refresh?: () => Promise<unknown>;
  toggleTheme?: () => unknown;
  openContainer?: (name: string) => Promise<unknown>;
  containerAction?: (id: string, action: 'start' | 'stop' | 'restart' | 'remove', name?: string) => Promise<boolean>;
  openStack?: (id: number) => Promise<unknown>;
  openFile?: (item: { name: string; path: string; directory: boolean; size?: number; modifiedAt?: string }) => Promise<unknown>;
  shareFile?: (item: { name: string; path: string; directory: boolean; size?: number; modifiedAt?: string }) => Promise<unknown>;
  openConversation?: (id: number) => Promise<unknown>;
  openAudit?: (query?: string) => Promise<unknown>;
  openProfile?: (id: number) => Promise<unknown>;
  notifyChat?: (notification: { conversationId: number; lastMessageId: number; title: string; message: string; createdAt: string }) => void;
  refreshFriends?: () => Promise<void>;
  getUiSettings?: () => RemoteeUiPreferences;
  previewUiSettings?: (preferences: RemoteeUiPreferences, restartPolling?: boolean) => RemoteeUiPreferences;
  syncCurrentUser?: (patch: { displayName?: string; avatarUrl?: string; coverUrl?: string }) => void;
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
  previewFile?: (path: string, volume?: string) => Promise<boolean>;
  syncFilesState?: (snapshot: {
    items: Array<{ name: string; path: string; directory: boolean; size: number; modifiedAt: string; type?: string }>;
    volumes: Array<{ id: string; label: string; kind: string; removable: boolean; writable: boolean; totalBytes: number; availableBytes: number }>;
    path: string;
    volumeId: string;
    volumeKind: string;
    root: string;
    canModify: boolean;
    canShare: boolean;
    hasMore: boolean;
    nextOffset: number;
    view: 'list' | 'grid';
  }) => void;
}

declare global {
  interface Window {
    RemoteeI18n?: RemoteeI18n;
    RemoteeCommandPalette?: {
      open: (initialValue?: string) => void;
      close: () => void;
      clearCache: () => void;
    };
    RemoteeLegacyRuntimeLoaded?: boolean;
    RemoteeLegacyDependenciesReady?: boolean;
    RemoteeLegacyBootstrapped?: boolean;
    RemoteeLegacyBootstrap?: (user?: RemoteeScreenUser) => Promise<void>;
    RemoteeReactScreens?: RemoteeReactScreens;
    RemoteeReactSecurity?: RemoteeReactSecurity;
    RemoteeNavigation?: RemoteeNavigationApi;
    RemoteeLegacyScreenAdapter?: RemoteeLegacyScreenAdapter;
    RemoteeUIFeedback?: RemoteeFeedbackApi;
    RemoteeModalHost?: RemoteeModalHostApi;
    systemToast?: RemoteeFeedbackApi['toast'];
    systemConfirm?: RemoteeFeedbackApi['confirm'];
    systemPrompt?: RemoteeFeedbackApi['prompt'];
    RemoteeNotifications?: RemoteeNotificationsApi;
    RemoteeFriends?: RemoteeFriendsApi;
    RemoteePreferences?: RemoteePreferencesApi;
    RemoteeCommandBridge?: RemoteeCommandBridge;
  }
}

export {};
