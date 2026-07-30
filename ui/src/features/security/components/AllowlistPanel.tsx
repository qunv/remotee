import { Network, Plus, Trash2 } from 'lucide-react';
import type { AllowlistItem } from '../security-api';
import { securityDate } from '../security-model';
import { SecurityEmpty, SecurityPanel, StatePill } from './SecurityPanel';

export function AllowlistPanel({ items, currentIp, loading, busy, onCreate, onDelete }: { items: AllowlistItem[]; currentIp: string; loading: boolean; busy: boolean; onCreate: () => void; onDelete: (item: AllowlistItem) => void }) {
  return <SecurityPanel eyebrow="ADMIN NETWORK POLICY" title="IP allowlist" detail="Giới hạn truy cập Admin theo CIDR được phê duyệt." action={<button id="security-open-allowlist-form" className="button button-primary button-small" type="button" onClick={onCreate}><Plus /> Thêm CIDR</button>}>
    <p id="security-current-ip" className="react-security-current-ip">IP hiện tại: {currentIp || 'không xác định'}</p>
    <div id="security-allowlist-list" className="react-security-list">{loading ? <SecurityEmpty>Đang tải allowlist…</SecurityEmpty> : items.length ? items.map((item) => <article key={item.id}><span><Network /></span><div><div><strong>{item.cidr}</strong><StatePill active={item.enabled} activeLabel="Enabled" inactiveLabel="Disabled" /></div><small>{item.label || 'Không có nhãn'} · tạo {securityDate(item.createdAt)}</small></div><button className="button button-danger button-small" type="button" data-security-delete-allowlist={item.id} onClick={() => onDelete(item)} disabled={busy}><Trash2 /> Xoá</button></article>) : <SecurityEmpty>Allowlist đang trống.</SecurityEmpty>}</div>
  </SecurityPanel>;
}
