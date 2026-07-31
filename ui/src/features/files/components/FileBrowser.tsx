import type { DragEvent, HTMLAttributes } from 'react';
import { FolderOpen, LoaderCircle } from 'lucide-react';
import type { FileItem } from '../files-api';
import { fileTx } from '../files-i18n';
import { filesApi } from '../files-api';
import type { FileViewMode } from '../files-model';
import type { PrivateDriveFileActions } from '../private-drive/private-drive-types';
import { fileTypeLabel, formatBytes, formatDate, previewKind } from '../files-model';
import { FileActions } from './FileActions';
import { FileIcon } from './FileIcon';

const remoteeDragType = 'application/x-remotee-file';

interface Props {
  items: FileItem[];
  volume: string;
  view: FileViewMode;
  canModify: boolean;
  canShare: boolean;
  privateDriveActions?: PrivateDriveFileActions;
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onOpen: (path: string) => void;
  onPreview: (item: FileItem) => void;
  onInfo: (item: FileItem) => void;
  onEdit: (item: FileItem) => void;
  onArchive: (item: FileItem) => void;
  onShare: (item: FileItem) => void;
  onRename: (item: FileItem) => void;
  onCopy: (item: FileItem) => void;
  onCut: (item: FileItem) => void;
  onMove: (item: FileItem) => void;
  onDelete: (item: FileItem) => void;
  onMoveDrop: (source: FileItem, destination: FileItem) => void;
  onMore: () => void;
}

export function FileBrowser(props: Props) {
  if (props.loading) return <div className="react-files-empty"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.loadingFolder', 'Đang tải thư mục…', 'Loading folder…')}</strong></div>;
  if (!props.items.length) return <div className="react-files-empty"><FolderOpen /><strong>{fileTx('files.emptyFolder', 'Thư mục trống', 'Empty folder')}</strong><p>{fileTx('files.emptyFolderDetail', 'Tải tệp lên hoặc tạo thư mục mới để bắt đầu.', 'Upload files or create a new folder to get started.')}</p></div>;
  return props.view === 'grid' ? <FileGrid {...props} /> : <FileTable {...props} />;
}

function dragAttributes(item: FileItem, props: Props): HTMLAttributes<HTMLElement> {
  return {
    draggable: true,
    onDragStart: (event) => {
      const transfer = (event as unknown as DragEvent<HTMLElement>).dataTransfer;
      transfer.effectAllowed = props.canModify ? 'copyMove' : 'copy';
      transfer.setData(remoteeDragType, JSON.stringify({ item, volume: props.volume }));
      if (!item.directory) {
        const url = new URL(filesApi.downloadUrl(props.volume, item.path), window.location.origin).toString();
        transfer.setData('DownloadURL', `application/octet-stream:${item.name}:${url}`);
        transfer.setData('text/uri-list', url);
      }
    },
    onDragOver: item.directory && props.canModify ? (event) => {
      const transfer = (event as unknown as DragEvent<HTMLElement>).dataTransfer;
      if (!transfer.types.includes(remoteeDragType)) return;
      event.preventDefault();
      event.stopPropagation();
      transfer.dropEffect = 'move';
    } : undefined,
    onDrop: item.directory && props.canModify ? (event) => {
      const transfer = (event as unknown as DragEvent<HTMLElement>).dataTransfer;
      const raw = transfer.getData(remoteeDragType);
      if (!raw) return;
      event.preventDefault();
      event.stopPropagation();
      try {
        const data = JSON.parse(raw) as { item?: FileItem; volume?: string };
        if (data.item && data.volume === props.volume && data.item.path !== item.path) props.onMoveDrop(data.item, item);
      } catch { /* Ignore unrelated drag payloads. */ }
    } : undefined,
  };
}

function actions(item: FileItem, props: Props) {
  return <FileActions item={item} volume={props.volume} canModify={props.canModify} canShare={props.canShare} privateDriveActions={props.privateDriveActions} onInfo={props.onInfo} onPreview={props.onPreview} onEdit={props.onEdit} onArchive={props.onArchive} onShare={props.onShare} onRename={props.onRename} onCopy={props.onCopy} onCut={props.onCut} onMove={props.onMove} onDelete={props.onDelete} />;
}

function FileTable(props: Props) {
  return <div id="files-list-view" className="file-list-view"><div className="panel table-panel storage-table-panel"><div className="table-wrap"><table className="files-table"><thead><tr><th>{fileTx('storage.name', 'Tên', 'Name')}</th><th>{fileTx('storage.type', 'Loại', 'Type')}</th><th>{fileTx('storage.size', 'Dung lượng', 'Size')}</th><th>{fileTx('storage.updated', 'Cập nhật', 'Updated')}</th><th className="file-menu-column"><span className="visually-hidden">{fileTx('storage.options', 'Tuỳ chọn', 'Options')}</span></th></tr></thead><tbody id="files-table">{props.items.map((item) => <tr data-file-item-path={item.path} data-react-file-directory={item.directory ? item.path : undefined} key={item.path} {...dragAttributes(item, props)}><td><button className="file-name file-name-button" type="button" onClick={() => item.directory ? props.onOpen(item.path) : previewKind(item) ? props.onPreview(item) : props.onInfo(item)}><FileIcon item={item} /><span><span className="table-primary">{item.name}</span><span className="table-secondary">{item.path}</span></span></button></td><td>{fileTypeLabel(item)}</td><td>{item.directory ? '–' : formatBytes(item.size)}</td><td>{formatDate(item.modifiedAt)}</td><td className="file-menu-cell">{actions(item, props)}</td></tr>)}</tbody></table></div></div><LoadMore {...props} /></div>;
}

function FileGrid(props: Props) {
  return <div id="files-grid-view" className="file-grid-view"><div id="files-grid" className="files-grid">{props.items.map((item) => <article className="file-grid-card" data-file-item-path={item.path} data-react-file-directory={item.directory ? item.path : undefined} key={item.path} {...dragAttributes(item, props)}><button className="file-grid-main" type="button" onClick={() => item.directory ? props.onOpen(item.path) : previewKind(item) ? props.onPreview(item) : props.onInfo(item)}><FileIcon item={item} large /><span className="file-grid-copy"><strong>{item.name}</strong><small>{fileTypeLabel(item)}{item.directory ? '' : ` · ${formatBytes(item.size)}`} · {formatDate(item.modifiedAt)}</small></span></button>{actions(item, props)}</article>)}</div><LoadMore {...props} /></div>;
}

function LoadMore(props: Props) {
  return props.hasMore ? <button className="button button-secondary react-files-load-more" type="button" onClick={props.onMore} disabled={props.loadingMore}>{props.loadingMore ? <><LoaderCircle className="is-spinning" /> {fileTx('common.loading', 'Đang tải…', 'Loading…')}</> : fileTx('files.loadMore', 'Tải thêm mục', 'Load more items')}</button> : null;
}
