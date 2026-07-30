import { memo, useCallback, useState } from 'react';
import type { RemoteeUser } from '../../lib/api';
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

export function AuthenticatedShell({ user, screens }: { user: RemoteeUser; screens: ScreenLifecycleAdapter }) {
  return (
    <UiPreferencesProvider user={user}>
      <I18nProvider>
        <NavigationProvider user={user} screens={screens}>
          <AuthenticatedShellContent user={user} />
        </NavigationProvider>
      </I18nProvider>
    </UiPreferencesProvider>
  );
}

function AuthenticatedShellContent({ user }: { user: RemoteeUser }) {
  const { activeScreen, registerScreenHost } = useNavigation();
  const { t } = useI18n();
  const [palette, setPalette] = useState({ open: false, initialValue: '' });
  const openCommandPalette = useCallback((initialValue = '') => setPalette({ open: true, initialValue }), []);
  const closeCommandPalette = useCallback(() => setPalette((current) => ({ ...current, open: false })), []);

  return (
    <NotificationProvider user={user}>
      <ChatShellProvider user={user}>
        <FriendsProvider user={user}>
          <div id="app-shell" className="app-shell" data-role={user.role} data-react-shell="true">
            <a className="skip-link" href="#screen-root">{t('nav.skip', {}, { defaultValue: 'Bỏ qua điều hướng' })}</a>
            <Sidebar user={user} activeScreen={activeScreen} />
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
