import { memo } from 'react';
import type { RemoteeUser } from '../../lib/api';
import { ChatShellProvider } from '../chat/ChatShellContext';
import { FriendsSidebar } from './FriendsSidebar';
import { screenFromLocation } from './navigation';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { SecurityReauthDialog } from '../security/components/SecurityReauthDialog';

export function AuthenticatedShell({ user }: { user: RemoteeUser }) {
  const activeScreen = screenFromLocation();

  return (
    <ChatShellProvider user={user}>
    <div id="app-shell" className="app-shell" data-role={user.role} data-react-shell="true">
      <a className="skip-link" href="#screen-root" data-i18n="nav.skip">Bỏ qua điều hướng</a>
      <Sidebar user={user} activeScreen={activeScreen} />
      <main className="main-content">
        <Topbar activeScreen={activeScreen} />
        <ScreenHost />
      </main>
      <FriendsSidebar />
      <SecurityReauthDialog />
    </div>
    </ChatShellProvider>
  );
}

const ScreenHost = memo(function ScreenHost() {
  return <section id="screen-root" className="screen-root" tabIndex={-1} aria-live="polite" aria-busy="true" />;
});
