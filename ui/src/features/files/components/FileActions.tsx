import { Download, Eye, Info, MoreHorizontal, Pencil, Share2, Trash2 } from 'lucide-react';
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
}

export function FileActions({ item, volume, canModify, canShare, onInfo, onPreview }: Props) {
  const preview = previewKind(item);
  return <details className="react-file-actions"><summary aria-label={`Tuỳ chọn cho ${item.name}`}><MoreHorizontal /></summary><div role="menu"><button type="button" role="menuitem" data-react-file-info={item.path} onClick={() => onInfo(item)}><Info /> Thông tin</button>{item.directory ? null : preview ? <button type="button" role="menuitem" data-react-file-preview={item.path} onClick={() => onPreview(item)}><Eye /> Xem trước</button> : null}{item.directory ? <button type="button" role="menuitem" data-file-archive={item.path}><Download /> Tải ZIP</button> : <a role="menuitem" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download /> Tải xuống</a>}{canShare ? <button type="button" role="menuitem" data-file-share={item.path}><Share2 /> Chia sẻ</button> : null}{canModify ? <><button type="button" role="menuitem" data-file-rename={item.path}><Pencil /> Đổi tên</button><button className="is-danger" type="button" role="menuitem" data-file-delete={item.path}><Trash2 /> Xoá</button></> : null}</div></details>;
}
