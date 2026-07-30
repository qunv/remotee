import { AlertTriangle, Bell, Check, MessageSquare, Pin } from 'lucide-react';
import { notificationPreviewSize } from './notification-model';
import type { NotificationItem } from './notification-types';
import { useNotifications } from './NotificationProvider';

export function OperationsStatus() {
  const notifications = useNotifications();
  const statusClass = notifications.docker.online === null ? 'neutral' : notifications.docker.online ? 'online' : 'offline';
  const statusText = notifications.docker.online === null
    ? '● Đang kiểm tra hệ thống'
    : notifications.docker.online
      ? '● Docker online'
      : `● ${notifications.docker.message || 'Docker offline'}`;
  return (
    <div className="operations-status" data-react-health-status="true">
      <span id="docker-status" className={`status-chip ${statusClass}`}>{statusText}</span>
      <small id="workspace-updated-at">{formatUpdatedAt(notifications.updatedAt, notifications.language)}</small>
    </div>
  );
}

export function NotificationCenter() {
  const notifications = useNotifications();
  const hasMore = notifications.items.length > notificationPreviewSize;
  return (
    <div id="notification-center" className="notification-center" data-react-notification-center="true">
      <button
        id="notification-button"
        className={`notification-button${notifications.unreadCount ? ' has-unread' : ''}`}
        type="button"
        aria-label={notifications.unreadCount ? `Thông báo, ${notifications.unreadCount} chưa đọc` : 'Thông báo, không có tin mới'}
        aria-controls="notification-panel"
        aria-expanded={notifications.open}
        onClick={(event) => { event.stopPropagation(); notifications.toggleOpen(); }}
      >
        <Bell aria-hidden="true" />
        <span id="notification-dot" className={`notification-dot${notifications.unreadCount ? '' : ' hidden'}`} aria-hidden="true" />
      </button>
      <section id="notification-panel" className={`notification-panel${notifications.open ? '' : ' hidden'}`} aria-labelledby="notification-title">
        <div className="notification-heading">
          <div><p className="eyebrow">SERVER &amp; MESSAGES</p><h3 id="notification-title">Thông báo</h3></div>
          <span id="notification-unread-label" className="notification-unread-label">{notifications.unreadCount} mới</span>
        </div>
        <div id="notification-list" className="notification-list" role="list">
          {notifications.visibleItems.length
            ? notifications.visibleItems.map((item) => <NotificationRow item={item} key={item.id} />)
            : <div className="notification-empty"><span aria-hidden="true"><Check /></span><strong>Server đang ổn định</strong><p>Chưa ghi nhận trạng thái bất thường.</p></div>}
        </div>
        <div className={`notification-footer${hasMore ? '' : ' hidden'}`}>
          <button id="notification-show-all" className="notification-show-all" type="button" onClick={notifications.toggleShowAll}>
            {notifications.showAll ? 'Thu gọn' : `Xem toàn bộ (${notifications.items.length})`}
          </button>
        </div>
      </section>
    </div>
  );
}

function NotificationRow({ item }: { item: NotificationItem }) {
  const notifications = useNotifications();
  if (item.type === 'chat' && item.conversationId) {
    return (
      <button className={`notification-item notification-chat${item.read ? '' : ' is-unread'}`} type="button" role="listitem" data-chat-notification={item.conversationId} onClick={() => notifications.openChat(item.conversationId)}>
        <span className="notification-severity" aria-hidden="true"><MessageSquare /></span>
        <span className="notification-content"><span className="notification-item-heading"><strong>{item.title}</strong></span><p>{item.message}</p><time dateTime={new Date(item.createdAt).toISOString()}>{notificationTime(item.createdAt, notifications.language)} · Mở trò chuyện</time></span>
      </button>
    );
  }
  const severityLabel = item.severity === 'critical' ? 'Nguy cấp' : item.severity === 'warning' ? 'Cảnh báo' : 'Đã phục hồi';
  return (
    <article className={`notification-item severity-${item.severity}${item.read ? '' : ' is-unread'}${item.pinned ? ' is-pinned' : ''}`} role="listitem">
      <span className="notification-severity" aria-label={severityLabel}>{item.severity === 'resolved' ? <Check /> : <AlertTriangle />}</span>
      <div className="notification-content">
        <div className="notification-item-heading">
          <strong>{item.title}</strong>
          <button className="notification-pin" type="button" data-notification-pin={item.id} aria-label={`${item.pinned ? 'Bỏ đánh dấu' : 'Đánh dấu'} ${item.title}`} aria-pressed={item.pinned} onClick={() => notifications.togglePin(item.id)}><Pin aria-hidden="true" /></button>
        </div>
        <p>{item.message}</p>
        <time dateTime={new Date(item.createdAt).toISOString()}>{notificationTime(item.createdAt, notifications.language)}</time>
      </div>
    </article>
  );
}

function notificationTime(value: number, language: 'vi' | 'en'): string {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Number(value)) / 1000));
  if (language === 'en') {
    if (elapsedSeconds < 60) return 'Just now';
    if (elapsedSeconds < 3600) return `${Math.floor(elapsedSeconds / 60)} minutes ago`;
    if (elapsedSeconds < 86400) return `${Math.floor(elapsedSeconds / 3600)} hours ago`;
  } else {
    if (elapsedSeconds < 60) return 'Vừa xong';
    if (elapsedSeconds < 3600) return `${Math.floor(elapsedSeconds / 60)} phút trước`;
    if (elapsedSeconds < 86400) return `${Math.floor(elapsedSeconds / 3600)} giờ trước`;
  }
  return new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function formatUpdatedAt(value: number | null, language: 'vi' | 'en'): string {
  if (!value) return language === 'en' ? 'No updates yet' : 'Chưa cập nhật';
  const time = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value));
  return language === 'en' ? `Updated at ${time}` : `Cập nhật lúc ${time}`;
}
