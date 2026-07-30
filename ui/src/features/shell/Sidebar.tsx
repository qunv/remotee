import { LogOut } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useChatShell } from '../chat/ChatShellContext';
import {
  accountNavigation,
  navigationGroups,
  type NavigationItem,
  type ScreenName,
} from './navigation';

export function Sidebar({ user, activeScreen }: { user: RemoteeUser; activeScreen: ScreenName }) {
  const chat = useChatShell();
  return (
    <aside className="sidebar">
      <a className="brand brand-home-link" href="/dashboard" data-screen="dashboard" aria-label="Về trang Tổng quan">
        <img className="brand-mark" src="/assets/symbol/favicon.svg" alt="" />
        <span className="brand-product-copy">
          <strong className="brand-product-name">Remotee</strong>
          <small data-i18n="shell.serverOperations">Server operations</small>
        </span>
      </a>

      <nav className="navigation" aria-label="Điều hướng chính" data-i18n-attrs="aria-label:nav.main">
        {navigationGroups.map((group) => (
          <section className="nav-group" aria-labelledby={group.id} key={group.id}>
            <span id={group.id} className="nav-group-label" data-i18n={group.translationKey}>{group.label}</span>
            {group.items
              .filter((item) => !item.adminOnly || user.role === 'admin')
              .map((item) => <NavigationLink item={item} active={activeScreen === item.screen} badgeCount={item.screen === 'chat' ? chat.unreadCount : 0} key={item.screen} />)}
          </section>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-account-actions">
          {accountNavigation.map((item) => <NavigationLink item={item} active={activeScreen === item.screen} key={item.screen} />)}
          <button id="logout-button" className="nav-item nav-danger" type="button">
            <span className="nav-icon" aria-hidden="true"><LogOut /></span>
            <span data-i18n="nav.signOut">Đăng xuất</span>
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
  return (
    <a
      className={`nav-item${active ? ' active' : ''}${item.adminOnly ? ' admin-only' : ''}`}
      href={item.href}
      data-screen={item.screen}
      aria-current={active ? 'page' : undefined}
    >
      <span className="nav-icon"><Icon aria-hidden="true" /></span>
      <span data-i18n={item.translationKey}>{item.label}</span>
      {item.badgeId && badgeCount > 0 ? <b id={item.badgeId} className="nav-badge">{badgeCount > 99 ? '99+' : badgeCount}</b> : null}
    </a>
  );
}

function userInitial(value: string): string {
  return value.trim().slice(0, 1).toUpperCase() || '?';
}
