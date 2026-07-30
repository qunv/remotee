import type { RemoteeUser } from '../../lib/api';
import { ChatShellProvider } from '../chat/ChatShellContext';
import { FriendsSidebar } from './FriendsSidebar';
import { screenFromLocation } from './navigation';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AuthenticatedShell({ user }: { user: RemoteeUser }) {
  const activeScreen = screenFromLocation();

  return (
    <ChatShellProvider user={user}>
    <div id="app-shell" className="app-shell" data-role={user.role} data-react-shell="true">
      <a className="skip-link" href="#screen-root" data-i18n="nav.skip">Bỏ qua điều hướng</a>
      <Sidebar user={user} activeScreen={activeScreen} />
      <main className="main-content">
        <Topbar activeScreen={activeScreen} />
        <section id="screen-root" className="screen-root" tabIndex={-1} aria-live="polite" aria-busy="true">
          <div className="screen-loading" data-i18n="screen.loading">Đang tải màn hình…</div>
        </section>
      </main>
      <FriendsSidebar />
    </div>
    </ChatShellProvider>
  );
}
