import { Download, Eye, Info, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import type { FileViewMode } from '../../files-model';
import { fileTypeLabel, formatBytes, formatDate, previewKind } from '../../files-model';
import { FileIcon } from '../../components/FileIcon';

interface Props {
  items: FileItem[];
  view: FileViewMode;
  loading: boolean;
  busy: boolean;
  onOpen: (item: FileItem) => void;
  onPreview: (item: FileItem) => void;
  onInfo: (item: FileItem) => void;
  onEdit: (item: FileItem) => void;
  onRename: (item: FileItem) => void;
  onDelete: (item: FileItem) => void;
  onDownload: (item: FileItem) => void;
}

export function ClientDriveBrowser(props: Props) {
  if (props.loading) return <div className="react-files-empty"><strong>{fileTx('files.readingClientDrive', 'Đang đọc Client Drive…', 'Reading Client Drive…')}</strong></div>;
  if (!props.items.length) return <div className="react-files-empty"><FileIcon item={{ name: '', path: '', directory: true, size: 0, modifiedAt: '' }} large /><strong>{fileTx('files.emptyFolder', 'Thư mục trống', 'Empty folder')}</strong><p>{fileTx('files.emptyClientFolderDetail', 'Tải tệp hoặc tạo thư mục để bắt đầu.', 'Upload a file or create a folder to get started.')}</p></div>;
  return props.view === 'grid' ? <ClientGrid {...props} /> : <ClientTable {...props} />;
}

function ClientTable(props: Props) {
  return <div className="file-list-view"><div className="panel table-panel storage-table-panel"><div className="table-wrap"><table className="files-table"><thead><tr><th>{fileTx('storage.name', 'Tên', 'Name')}</th><th>{fileTx('storage.type', 'Loại', 'Type')}</th><th>{fileTx('storage.size', 'Dung lượng', 'Size')}</th><th>{fileTx('storage.updated', 'Cập nhật', 'Updated')}</th><th /></tr></thead><tbody id="client-drive-table">{props.items.map((item) => <tr data-client-drive-item={item.path} key={item.path}><td><ItemButton item={item} props={props} /></td><td>{fileTypeLabel(item)}</td><td>{item.directory ? '–' : formatBytes(item.size)}</td><td>{formatDate(item.modifiedAt)}</td><td className="file-menu-cell"><ClientActions item={item} props={props} /></td></tr>)}</tbody></table></div></div></div>;
}

function ClientGrid(props: Props) {
  return <div className="file-grid-view"><div id="client-drive-grid" className="files-grid">{props.items.map((item) => <article className="file-grid-card" data-client-drive-item={item.path} key={item.path}><ItemButton item={item} props={props} grid /><ClientActions item={item} props={props} /></article>)}</div></div>;
}

function ItemButton({ item, props, grid = false }: { item: FileItem; props: Props; grid?: boolean }) {
  const action = () => item.directory ? props.onOpen(item) : previewKind(item) ? props.onPreview(item) : props.onInfo(item);
  return <button className={grid ? 'file-grid-main' : 'file-name file-name-button'} type="button" onClick={action}><FileIcon item={item} large={grid} /><span className={grid ? 'file-grid-copy' : undefined}><strong className={grid ? undefined : 'table-primary'}>{item.name}</strong><small className={grid ? undefined : 'table-secondary'}>{grid ? `${fileTypeLabel(item)}${item.directory ? '' : ` · ${formatBytes(item.size)}`}` : item.path}</small></span></button>;
}

function ClientActions({ item, props }: { item: FileItem; props: Props }) {
  const preview = previewKind(item);
  return <details className="react-file-actions"><summary aria-label={fileTx('files.optionsFor', 'Tuỳ chọn cho {{name}}', 'Options for {{name}}', { name: item.name })}><MoreHorizontal /></summary><div role="menu"><button type="button" role="menuitem" data-client-drive-info={item.path} onClick={() => props.onInfo(item)}><Info /> {fileTx('files.info', 'Thông tin', 'Information')}</button>{!item.directory && preview ? <button type="button" role="menuitem" data-client-drive-preview={item.path} onClick={() => props.onPreview(item)}><Eye /> {fileTx('files.preview', 'Xem trước', 'Preview')}</button> : null}{!item.directory && preview === 'text' ? <button type="button" role="menuitem" data-client-drive-edit={item.path} onClick={() => props.onEdit(item)}><Pencil /> {fileTx('files.edit', 'Chỉnh sửa', 'Edit')}</button> : null}{!item.directory ? <button type="button" role="menuitem" data-client-drive-download={item.path} onClick={() => props.onDownload(item)}><Download /> {fileTx('common.download', 'Tải xuống', 'Download')}</button> : null}<button type="button" role="menuitem" data-client-drive-rename={item.path} onClick={() => props.onRename(item)} disabled={props.busy}><Pencil /> {fileTx('files.rename', 'Đổi tên', 'Rename')}</button><button className="is-danger" type="button" role="menuitem" data-client-drive-delete={item.path} onClick={() => props.onDelete(item)} disabled={props.busy}><Trash2 /> {fileTx('common.delete', 'Xoá', 'Delete')}</button></div></details>;
}
