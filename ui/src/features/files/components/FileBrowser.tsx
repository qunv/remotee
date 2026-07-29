import { FolderOpen, LoaderCircle } from 'lucide-react';
import type { FileItem } from '../files-api';
import type { FileViewMode } from '../files-model';
import { fileTypeLabel, formatBytes, formatDate, previewKind } from '../files-model';
import { FileActions } from './FileActions';
import { FileIcon } from './FileIcon';

interface Props {
  items: FileItem[];
  volume: string;
  view: FileViewMode;
  canModify: boolean;
  canShare: boolean;
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onOpen: (path: string) => void;
  onPreview: (item: FileItem) => void;
  onInfo: (item: FileItem) => void;
  onMore: () => void;
}

export function FileBrowser(props: Props) {
  if (props.loading) return <div className="react-files-empty"><LoaderCircle className="is-spinning" /><strong>Đang tải thư mục…</strong></div>;
  if (!props.items.length) return <div className="react-files-empty"><FolderOpen /><strong>Thư mục trống</strong><p>Tải tệp lên hoặc tạo thư mục mới để bắt đầu.</p></div>;
  return props.view === 'grid' ? <FileGrid {...props} /> : <FileTable {...props} />;
}

function FileTable(props: Props) {
  return <div id="files-list-view" className="file-list-view"><div className="panel table-panel storage-table-panel"><div className="table-wrap"><table className="files-table"><thead><tr><th>Tên</th><th>Loại</th><th>Dung lượng</th><th>Cập nhật</th><th className="file-menu-column"><span className="visually-hidden">Tuỳ chọn</span></th></tr></thead><tbody id="files-table">{props.items.map((item) => <tr data-file-item-path={item.path} key={item.path}><td><button className="file-name file-name-button" type="button" onClick={() => item.directory ? props.onOpen(item.path) : previewKind(item) ? props.onPreview(item) : props.onInfo(item)}><FileIcon item={item} /><span><span className="table-primary">{item.name}</span><span className="table-secondary">{item.path}</span></span></button></td><td>{fileTypeLabel(item)}</td><td>{item.directory ? '–' : formatBytes(item.size)}</td><td>{formatDate(item.modifiedAt)}</td><td className="file-menu-cell"><FileActions item={item} volume={props.volume} canModify={props.canModify} canShare={props.canShare} onInfo={props.onInfo} onPreview={props.onPreview} /></td></tr>)}</tbody></table></div></div><LoadMore {...props} /></div>;
}

function FileGrid(props: Props) {
  return <div id="files-grid-view" className="file-grid-view"><div id="files-grid" className="files-grid">{props.items.map((item) => <article className="file-grid-card" data-file-item-path={item.path} key={item.path}><button className="file-grid-main" type="button" onClick={() => item.directory ? props.onOpen(item.path) : previewKind(item) ? props.onPreview(item) : props.onInfo(item)}><FileIcon item={item} large /><span className="file-grid-copy"><strong>{item.name}</strong><small>{fileTypeLabel(item)}{item.directory ? '' : ` · ${formatBytes(item.size)}`} · {formatDate(item.modifiedAt)}</small></span></button><FileActions item={item} volume={props.volume} canModify={props.canModify} canShare={props.canShare} onInfo={props.onInfo} onPreview={props.onPreview} /></article>)}</div><LoadMore {...props} /></div>;
}

function LoadMore(props: Props) {
  return props.hasMore ? <button className="button button-secondary react-files-load-more" type="button" onClick={props.onMore} disabled={props.loadingMore}>{props.loadingMore ? <><LoaderCircle className="is-spinning" /> Đang tải…</> : 'Tải thêm mục'}</button> : null;
}
