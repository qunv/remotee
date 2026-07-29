import { Bell, MessageSquare, Moon, Search, Users } from 'lucide-react';
import type { ScreenName } from './navigation';
import { screenHeadings } from './navigation';

export function Topbar({ activeScreen }: { activeScreen: ScreenName }) {
  const heading = screenHeadings[activeScreen];
  const hostname = window.location.hostname || 'remotee-server';
  const localEnvironment = ['localhost', '127.0.0.1', '::1'].includes(hostname) || hostname.endsWith('.local');

  return (
    <header className="topbar">
      <div className="topbar-context">
        <div className="environment-switcher" aria-label="Môi trường và máy chủ hiện tại" data-i18n-attrs="aria-label:shell.environmentServer">
          <span className="environment-indicator" aria-hidden="true" />
          <span className="environment-copy">
            <small id="workspace-environment">{localEnvironment ? 'Local' : 'Production'}</small>
            <strong id="workspace-server" title={hostname}>{hostname}</strong>
          </span>
        </div>
        <span className="topbar-divider" aria-hidden="true" />
        <div className="topbar-title"><p id="page-kicker" className="eyebrow">{heading.kicker}</p><h2 id="page-title">{heading.title}</h2></div>
      </div>

      <button id="command-palette-trigger" className="command-palette-trigger" type="button" aria-haspopup="dialog" aria-controls="command-palette-backdrop">
        <span className="command-palette-trigger-icon" aria-hidden="true"><Search /></span>
        <span className="command-palette-trigger-text" data-i18n="shell.commandPlaceholder">Tìm kiếm hoặc chạy lệnh…</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="topbar-actions">
        <div className="operations-status">
          <span id="docker-status" className="status-chip neutral" data-i18n="shell.checkingSystem">● Đang kiểm tra hệ thống</span>
          <small id="workspace-updated-at" data-i18n="shell.noUpdates">Chưa cập nhật</small>
        </div>
        <ChatQuickCenter />
        <FriendsQuickCenter />
        <NotificationCenter />
        <button id="theme-toggle" className="button button-secondary" type="button" aria-pressed="false">
          <span id="theme-toggle-icon" aria-hidden="true"><Moon /></span>
          <span id="theme-toggle-label" className="topbar-action-label" data-i18n="shell.darkMode">Giao diện tối</span>
        </button>
      </div>
    </header>
  );
}

function ChatQuickCenter() {
  return (
    <div id="chat-quick-center" className="notification-center chat-quick-center">
      <button id="chat-quick-button" className="notification-button" type="button" aria-label="Tin nhắn" aria-controls="chat-quick-panel" aria-expanded="false">
        <MessageSquare aria-hidden="true" />
        <span id="chat-topbar-badge" className="topbar-message-badge hidden">0</span>
      </button>
      <section id="chat-quick-panel" className="notification-panel chat-quick-panel hidden" aria-labelledby="chat-quick-title">
        <div className="notification-heading"><div><p className="eyebrow">MESSAGES</p><h3 id="chat-quick-title">Tin nhắn</h3></div><span id="chat-quick-unread" className="notification-unread-label">0 mới</span></div>
        <div id="chat-quick-list" className="chat-quick-list"><div className="notification-empty"><span>✉</span><strong>Chưa có cuộc trò chuyện</strong></div></div>
        <div className="notification-footer"><button className="notification-show-all" type="button" data-open-full-chat>Xem tất cả tin nhắn</button></div>
      </section>
    </div>
  );
}

function FriendsQuickCenter() {
  return (
    <div id="friends-quick-center" className="notification-center">
      <button id="friends-sidebar-button" className="notification-button friends-sidebar-button" type="button" title="Bạn bè" aria-label="Mở bảng bạn bè" aria-controls="friends-quick-panel" aria-expanded="false">
        <Users aria-hidden="true" />
        <span id="friends-button-badge" className="topbar-message-badge hidden" aria-hidden="true">0</span>
      </button>
      <section id="friends-quick-panel" className="notification-panel friends-quick-panel hidden" aria-labelledby="friends-quick-title">
        <div className="notification-heading"><div><p className="eyebrow">CONTACTS</p><h3 id="friends-quick-title">Bạn bè</h3></div><span id="friends-quick-unread" className="notification-unread-label">0 mới</span></div>
        <div id="friends-quick-list" className="friends-quick-list" />
        <div className="notification-footer"><button className="notification-show-all" type="button" data-open-friends-sidebar>Mở danh sách đầy đủ</button></div>
      </section>
    </div>
  );
}

function NotificationCenter() {
  return (
    <div id="notification-center" className="notification-center">
      <button id="notification-button" className="notification-button" type="button" aria-label="Thông báo" aria-controls="notification-panel" aria-expanded="false">
        <Bell aria-hidden="true" />
        <span id="notification-dot" className="notification-dot hidden" aria-hidden="true" />
      </button>
      <section id="notification-panel" className="notification-panel hidden" aria-labelledby="notification-title">
        <div className="notification-heading"><div><p className="eyebrow">SERVER &amp; MESSAGES</p><h3 id="notification-title">Thông báo</h3></div><span id="notification-unread-label" className="notification-unread-label">0 mới</span></div>
        <div id="notification-list" className="notification-list" role="list" />
        <div className="notification-footer"><button id="notification-show-all" className="notification-show-all" type="button">Xem toàn bộ</button></div>
      </section>
    </div>
  );
}
