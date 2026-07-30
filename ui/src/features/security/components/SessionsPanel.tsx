import { LogOut, MonitorSmartphone, Smartphone } from 'lucide-react';
import type { SecuritySession } from '../security-api';
import { securityDate } from '../security-model';
import { SecurityEmpty, SecurityPanel, StatePill } from './SecurityPanel';

export function SessionsPanel({ sessions, loading, busy, onRevoke, onRevokeOthers }: { sessions: SecuritySession[]; loading: boolean; busy: boolean; onRevoke: (item: SecuritySession) => void; onRevokeOthers: () => void }) {
  return <SecurityPanel eyebrow="IDENTITY & SESSIONS" title="Thiết bị và phiên đăng nhập" detail="Thu hồi phiên không còn tin cậy; phiên hiện tại luôn được nhận diện rõ." action={<button id="security-revoke-other-sessions" className="button button-danger button-small" type="button" onClick={onRevokeOthers} disabled={busy || !sessions.some((item) => item.active && !item.current)}><LogOut /> Đăng xuất thiết bị khác</button>}>
    <div id="security-session-list" className="react-security-list">{loading ? <SecurityEmpty>Đang tải phiên đăng nhập…</SecurityEmpty> : sessions.length ? sessions.map((item) => <article className={item.current ? 'is-current' : ''} key={item.sessionId}><span>{item.deviceName.toLowerCase().includes('mobile') ? <Smartphone /> : <MonitorSmartphone />}</span><div><div><strong>{item.deviceName || 'Thiết bị không xác định'}</strong><StatePill active={item.active} activeLabel={item.current ? 'Phiên hiện tại' : 'Active'} /></div><small>{item.ipAddress} · hoạt động {securityDate(item.lastSeenAt)}</small><small>Đăng nhập {securityDate(item.createdAt)} · hết hạn {securityDate(item.expiresAt)}</small></div>{item.active && !item.current ? <button className="button button-danger button-small" type="button" data-security-revoke-session={item.sessionId} onClick={() => onRevoke(item)} disabled={busy}>Thu hồi</button> : null}</article>) : <SecurityEmpty>Không có phiên đăng nhập.</SecurityEmpty>}</div>
  </SecurityPanel>;
}
