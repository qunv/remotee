import { useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, Pencil, X } from 'lucide-react';
import type { FileItem } from '../files-api';

type State = { mode: 'create'; path: string } | { mode: 'rename'; item: FileItem } | null;

export function FileMutationModal({ state, busy, onClose, onCreate, onRename }: {
  state: State;
  busy: boolean;
  onClose: () => void;
  onCreate: (path: string, name: string) => void;
  onRename: (item: FileItem, name: string) => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => { setName(state?.mode === 'rename' ? state.item.name : ''); }, [state]);
  if (!state) return null;
  const rename = state.mode === 'rename';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = name.trim();
    if (!value) return;
    if (rename) onRename(state.item, value);
    else onCreate(state.path, value);
  };
  return <div className="react-file-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section id="react-file-mutation-modal" className="react-file-form-modal" role="dialog" aria-modal="true" aria-labelledby="react-file-mutation-title"><form onSubmit={submit}><header><div className="react-file-form-title"><span>{rename ? <Pencil /> : <FolderPlus />}</span><div><p className="eyebrow">FILE WORKSPACE</p><h3 id="react-file-mutation-title">{rename ? `Đổi tên ${state.item.name}` : 'Tạo thư mục'}</h3></div></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Đóng"><X /></button></header><label>{rename ? 'Tên mới' : 'Tên thư mục'}<input id="react-file-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={255} autoFocus placeholder={rename ? 'Tên mới' : 'Ví dụ: tai-lieu'} /></label><footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Huỷ</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : rename ? 'Lưu tên mới' : 'Tạo thư mục'}</button></footer></form></section></div>;
}
