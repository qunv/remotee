import { useLayoutEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, RemoteeUser } from '../../lib/api';
import { apiRequest } from '../../lib/api';
import { useNavigation } from '../shell/NavigationProvider';
import type { ScreenLifecycleAdapter } from '../shell/screen-lifecycle';
import { normalizeFilePath, type ScreenName } from '../shell/navigation';

function parentDirectory(path = ''): string {
  const normalized = normalizeFilePath(path);
  const index = normalized.lastIndexOf('/');
  return index > -1 ? normalized.slice(0, index) : '';
}

function toast(message: string, type: 'success' | 'warning' | 'error' = 'error'): void {
  window.RemoteeUIFeedback?.toast(message, type);
}

export function CompatibilityBridge({ user, screens }: { user: RemoteeUser; screens: ScreenLifecycleAdapter }) {
  const navigation = useNavigation();
  const queryClient = useQueryClient();

  useLayoutEffect(() => {
    const navigate = async (screen: ScreenName, options: RemoteeNavigationOptions = {}) => navigation.navigate(screen, options);
    const bridge: RemoteeCommandBridge = Object.freeze({
      api: apiRequest,
      toast,
      confirmAction: (options) => window.RemoteeUIFeedback?.confirm(options) ?? Promise.resolve(window.confirm(options.message)),
      requestSecurityReauthentication: () => window.RemoteeReactSecurity?.requestReauthentication() ?? Promise.reject(new Error('Xác thực lại chưa sẵn sàng.')),
      isAuthenticated: () => true,
      canOpenScreen: (screen) => navigation.canOpen(screen as ScreenName),
      navigate: (screen, options = {}) => navigation.canOpen(screen as ScreenName) ? navigation.navigate(screen as ScreenName, options) : Promise.resolve(false),
      refresh: navigation.refresh,
      toggleTheme: () => window.RemoteePreferences?.toggleTheme(),
      openContainer: async (name) => {
        await navigate('containers');
        screens.focusContainer(name || '');
        return true;
      },
      containerAction: async (id, action, name = '') => {
        const completed = await screens.runContainerAction(id, action, name);
        window.RemoteeCommandPalette?.clearCache?.();
        return completed !== false;
      },
      openStack: async (id) => {
        await navigate('containers');
        screens.openStack(Number(id));
        return true;
      },
      openFile: async (item) => {
        const path = normalizeFilePath(item?.path || '');
        const target = item?.directory ? path : parentDirectory(path);
        await navigate('files', { filePath: target, fileVolumeId: 'samba' });
        screens.navigateFiles('samba', target, path);
        return true;
      },
      previewFile: async (path, volume = 'samba') => {
        const normalized = normalizeFilePath(path);
        const target = parentDirectory(normalized);
        await navigate('files', { filePath: target, fileVolumeId: volume });
        screens.navigateFiles(volume, target, normalized);
        screens.previewFile(volume, normalized);
        return true;
      },
      shareFile: async (item) => {
        const path = normalizeFilePath(item?.path || '');
        if (!path) throw new Error('Không xác định được tệp hoặc thư mục cần chia sẻ.');
        if (navigation.route.screen !== 'files' || navigation.route.fileVolumeId !== 'samba') {
          const target = parentDirectory(path);
          await navigate('files', { filePath: target, fileVolumeId: 'samba' });
          screens.navigateFiles('samba', target, path);
        }
        screens.shareFile({
          name: item?.name || path.split('/').pop() || path,
          path,
          directory: Boolean(item?.directory),
          size: Number(item?.size) || 0,
          modifiedAt: item?.modifiedAt || '',
        });
        return true;
      },
      openProfile: async (id) => navigate('profile', { profileId: Number(id) || user.id }),
      openConversation: async (id) => {
        await navigate('chat');
        screens.openChatConversation(Number(id));
        return true;
      },
      refreshFriends: async () => window.RemoteeFriends?.refresh?.(),
      getUiSettings: () => window.RemoteePreferences?.get(),
      previewUiSettings: (preferences, restartPolling = false) => window.RemoteePreferences?.preview(preferences, restartPolling, 'react-compatibility'),
      syncCurrentUser: (patch = {}) => {
        queryClient.setQueryData<AuthResponse>(['auth', 'me'], (current) => current ? {
          ...current,
          user: {
            ...current.user,
            ...(typeof patch.displayName === 'string' && patch.displayName.trim() ? { displayName: patch.displayName.trim() } : {}),
            ...(typeof patch.avatarUrl === 'string' ? { avatarUrl: patch.avatarUrl } : {}),
          },
        } : current);
      },
      notifyChat: (notification) => window.RemoteeNotifications?.notifyChat(notification),
      openAudit: async () => navigation.navigate('activity'),
      reportDashboardDocker: (docker) => window.RemoteeNotifications?.reportDocker(docker),
      reportDashboardMetrics: (metrics) => window.RemoteeNotifications?.reportMetrics(metrics),
      reportDashboardMetricsError: (message) => window.RemoteeNotifications?.reportMetricsError(message),
    });

    window.RemoteeCommandBridge = bridge;
    return () => {
      if (window.RemoteeCommandBridge === bridge) delete window.RemoteeCommandBridge;
    };
  }, [navigation, queryClient, screens, user.id]);

  return null;
}
