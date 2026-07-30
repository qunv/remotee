import { FolderSearch, Star } from 'lucide-react';
import { FileIcon } from '../../components/FileIcon';
import { formatBytes, formatDate } from '../../files-model';
import { privateDriveActionLabel } from '../private-drive-model';
import type { PrivateDriveItem } from '../private-drive-types';

export function PrivateDriveItemList({ items, onOpen, emptyTitle = 'Không có nội dung', emptyMessage = 'Chưa có dữ liệu phù hợp.' }: {
  items: PrivateDriveItem[];
  onOpen: (item: PrivateDriveItem) => void;
  emptyTitle?: string;
  emptyMessage?: string;
}) {
  if (!items.length) return <div className="private-drive-empty"><FolderSearch /><strong>{emptyTitle}</strong><p>{emptyMessage}</p></div>;
  return <div className="private-drive-result-list">{items.map((item) => {
    const exists = item.exists !== false;
    return <article className={`private-drive-item-card ${exists ? '' : 'is-missing'}`} key={`${item.identity ?? item.path}-${item.at ?? item.modifiedAt ?? ''}`}>
      <button className="private-drive-item-main" type="button" disabled={!exists} onClick={() => onOpen(item)}>
        <FileIcon item={item} />
        <span><strong>{item.name || item.path || 'Không tên'}</strong><small title={item.path}>{item.path || '/'}</small></span>
      </button>
      <div className="private-drive-item-meta">
        {item.starred ? <span className="private-drive-pill"><Star /> Đã sao</span> : null}
        {(item.tags ?? []).map((tag) => <span className="private-drive-pill" key={tag}>{tag}</span>)}
        {item.action ? <span>{privateDriveActionLabel(item.action)}</span> : null}
        {item.at ? <span>{formatDate(item.at)}</span> : item.modifiedAt ? <span>{formatDate(item.modifiedAt)}</span> : null}
        {item.size ? <span>{formatBytes(item.size)}</span> : null}
      </div>
    </article>;
  })}</div>;
}
