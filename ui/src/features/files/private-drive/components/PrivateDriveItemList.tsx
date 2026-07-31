import { Copy, Eye, FolderOpen, Hash, History, MoreHorizontal, Star, Tags } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { FileIcon } from '../../components/FileIcon';
import type { PrivateDriveItemMeta } from '../private-drive-types';

export function PrivateDriveItemList({ items, meta, onOpen, onPreview, onInspect, onStar, onTags, onChecksum }: {
  items: FileItem[];
  meta: Record<string, PrivateDriveItemMeta>;
  onOpen: (item: FileItem) => void;
  onPreview: (item: FileItem) => void;
  onInspect: (item: FileItem) => void;
  onStar: (item: FileItem) => void;
  onTags: (item: FileItem) => void;
  onChecksum: (item: FileItem) => void;
}) {
  if (!items.length) return <div className="private-drive-empty"><FolderOpen /><strong>{fileTx('files.noMatchingItems', 'Không có nội dung phù hợp', 'No matching items')}</strong><p>{fileTx('files.tryAnotherFilter', 'Thử bộ lọc khác hoặc tải tệp mới lên Private Drive.', 'Try another filter or upload new files to Private Drive.')}</p></div>;
  return <div className="private-drive-item-list" data-react-private-drive-items>{items.map((item) => { const itemMeta = meta[item.path]; return <article className="private-drive-item" data-private-drive-path={item.path} key={item.path}>
    <button className="private-drive-item-main" type="button" onDoubleClick={() => item.directory ? onOpen(item) : onPreview(item)} onClick={() => onInspect(item)}><FileIcon item={item} large /><span><strong>{item.name}</strong><small>{item.directory ? fileTx('files.typeFolder', 'Thư mục', 'Folder') : itemMeta?.mimeType || item.type || fileTx('files.typeFile', 'Tệp', 'File')}</small></span></button>
    <div className="private-drive-item-tags">{itemMeta?.starred ? <Star className="is-starred" aria-label={fileTx('files.starred', 'Đã đánh dấu sao', 'Starred')} /> : null}{itemMeta?.duplicateCount ? <span><Copy /> {fileTx('files.duplicateCount', '{{count}} bản trùng', '{{count}} duplicates', { count: itemMeta.duplicateCount })}</span> : null}{(itemMeta?.tags ?? []).slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}</div>
    <details className="react-file-actions"><summary aria-label={fileTx('files.optionsFor', 'Tuỳ chọn cho {{name}}', 'Options for {{name}}', { name: item.name })}><MoreHorizontal /></summary><div role="menu">{item.directory ? <button type="button" role="menuitem" onClick={() => onOpen(item)}><FolderOpen /> {fileTx('common.open', 'Mở', 'Open')}</button> : <button type="button" role="menuitem" onClick={() => onPreview(item)}><Eye /> {fileTx('files.preview', 'Xem trước', 'Preview')}</button>}<button type="button" role="menuitem" onClick={() => onInspect(item)}><History /> {fileTx('files.activityVersions', 'Hoạt động và phiên bản', 'Activity & versions')}</button><button type="button" role="menuitem" onClick={() => onStar(item)}><Star /> {itemMeta?.starred ? fileTx('files.unstar', 'Bỏ đánh dấu sao', 'Unstar') : fileTx('files.star', 'Đánh dấu sao', 'Star')}</button><button type="button" role="menuitem" onClick={() => onTags(item)}><Tags /> {fileTx('files.editTags', 'Chỉnh sửa thẻ', 'Edit tags')}</button>{!item.directory ? <button type="button" role="menuitem" onClick={() => onChecksum(item)}><Hash /> {fileTx('files.checksumSha256', 'Checksum SHA-256', 'SHA-256 checksum')}</button> : null}</div></details>
  </article>; })}</div>;
}
