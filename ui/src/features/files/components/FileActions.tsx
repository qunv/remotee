import { Copy, Download, Eye, Hash, History, Info, MoreHorizontal, Move, Pencil, Scissors, Share2, Star, Tags, Trash2 } from 'lucide-react';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { fileTx } from '../files-i18n';
import { previewKind } from '../files-model';
import type { PrivateDriveFileActions } from '../private-drive/private-drive-types';

interface Props {
  item: FileItem;
  volume: string;
  canModify: boolean;
  canShare: boolean;
  privateDriveActions?: PrivateDriveFileActions;
  onInfo: (item: FileItem) => void;
  onPreview: (item: FileItem) => void;
  onEdit: (item: FileItem) => void;
  onArchive: (item: FileItem) => void;
  onShare: (item: FileItem) => void;
  onRename: (item: FileItem) => void;
  onCopy: (item: FileItem) => void;
  onCut: (item: FileItem) => void;
  onMove: (item: FileItem) => void;
  onDelete: (item: FileItem) => void;
}

export function FileActions({ item, volume, canModify, canShare, privateDriveActions, onInfo, onPreview, onEdit, onArchive, onShare, onRename, onCopy, onCut, onMove, onDelete }: Props) {
  const preview = previewKind(item);
  return <details className="react-file-actions"><summary aria-label={fileTx('files.optionsFor', 'Tuỳ chọn cho {{name}}', 'Options for {{name}}', { name: item.name })}><MoreHorizontal /></summary><div role="menu">
    <button type="button" role="menuitem" data-react-file-info={item.path} onClick={() => onInfo(item)}><Info /> {fileTx('files.info', 'Thông tin', 'Information')}</button>
    {!item.directory && preview ? <button type="button" role="menuitem" data-react-file-preview={item.path} onClick={() => onPreview(item)}><Eye /> {fileTx('files.preview', 'Xem trước', 'Preview')}</button> : null}
    {!item.directory && preview === 'text' && canModify ? <button type="button" role="menuitem" data-react-file-edit={item.path} onClick={() => onEdit(item)}><Pencil /> {fileTx('files.edit', 'Chỉnh sửa', 'Edit')}</button> : null}
    {!item.directory && privateDriveActions ? <button type="button" role="menuitem" data-react-private-drive-checksum={item.path} onClick={() => privateDriveActions.checksum(item)}><Hash /> {fileTx('files.checksumSha256', 'Checksum SHA-256', 'SHA-256 checksum')}</button> : null}
    {privateDriveActions ? <><button type="button" role="menuitem" data-react-private-drive-star={item.path} onClick={() => privateDriveActions.toggleStar(item)}><Star /> {fileTx('files.star', 'Đánh dấu sao', 'Star')}</button><button type="button" role="menuitem" data-react-private-drive-tags={item.path} onClick={() => privateDriveActions.editTags(item)}><Tags /> {fileTx('files.tags', 'Thẻ', 'Tags')}</button><button type="button" role="menuitem" data-react-private-drive-inspector={item.path} onClick={() => privateDriveActions.inspect(item)}><History /> {fileTx('files.activityVersions', 'Hoạt động và phiên bản', 'Activity & versions')}</button></> : null}
    {item.directory ? <button type="button" role="menuitem" data-react-file-archive={item.path} onClick={() => onArchive(item)}><Download /> {fileTx('files.downloadZip', 'Tải ZIP', 'Download ZIP')}</button> : <a role="menuitem" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download /> {fileTx('common.download', 'Tải xuống', 'Download')}</a>}
    {canShare ? <button type="button" role="menuitem" data-react-file-share={item.path} onClick={() => onShare(item)}><Share2 /> {fileTx('files.share', 'Chia sẻ', 'Share')}</button> : null}
    {canModify ? <><button type="button" role="menuitem" data-react-file-copy={item.path} onClick={() => onCopy(item)}><Copy /> {fileTx('files.copy', 'Sao chép', 'Copy')}</button><button type="button" role="menuitem" data-react-file-cut={item.path} onClick={() => onCut(item)}><Scissors /> {fileTx('files.cut', 'Cắt', 'Cut')}</button><button type="button" role="menuitem" data-react-file-move={item.path} onClick={() => onMove(item)}><Move /> {fileTx('files.move', 'Di chuyển…', 'Move…')}</button><button type="button" role="menuitem" data-react-file-rename={item.path} onClick={() => onRename(item)}><Pencil /> {fileTx('files.rename', 'Đổi tên', 'Rename')}</button><button className="is-danger" type="button" role="menuitem" data-react-file-delete={item.path} onClick={() => onDelete(item)}><Trash2 /> {fileTx('common.delete', 'Xoá', 'Delete')}</button></> : null}
  </div></details>;
}
