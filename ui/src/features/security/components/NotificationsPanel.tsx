import { BellRing, CheckCheck } from 'lucide-react';
import type { SecurityNotification } from '../security-api';
import { securityDate } from '../security-model';
import { SecurityEmpty, SecurityPanel, StatePill } from './SecurityPanel';

export function NotificationsPanel({ notifications, loading, busy, onRead }: { notifications: SecurityNotification[]; loading: boolean; busy: boolean; onRead: () => void }) {
  const unread = notifications.some((item) => !item.read);
  return <SecurityPanel eyebrow="LOGIN ALERTS" title="Đăng nhập và thiết bị mới" detail="Review các lần xuất hiện mới của tài khoản." action={<button id="security-read-notifications" className="button button-secondary button-small" type="button" onClick={onRead} disabled={busy || !unread}><CheckCheck /> Đánh dấu đã đọc</button>}>
    <div id="security-notification-list" className="react-security-list">{loading ? <SecurityEmpty>Đang tải cảnh báo…</SecurityEmpty> : notifications.length ? notifications.map((item) => <article className={!item.read ? 'is-unread' : ''} key={item.id}><span><BellRing /></span><div><div><strong>{item.title}</strong>{!item.read ? <StatePill active activeLabel="New" /> : null}</div><small>{item.message}</small><small>{securityDate(item.createdAt)}</small></div></article>) : <SecurityEmpty>Không có cảnh báo đăng nhập.</SecurityEmpty>}</div>
  </SecurityPanel>;
}
