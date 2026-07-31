import { LogOut } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useChatShell } from '../chat/ChatShellContext';
import { useI18n } from '../i18n/I18nProvider';
import {
  accountNavigation,
  navigationGroups,
  type NavigationItem,
  type ScreenName,
} from './navigation';

export function Sidebar({ user, activeScreen, loggingOut, onLogout }: {
  user: RemoteeUser;
  activeScreen: ScreenName;
  loggingOut: boolean;
  onLogout: () => void;
}) {
  const chat = useChatShell();
  const { language, t } = useI18n();
  return (
    <aside className="sidebar">
      <a className="brand brand-home-link" href="/dashboard" data-screen="dashboard" aria-label={language === 'en' ? 'Go to Overview' : 'Về trang Tổng quan'}>
        <img className="brand-mark" src="/assets/symbol/favicon.svg" alt="" />
        <span className="brand-product-copy">
          <strong className="brand-product-name">Remotee</strong>
          <small>{t('shell.serverOperations', {}, { defaultValue: 'Server operations' })}</small>
        </span>
      </a>

      <nav className="navigation" aria-label={t('nav.main', {}, { defaultValue: 'Điều hướng chính' })}>
        {navigationGroups.map((group) => (
          <section className="nav-group" aria-labelledby={group.id} key={group.id}>
            <span id={group.id} className="nav-group-label">{t(group.translationKey, {}, { defaultValue: group.label })}</span>
            {group.items
              .filter((item) => !item.adminOnly || user.role === 'admin')
              .map((item) => <NavigationLink item={item} active={activeScreen === item.screen} badgeCount={item.screen === 'chat' ? chat.unreadCount : 0} key={item.screen} />)}
          </section>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-account-actions">
          {accountNavigation.map((item) => <NavigationLink item={item} active={activeScreen === item.screen} key={item.screen} />)}
          <button id="logout-button" className="nav-item nav-danger" type="button" disabled={loggingOut} aria-busy={loggingOut} onClick={onLogout}>
            <span className="nav-icon" aria-hidden="true"><LogOut /></span>
            <span>{t('nav.signOut', {}, { defaultValue: 'Đăng xuất' })}</span>
          </button>
        </div>
        <div className="signed-in">
          <span id="sidebar-avatar" className={`avatar${user.avatarUrl ? ' has-image' : ''}`}>{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : userInitial(user.displayName)}</span>
          <div><strong id="sidebar-name">{user.displayName}</strong><small id="sidebar-role">{user.role}</small></div>
        </div>
      </div>
    </aside>
  );
}

function NavigationLink({ item, active, badgeCount = 0 }: { item: NavigationItem; active: boolean; badgeCount?: number }) {
  const Icon = item.icon;
  const { t } = useI18n();
  return (
    <a
      className={`nav-item${active ? ' active' : ''}${item.adminOnly ? ' admin-only' : ''}`}
      href={item.href}
      data-screen={item.screen}
      aria-current={active ? 'page' : undefined}
    >
      <span className="nav-icon"><Icon aria-hidden="true" /></span>
      <span>{t(item.translationKey, {}, { defaultValue: item.label })}</span>
      {item.badgeId && badgeCount > 0 ? <b id={item.badgeId} className="nav-badge">{badgeCount > 99 ? '99+' : badgeCount}</b> : null}
    </a>
  );
}

function userInitial(value: string): string {
  return value.trim().slice(0, 1).toUpperCase() || '?';
}
