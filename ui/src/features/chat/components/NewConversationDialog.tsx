import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageSquarePlus, X } from 'lucide-react';
import { QueryNotice, SearchField } from '../../../components/ui';
import { chatApi } from '../chat-api';
import { ChatAvatar } from './ChatAvatar';

export function NewConversationDialog({ open, busy, onClose, onCreate }: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate: (memberIds: number[], name: string) => Promise<void>;
}) {
  const usersQuery = useQuery({ queryKey: ['chat', 'users'], queryFn: chatApi.users, enabled: open, staleTime: 30_000 });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [name, setName] = useState('');
  useEffect(() => {
    if (!open) return;
    setSearch(''); setSelected([]); setName('');
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [busy, onClose, open]);
  const users = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (usersQuery.data?.users ?? []).filter((user) => !needle || `${user.displayName} ${user.username}`.toLocaleLowerCase().includes(needle));
  }, [search, usersQuery.data]);
  if (!open) return null;
  const group = selected.length > 1;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected.length || (group && !name.trim())) return;
    await onCreate(selected, name.trim());
  };
  return (
    <div className="react-chat-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section id="react-new-chat-dialog" className="react-chat-modal chat-modal-card" role="dialog" aria-modal="true" aria-labelledby="react-new-chat-title">
        <form onSubmit={(event) => void submit(event)}>
          <header><div className="react-chat-modal-title"><span><MessageSquarePlus /></span><div><p className="eyebrow">NEW CONVERSATION</p><h3 id="react-new-chat-title">Tạo cuộc trò chuyện</h3><p className="muted">Chọn một người để nhắn riêng, hoặc nhiều người để tạo nhóm.</p></div></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Đóng"><X /></button></header>
          {group ? <label>Tên nhóm<input id="chat-group-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} placeholder="Ví dụ: Nhóm vận hành" /></label> : null}
          <SearchField id="chat-user-search" value={search} onChange={setSearch} placeholder="Tên hoặc tài khoản" label="Tìm người dùng" className="chat-member-search" />
          {usersQuery.error ? <QueryNotice error={usersQuery.error} fallback="Không thể tải danh sách người dùng." /> : null}
          <div id="chat-user-options" className="chat-user-options" aria-busy={usersQuery.isFetching}>
            {users.map((user) => (
              <label className="chat-user-option" key={user.id}>
                <input type="checkbox" value={user.id} checked={selected.includes(user.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id))} />
                <ChatAvatar name={user.displayName} />
                <span><strong>{user.displayName}</strong><small>@{user.username}</small></span>
              </label>
            ))}
            {!usersQuery.isPending && !users.length ? <div className="chat-list-empty">Không có người dùng phù hợp.</div> : null}
          </div>
          <footer><span className="muted">{selected.length} người đã chọn</span><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Huỷ</button><button id="create-chat-button" className="button button-primary" type="submit" disabled={busy || !selected.length || (group && !name.trim())}>{busy ? 'Đang tạo…' : 'Bắt đầu'}</button></footer>
        </form>
      </section>
    </div>
  );
}
