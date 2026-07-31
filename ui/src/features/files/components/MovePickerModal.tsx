import { useEffect, useState } from 'react';
import { ChevronRight, Folder, FolderInput, Home, LoaderCircle, MoveUp, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { normalizeFilePath, parentDirectory } from '../files-model';
import { fileTx } from '../files-i18n';

export function MovePickerModal({ item, volume, busy, onClose, onMove }: {
  item: FileItem | null;
  volume: string;
  busy: boolean;
  onClose: () => void;
  onMove: (item: FileItem, destinationPath: string) => void;
}) {
  const [path, setPath] = useState('');
  useEffect(() => setPath(''), [item]);
  const query = useQuery({ queryKey: ['files', 'move-picker', volume, path], queryFn: () => filesApi.list(volume, path, 0, 500), enabled: Boolean(item) });
  if (!item) return null;
  const directories = (query.data?.items ?? []).filter((entry) => entry.directory && entry.path !== item.path && !normalizeFilePath(entry.path).startsWith(`${normalizeFilePath(item.path)}/`));
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  return <div className="react-file-modal-backdrop" role="presentation"><section id="react-file-move-modal" className="react-file-form-modal react-file-move-modal" role="dialog" aria-modal="true" aria-labelledby="react-file-move-title"><header><div className="react-file-form-title"><span><FolderInput /></span><div><p className="eyebrow">{fileTx('files.moveContentKicker', 'DI CHUYỂN NỘI DUNG', 'MOVE CONTENT')}</p><h3 id="react-file-move-title">{fileTx('files.moveTitle', 'Di chuyển “{{name}}”', 'Move “{{name}}”', { name: item.name })}</h3></div></div><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header><nav className="react-move-breadcrumb"><button type="button" onClick={() => setPath('')}><Home />{fileTx('files.root', 'Gốc', 'Root')}</button>{parts.map((part, index) => { const target = parts.slice(0, index + 1).join('/'); return <span key={target}><ChevronRight /><button type="button" onClick={() => setPath(target)}>{part}</button></span>; })}</nav><div className="react-move-toolbar"><button className="button button-secondary button-small" type="button" onClick={() => setPath(parentDirectory(path))} disabled={!path}><MoveUp /> {fileTx('files.upOneLevel', 'Lên một cấp', 'Up one level')}</button><span className="muted">{fileTx('files.destination', 'Đích:', 'Destination:')} {path || fileTx('files.rootFolder', 'Thư mục gốc', 'Root folder')}</span></div><div className="react-move-list">{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" />{fileTx('files.loadingFolder', 'Đang tải thư mục…', 'Loading folder…')}</div> : null}{directories.map((directory) => <button type="button" onDoubleClick={() => setPath(directory.path)} onClick={() => setPath(directory.path)} key={directory.path}><Folder /><span><strong>{directory.name}</strong><small>{directory.path}</small></span></button>)}{!query.isPending && !directories.length ? <div className="react-files-empty is-compact"><Folder /><strong>{fileTx('files.noSubfolders', 'Không có thư mục con', 'No subfolders')}</strong></div> : null}</div><footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button><button className="button button-primary" type="button" onClick={() => onMove(item, path)} disabled={busy}>{busy ? fileTx('files.moving', 'Đang di chuyển…', 'Moving…') : fileTx('files.moveHere', 'Di chuyển vào đây', 'Move here')}</button></footer></section></div>;
}
