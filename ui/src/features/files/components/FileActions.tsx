import { Copy, Download, Eye, Info, MoreHorizontal, Move, Pencil, Scissors, Share2, Trash2 } from 'lucide-react';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { previewKind } from '../files-model';

interface Props {
  item: FileItem;
  volume: string;
  canModify: boolean;
  canShare: boolean;
  onInfo: (item: FileItem) => void;
  onPreview: (item: FileItem) => void;
  onEdit: (item: FileItem) => void;
  onArchive: (item: FileItem) => void;
  onRename: (item: FileItem) => void;
  onCopy: (item: FileItem) => void;
  onCut: (item: FileItem) => void;
  onMove: (item: FileItem) => void;
  onDelete: (item: FileItem) => void;
}

export function FileActions({ item, volume, canModify, canShare, onInfo, onPreview, onEdit, onArchive, onRename, onCopy, onCut, onMove, onDelete }: Props) {
  const preview = previewKind(item);
  return <details className="react-file-actions"><summary aria-label={`Tuỳ chọn cho ${item.name}`}><MoreHorizontal /></summary><div role="menu"><button type="button" role="menuitem" data-react-file-info={item.path} onClick={() => onInfo(item)}><Info /> Thông tin</button>{item.directory ? null : preview ? <button type="button" role="menuitem" data-react-file-preview={item.path} onClick={() => onPreview(item)}><Eye /> Xem trước</button> : null}{!item.directory && preview === 'text' && canModify ? <button type="button" role="menuitem" data-react-file-edit={item.path} onClick={() => onEdit(item)}><Pencil /> Chỉnh sửa</button> : null}{item.directory ? <button type="button" role="menuitem" data-react-file-archive={item.path} onClick={() => onArchive(item)}><Download /> Tải ZIP</button> : <a role="menuitem" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download /> Tải xuống</a>}{canShare ? <button type="button" role="menuitem" data-file-share={item.path}><Share2 /> Chia sẻ</button> : null}{canModify ? <><button type="button" role="menuitem" data-react-file-copy={item.path} onClick={() => onCopy(item)}><Copy /> Sao chép</button><button type="button" role="menuitem" data-react-file-cut={item.path} onClick={() => onCut(item)}><Scissors /> Cắt</button><button type="button" role="menuitem" data-react-file-move={item.path} onClick={() => onMove(item)}><Move /> Di chuyển…</button><button type="button" role="menuitem" data-react-file-rename={item.path} onClick={() => onRename(item)}><Pencil /> Đổi tên</button><button className="is-danger" type="button" role="menuitem" data-react-file-delete={item.path} onClick={() => onDelete(item)}><Trash2 /> Xoá</button></> : null}</div></details>;
}
