import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, File, Folder, LoaderCircle, X } from 'lucide-react';
import { filesApi } from '../../files/files-api';
import { normalizeFilePath } from '../../files/files-model';
import type { ChatStorageAttachment } from '../chat-api';

export function StoragePickerDialog({ open, selected, remaining, onSelect, onClose }: {
  open: boolean;
  selected: ChatStorageAttachment[];
  remaining: number;
  onSelect: (item: ChatStorageAttachment) => void;
  onClose: () => void;
}) {
  const [path, setPath] = useState('');
  useEffect(() => { if (open) setPath(''); }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [onClose, open]);
  const query = useQuery({
    queryKey: ['chat', 'storage-picker', path],
    queryFn: () => filesApi.list('samba', path, 0, 250),
    enabled: open,
  });
  const items = useMemo(() => (query.data?.items ?? []).filter((item) => !['.remotee-chat', '.server-manager-chat'].includes(item.name)), [query.data]);
  if (!open) return null;
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  return (
    <div className="react-chat-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section id="react-chat-storage-picker" className="react-chat-modal react-chat-storage-picker" role="dialog" aria-modal="true" aria-labelledby="react-chat-storage-title">
        <header>
          <div><p className="eyebrow">FILE WORKSPACE</p><h3 id="react-chat-storage-title">Chọn tệp từ Storage</h3><p className="muted">Có thể chọn thêm {Math.max(0, remaining)} tệp.</p></div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Đóng"><X /></button>
        </header>
        <nav className="react-chat-storage-breadcrumb" aria-label="Đường dẫn Storage">
          <button type="button" onClick={() => setPath('')}>Storage</button>
          {parts.map((part, index) => (
            <span key={`${part}-${index}`}><ChevronRight /><button type="button" onClick={() => setPath(parts.slice(0, index + 1).join('/'))}>{part}</button></span>
          ))}
        </nav>
        <div className="react-chat-storage-list" aria-busy={query.isFetching}>
          {query.isPending ? <div className="chat-list-empty"><LoaderCircle className="is-spinning" /> Đang tải…</div> : null}
          {query.error ? <div className="chat-list-empty is-error"><strong>{query.error instanceof Error ? query.error.message : 'Không thể tải Storage.'}</strong><button className="button button-secondary button-small" type="button" onClick={() => void query.refetch()}>Thử lại</button></div> : null}
          {!query.isPending && !query.error && !items.length ? <div className="chat-list-empty">Thư mục trống.</div> : null}
          {items.map((item) => {
            const chosen = selected.some((entry) => entry.path === item.path);
            return (
              <article className="react-chat-storage-item" key={item.path}>
                <span className={item.directory ? 'is-directory' : ''}>{item.directory ? <Folder /> : <File />}</span>
                <button className="react-chat-storage-name" type="button" onClick={() => item.directory ? setPath(item.path) : window.open(filesApi.downloadUrl('samba', item.path), '_blank', 'noopener')}>
                  <strong>{item.name}</strong><small>{item.directory ? 'Thư mục' : item.path}</small>
                </button>
                {!item.directory ? <button className={`button button-small ${chosen ? 'button-secondary' : 'button-primary'}`} type="button" disabled={chosen || remaining <= 0} onClick={() => onSelect({ path: item.path, name: item.name, size: item.size })}>{chosen ? 'Đã chọn' : 'Chọn'}</button> : null}
              </article>
            );
          })}
        </div>
        <footer><button className="button button-secondary" type="button" onClick={onClose}>Đóng</button></footer>
      </section>
    </div>
  );
}
