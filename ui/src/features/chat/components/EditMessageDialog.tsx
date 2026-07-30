import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, X } from 'lucide-react';
import type { ChatMessage } from '../chat-api';

export function EditMessageDialog({ message, busy, onClose, onSave }: {
  message: ChatMessage | null;
  busy: boolean;
  onClose: () => void;
  onSave: (content: string) => Promise<void>;
}) {
  const [content, setContent] = useState('');
  useEffect(() => { setContent(message?.content ?? ''); }, [message]);
  useEffect(() => {
    if (!message) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [busy, message, onClose]);
  if (!message) return null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = content.trim();
    if (!value || value === message.content) return;
    await onSave(value);
  };
  return (
    <div className="react-chat-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section id="react-edit-chat-message" className="react-chat-modal react-edit-chat-message" role="dialog" aria-modal="true" aria-labelledby="react-edit-chat-title">
        <form onSubmit={(event) => void submit(event)}>
          <header><div className="react-chat-modal-title"><span><Pencil /></span><div><p className="eyebrow">MESSAGE</p><h3 id="react-edit-chat-title">Chỉnh sửa tin nhắn</h3></div></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Đóng"><X /></button></header>
          <label>Nội dung<textarea id="react-edit-chat-content" rows={6} maxLength={4000} value={content} onChange={(event) => setContent(event.target.value)} required autoFocus /></label>
          <footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Huỷ</button><button className="button button-primary" type="submit" disabled={busy || !content.trim() || content.trim() === message.content}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button></footer>
        </form>
      </section>
    </div>
  );
}
