import { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, MoreHorizontal, X } from 'lucide-react';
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
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const morePanelRef = useRef<HTMLElement>(null);
  const restoreMoreFocusRef = useRef(false);
  const availableNavigation = useMemo(
    () => navigationGroups.flatMap((group) => group.items).filter((item) => !item.adminOnly || user.role === 'admin'),
    [user.role],
  );
  const primaryScreens = useMemo(() => new Set<ScreenName>(['dashboard', 'containers', 'files', 'chat']), []);
  const mobilePrimary = availableNavigation.filter((item) => primaryScreens.has(item.screen));
  const mobileSecondary = [...availableNavigation.filter((item) => !primaryScreens.has(item.screen)), ...accountNavigation];
  const moreActive = mobileSecondary.some((item) => item.screen === activeScreen);
  const moreLabel = t('nav.more', {}, { defaultValue: language === 'en' ? 'More' : 'Thêm' });

  useEffect(() => setMoreOpen(false), [activeScreen]);
  useEffect(() => {
    if (!moreOpen) return;
    const frame = window.requestAnimationFrame(() => morePanelRef.current?.querySelector<HTMLElement>('a, button')?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      restoreMoreFocusRef.current = true;
      setMoreOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (moreOpen || !restoreMoreFocusRef.current) return;
    restoreMoreFocusRef.current = false;
    const frame = window.requestAnimationFrame(() => moreTriggerRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [moreOpen]);

  const closeMore = (restoreFocus = false) => {
    restoreMoreFocusRef.current = restoreFocus;
    setMoreOpen(false);
  };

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

      <nav className="mobile-navigation" aria-label={t('nav.mobileMain', {}, { defaultValue: language === 'en' ? 'Mobile navigation' : 'Điều hướng di động' })}>
        {mobilePrimary.map((item) => (
          <NavigationLink
            item={item}
            active={activeScreen === item.screen}
            badgeCount={item.screen === 'chat' ? chat.unreadCount : 0}
            badgeId={false}
            key={item.screen}
          />
        ))}
        <button
          ref={moreTriggerRef}
          id="mobile-more-trigger"
          className={`nav-item mobile-more-trigger${moreActive ? ' active' : ''}`}
          type="button"
          aria-expanded={moreOpen}
          aria-controls="mobile-more-panel"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <span className="nav-icon" aria-hidden="true"><MoreHorizontal /></span>
          <span>{moreLabel}</span>
        </button>
      </nav>

      {moreOpen ? <>
        <button className="mobile-more-backdrop" type="button" aria-label={language === 'en' ? 'Close more navigation' : 'Đóng điều hướng mở rộng'} onClick={() => closeMore(true)} />
        <section ref={morePanelRef} id="mobile-more-panel" className="mobile-more-panel" aria-label={moreLabel}>
          <header>
            <div>
              <strong>{moreLabel}</strong>
              <small>{user.displayName} · {user.role}</small>
            </div>
            <button className="icon-button" type="button" aria-label={language === 'en' ? 'Close' : 'Đóng'} onClick={() => closeMore(true)}><X /></button>
          </header>
          <div className="mobile-more-links">
            {mobileSecondary.map((item) => <NavigationLink item={item} active={activeScreen === item.screen} badgeId={false} key={item.screen} />)}
          </div>
          <button className="nav-item nav-danger mobile-more-logout" type="button" disabled={loggingOut} aria-busy={loggingOut} onClick={onLogout}>
            <span className="nav-icon" aria-hidden="true"><LogOut /></span>
            <span>{t('nav.signOut', {}, { defaultValue: 'Đăng xuất' })}</span>
          </button>
        </section>
      </> : null}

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

function NavigationLink({ item, active, badgeCount = 0, badgeId = true }: { item: NavigationItem; active: boolean; badgeCount?: number; badgeId?: boolean }) {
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
      {item.badgeId && badgeCount > 0 ? <b id={badgeId ? item.badgeId : undefined} className="nav-badge">{badgeCount > 99 ? '99+' : badgeCount}</b> : null}
    </a>
  );
}

function userInitial(value: string): string {
  return value.trim().slice(0, 1).toUpperCase() || '?';
}
