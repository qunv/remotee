import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { VaultItem } from '../security-api';
import { securityDate } from '../security-model';
import { SecurityEmpty, SecurityPanel, StatePill } from './SecurityPanel';

export function VaultPanel({ items, loading, busy, onCreate, onDelete }: { items: VaultItem[]; loading: boolean; busy: boolean; onCreate: () => void; onDelete: (item: VaultItem) => void }) {
  return <SecurityPanel eyebrow="ENCRYPTED SECRETS" title="Secrets Vault" detail="Lưu bí mật mã hoá thay vì nhúng vào URL hoặc config." action={<button id="security-open-vault-form" className="button button-primary button-small" type="button" onClick={onCreate}><Plus /> Lưu secret</button>}>
    <div id="security-vault-list" className="react-security-list">{loading ? <SecurityEmpty>Đang tải Secrets Vault…</SecurityEmpty> : items.length ? items.map((item) => <article key={item.id}><span><ShieldCheck /></span><div><div><strong>{item.name}</strong><StatePill active activeLabel="Encrypted" /></div><small>{item.description || 'Không có mô tả'}</small><small>Cập nhật {securityDate(item.updatedAt)} · {item.createdByName || 'Admin'}</small></div><button className="button button-danger button-small" type="button" data-security-delete-secret={item.id} onClick={() => onDelete(item)} disabled={busy}><Trash2 /> Xoá</button></article>) : <SecurityEmpty>Secrets Vault đang trống.</SecurityEmpty>}</div>
  </SecurityPanel>;
}
