import { MessageSquare, Pencil, Trash2, UserRound } from 'lucide-react';
import { SearchField } from '../../../components/ui';
import type { AccessUser } from '../access-api';
import { formatAccessDate, roleLabel, siteScopeLabel } from '../access-model';

export function UsersWorkspace({ users, currentUserId, search, loading, busyUserId, onSearch, onEdit, onDelete, onProfile, onMessage }: {
  users: AccessUser[];
  currentUserId: number;
  search: string;
  loading: boolean;
  busyUserId: number | null;
  onSearch: (value: string) => void;
  onEdit: (user: AccessUser) => void;
  onDelete: (user: AccessUser) => void;
  onProfile: (id: number) => void;
  onMessage: (id: number) => void;
}) {
  return (
    <section className="panel react-access-workspace" data-access-workspace="users">
      <header><div><p className="eyebrow">IDENTITIES</p><h3>Người dùng</h3><p className="muted">Role, site access, trạng thái tài khoản và thời điểm khởi tạo.</p></div><SearchField id="access-user-search" value={search} onChange={onSearch} placeholder="Tên, tài khoản, role hoặc site…" label="Tìm người dùng" /></header>
      <div className="table-wrap"><table><thead><tr><th>Người dùng</th><th>Vai trò</th><th>Site được cấp</th><th>Trạng thái</th><th>Khởi tạo</th><th className="actions-column">Actions</th></tr></thead>
        <tbody id="users-table" aria-busy={loading}>
          {users.map((user) => <UserRow user={user} currentUserId={currentUserId} busy={busyUserId === user.id} onEdit={onEdit} onDelete={onDelete} onProfile={onProfile} onMessage={onMessage} key={user.id} />)}
          {!loading && !users.length ? <tr><td colSpan={6} className="empty-state">Không có người dùng phù hợp.</td></tr> : null}
          {loading && !users.length ? <tr><td colSpan={6} className="empty-state">Đang tải người dùng…</td></tr> : null}
        </tbody>
      </table></div>
    </section>
  );
}

function UserRow({ user, currentUserId, busy, onEdit, onDelete, onProfile, onMessage }: {
  user: AccessUser; currentUserId: number; busy: boolean;
  onEdit: (user: AccessUser) => void; onDelete: (user: AccessUser) => void;
  onProfile: (id: number) => void; onMessage: (id: number) => void;
}) {
  const own = user.id === currentUserId;
  return <tr data-access-user-id={user.id}>
    <td><button className="react-access-identity" type="button" data-view-profile={user.id} onClick={() => onProfile(user.id)} disabled={!user.active}><span className="react-access-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.displayName.slice(0, 1).toUpperCase()}</span><span><strong>{user.displayName}</strong><small>@{user.username}</small></span></button></td>
    <td><span className={`role-pill role-${user.role}`}>{roleLabel(user.role)}</span></td>
    <td><span className={`react-access-scope${user.role === 'admin' ? ' is-all' : ''}`}>{siteScopeLabel(user)}</span></td>
    <td><span className={`state-pill ${user.active ? 'active-pill' : 'inactive-pill'}`}>{user.active ? 'Đang hoạt động' : 'Đã khoá'}</span></td>
    <td>{formatAccessDate(user.createdAt)}</td>
    <td className="actions"><div className="action-group">
      {user.active && !own ? <button className="button button-small button-secondary" type="button" data-message-user={user.id} onClick={() => onMessage(user.id)} aria-label={`Nhắn tin cho ${user.displayName}`}><MessageSquare /></button> : null}
      <button className="button button-small button-secondary" type="button" data-edit-user={user.id} onClick={() => onEdit(user)} disabled={busy}><Pencil /> Sửa</button>
      {!own ? <button className="button button-small button-danger" type="button" data-delete-user={user.id} onClick={() => onDelete(user)} disabled={busy}><Trash2 /> Xoá</button> : <span className="react-access-self"><UserRound /> Bạn</span>}
    </div></td>
  </tr>;
}
