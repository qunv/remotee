import { memo, useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authApi, type RemoteeUser } from '../../lib/api';
import { ChatShellProvider } from '../chat/ChatShellContext';
import { FriendsSidebar } from '../friends/components/FriendsSidebar';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { SecurityReauthDialog } from '../security/components/SecurityReauthDialog';
import { CommandPalette } from '../command-palette/CommandPalette';
import { NotificationProvider } from '../notifications/NotificationProvider';
import { FriendsProvider } from '../friends/FriendsProvider';
import { UiPreferencesProvider } from '../preferences/UiPreferencesProvider';
import { I18nProvider, useI18n } from '../i18n/I18nProvider';
import { NavigationProvider, useNavigation } from './NavigationProvider';
import type { ScreenLifecycleAdapter } from './screen-lifecycle';
import { CompatibilityBridge } from '../legacy/CompatibilityBridge';

export function AuthenticatedShell({ user, screens }: { user: RemoteeUser; screens: ScreenLifecycleAdapter }) {
  return (
    <UiPreferencesProvider user={user}>
      <I18nProvider>
        <NavigationProvider user={user} screens={screens}>
          <AuthenticatedShellContent user={user} screens={screens} />
        </NavigationProvider>
      </I18nProvider>
    </UiPreferencesProvider>
  );
}

function AuthenticatedShellContent({ user, screens }: { user: RemoteeUser; screens: ScreenLifecycleAdapter }) {
  const { activeScreen, registerScreenHost } = useNavigation();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);
  const [palette, setPalette] = useState({ open: false, initialValue: '' });
  const openCommandPalette = useCallback((initialValue = '') => setPalette({ open: true, initialValue }), []);
  const closeCommandPalette = useCallback(() => setPalette((current) => ({ ...current, open: false })), []);
  const logout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await authApi.logout();
    } catch {
      // A local redirect still ends the client session if the server is unavailable.
    } finally {
      queryClient.clear();
      window.location.replace('/login');
    }
  }, [loggingOut, queryClient]);

  return (
    <NotificationProvider user={user}>
      <ChatShellProvider user={user}>
        <FriendsProvider user={user}>
          <CompatibilityBridge user={user} screens={screens} />
          <div id="app-shell" className="app-shell" data-role={user.role} data-react-shell="true">
            <a className="skip-link" href="#screen-root">{t('nav.skip', {}, { defaultValue: 'Bỏ qua điều hướng' })}</a>
            <Sidebar user={user} activeScreen={activeScreen} loggingOut={loggingOut} onLogout={() => void logout()} />
            <main className="main-content">
              <Topbar activeScreen={activeScreen} onOpenCommandPalette={openCommandPalette} />
              <ScreenHost register={registerScreenHost} />
            </main>
            <FriendsSidebar />
            <SecurityReauthDialog />
            <CommandPalette open={palette.open} initialValue={palette.initialValue} onOpen={openCommandPalette} onClose={closeCommandPalette} />
          </div>
        </FriendsProvider>
      </ChatShellProvider>
    </NotificationProvider>
  );
}

const ScreenHost = memo(function ScreenHost({ register }: { register: (host: HTMLElement | null) => void }) {
  return <section ref={register} id="screen-root" className="screen-root" tabIndex={-1} aria-live="polite" aria-busy="true" />;
});
