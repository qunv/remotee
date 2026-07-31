import { useEffect, useRef } from 'react';
import { ClipboardPaste, FolderPlus, Grid2X2, List, MoreHorizontal, RefreshCw, Upload, UploadCloud, X } from 'lucide-react';
import { SearchField, SegmentedTabs, WorkspaceHeader } from '../../../components/ui';
import type { StorageVolume } from '../files-api';
import { fileTx } from '../files-i18n';
import type { FileViewMode } from '../files-model';
import { formatBytes } from '../files-model';

interface Props {
  root: string;
  count: number;
  hasMore: boolean;
  mode: string;
  volume: string;
  volumes: StorageVolume[];
  view: FileViewMode;
  search: string;
  canModify: boolean;
  canShare: boolean;
  path: string;
  fetching: boolean;
  clipboardLabel?: string;
  pasteAllowed: boolean;
  onVolume: (volume: string) => void;
  onView: (view: FileViewMode) => void;
  onSearch: (value: string) => void;
  onUp: () => void;
  onRefresh: () => void;
  onCreate: () => void;
  onUpload: (files: FileList) => void;
  onFolderUpload: (files: FileList) => void;
  onPaste: () => void;
  onClearClipboard: () => void;
  onShareHistory: () => void;
  clientDriveSupported?: boolean;
  clientDriveConnected?: boolean;
  onConnectClientDrive?: () => void;
}

export function FilesToolbar(props: Props) {
  const uploadInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  useEffect(() => folderInput.current?.setAttribute('webkitdirectory', ''), []);
  return <>
    <WorkspaceHeader
      className="storage-header"
      eyebrow={fileTx('storage.kicker', 'LƯU TRỮ', 'STORAGE')}
      title={fileTx('storage.header', 'Không gian tệp', 'File workspace')}
      description={fileTx('storage.headerDetail', 'Duyệt, xem trước, tải xuống và vận hành dữ liệu với volume và quyền truy cập luôn hiển thị rõ.', 'Browse, preview, download, and manage data with storage volumes and access permissions always visible.')}
      meta={<div id="file-mode" className="mode-label">{props.mode}</div>}
    />
    <div className="file-toolbar storage-toolbar react-files-toolbar">
      <div className="storage-toolbar-primary">
        <div className="file-location"><span className="workspace-icon file-icon" aria-hidden="true"><FolderPlus /></span><div><strong id="file-count">{fileTx('files.itemCount', '{{count}}{{suffix}} mục', '{{count}}{{suffix}} items', { count: props.count, suffix: props.hasMore ? '+' : '' })}</strong><small id="file-root">{props.root}</small></div></div>
        <label className="file-volume-select-label" htmlFor="file-volume-select"><span>{fileTx('storage.volume', 'Ổ lưu trữ', 'Volume')}</span><select id="file-volume-select" value={props.volume} onChange={(event) => { event.stopPropagation(); props.onVolume(event.target.value); }}>{props.volumes.map((volume) => <option value={volume.id} key={volume.id}>{volume.kind === 'server-usb' ? `${fileTx('files.serverUsb', 'USB máy chủ', 'Server USB')} · ` : ''}{volume.label}{volume.totalBytes ? ` · ${fileTx('files.freeSpace', 'trống {{size}}', '{{size}} free', { size: formatBytes(volume.availableBytes) })}` : ''}</option>)}</select></label>
        <SegmentedTabs<FileViewMode> className="file-view-switch" value={props.view} onChange={props.onView} ariaLabel={fileTx('storage.viewMode', 'Kiểu hiển thị tệp', 'File view mode')} dataAttribute="data-react-file-view" items={[{ value: 'list', label: fileTx('storage.list', 'Danh sách', 'List'), icon: <List /> }, { value: 'grid', label: fileTx('storage.grid', 'Lưới', 'Grid'), icon: <Grid2X2 /> }]} />
      </div>
      <div className="storage-toolbar-actions">
        <SearchField id="file-search" value={props.search} onChange={props.onSearch} placeholder={fileTx('files.searchWorkspace', 'Tìm toàn bộ File Workspace…', 'Search all of File Workspace…')} label={fileTx('files.searchFiles', 'Tìm tệp', 'Search files')} />
        {props.clipboardLabel ? <div className="react-file-clipboard"><span>{props.clipboardLabel}</span><button id="file-paste-button" className="button button-primary button-small" type="button" onClick={(event) => { event.stopPropagation(); props.onPaste(); }} disabled={!props.pasteAllowed}><ClipboardPaste /> {fileTx('storage.paste', 'Dán', 'Paste')}</button><button id="file-clear-clipboard-button" className="icon-button" type="button" onClick={(event) => { event.stopPropagation(); props.onClearClipboard(); }} aria-label={fileTx('storage.cancelClipboard', 'Huỷ thao tác clipboard', 'Cancel clipboard action')}><X /></button></div> : null}
        {props.canModify ? <><button id="file-new-folder-button" className="button button-secondary" type="button" onClick={(event) => { event.stopPropagation(); props.onCreate(); }}><FolderPlus /> {fileTx('storage.newFolder', 'Thư mục mới', 'New folder')}</button><button id="file-upload-button" className="button button-primary" type="button" onClick={(event) => { event.stopPropagation(); uploadInput.current?.click(); }}><Upload /> {fileTx('storage.uploadFiles', 'Tải tệp lên', 'Upload files')}</button></> : null}
        <details className="storage-more-actions"><summary aria-label={fileTx('storage.moreActions', 'Thao tác lưu trữ khác', 'More storage actions')}><MoreHorizontal /></summary><div><button id="file-up-button" type="button" disabled={!props.path} onClick={(event) => { event.stopPropagation(); props.onUp(); }}>↑ {fileTx('storage.up', 'Lên thư mục', 'Up one folder')}</button>{props.canModify ? <button id="folder-upload-button" type="button" onClick={(event) => { event.stopPropagation(); folderInput.current?.click(); }}><UploadCloud /> {fileTx('storage.uploadFolder', 'Tải thư mục lên', 'Upload folder')}</button> : null}{props.canShare ? <button id="react-file-share-history-button" type="button" data-react-share-history onClick={(event) => { event.stopPropagation(); props.onShareHistory(); }}>⌁ {fileTx('storage.shareHistory', 'Lịch sử chia sẻ', 'Share history')}</button> : null}<button id="refresh-file-volumes" type="button" onClick={(event) => { event.stopPropagation(); props.onRefresh(); }}><RefreshCw className={props.fetching ? 'is-spinning' : ''} /> {fileTx('storage.rescanVolumes', 'Quét lại ổ lưu trữ', 'Rescan volumes')}</button><button id="connect-client-drive" type="button" onClick={(event) => { event.stopPropagation(); props.onConnectClientDrive?.(); }} disabled={props.clientDriveSupported === false}>{props.clientDriveConnected ? fileTx('files.changeClientFolder', '↻ Đổi thư mục máy này', '↻ Change local folder') : fileTx('storage.connectDrive', '＋ Kết nối ổ máy này', '＋ Connect this computer')}</button></div></details>
        <input ref={uploadInput} id="react-file-upload-input" className="hidden" type="file" multiple onChange={(event) => { if (event.target.files?.length) props.onUpload(event.target.files); event.target.value = ''; }} />
        <input ref={folderInput} id="react-folder-upload-input" className="hidden" type="file" multiple onChange={(event) => { if (event.target.files?.length) props.onFolderUpload(event.target.files); event.target.value = ''; }} />
      </div>
    </div>
  </>;
}
