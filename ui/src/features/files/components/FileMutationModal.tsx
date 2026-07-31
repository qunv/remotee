import { useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, Pencil, X } from 'lucide-react';
import type { FileItem } from '../files-api';
import { fileTx } from '../files-i18n';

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
  return <div className="react-file-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section id="react-file-mutation-modal" className="react-file-form-modal" role="dialog" aria-modal="true" aria-labelledby="react-file-mutation-title"><form onSubmit={submit}><header><div className="react-file-form-title"><span>{rename ? <Pencil /> : <FolderPlus />}</span><div><p className="eyebrow">{fileTx('storage.kicker', 'LƯU TRỮ', 'FILE WORKSPACE')}</p><h3 id="react-file-mutation-title">{rename ? fileTx('files.renameTitle', 'Đổi tên {{name}}', 'Rename {{name}}', { name: state.item.name }) : fileTx('storage.newFolder', 'Tạo thư mục', 'Create folder')}</h3></div></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header><label>{rename ? fileTx('files.newName', 'Tên mới', 'New name') : fileTx('files.folderName', 'Tên thư mục', 'Folder name')}<input id="react-file-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={255} autoFocus placeholder={rename ? fileTx('files.newName', 'Tên mới', 'New name') : fileTx('files.folderNameExample', 'Ví dụ: tai-lieu', 'Example: documents')} /></label><footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : rename ? fileTx('files.saveNewName', 'Lưu tên mới', 'Save new name') : fileTx('storage.newFolder', 'Tạo thư mục', 'Create folder')}</button></footer></form></section></div>;
}
