import { useEffect, useRef } from 'react';
import { ClipboardPaste, FolderPlus, Grid2X2, List, MoreHorizontal, RefreshCw, Upload, UploadCloud, X } from 'lucide-react';
import { SearchField, SegmentedTabs, WorkspaceHeader } from '../../../components/ui';
import type { StorageVolume } from '../files-api';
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
      eyebrow="STORAGE"
      title="File workspace"
      description="Duyệt, xem trước, tải xuống và vận hành dữ liệu với volume và quyền truy cập luôn hiển thị rõ."
      meta={<div id="file-mode" className="mode-label">{props.mode}</div>}
    />
    <div className="file-toolbar storage-toolbar react-files-toolbar">
      <div className="storage-toolbar-primary">
        <div className="file-location"><span className="workspace-icon file-icon" aria-hidden="true"><FolderPlus /></span><div><strong id="file-count">{props.count}{props.hasMore ? '+' : ''} mục</strong><small id="file-root">{props.root}</small></div></div>
        <label className="file-volume-select-label" htmlFor="file-volume-select"><span>Volume</span><select id="file-volume-select" value={props.volume} onChange={(event) => { event.stopPropagation(); props.onVolume(event.target.value); }}>{props.volumes.map((volume) => <option value={volume.id} key={volume.id}>{volume.kind === 'server-usb' ? 'USB server · ' : ''}{volume.label}{volume.totalBytes ? ` · trống ${formatBytes(volume.availableBytes)}` : ''}</option>)}</select></label>
        <SegmentedTabs<FileViewMode> className="file-view-switch" value={props.view} onChange={props.onView} ariaLabel="Kiểu hiển thị tệp" dataAttribute="data-react-file-view" items={[{ value: 'list', label: 'Danh sách', icon: <List /> }, { value: 'grid', label: 'Lưới', icon: <Grid2X2 /> }]} />
      </div>
      <div className="storage-toolbar-actions">
        <SearchField id="file-search" value={props.search} onChange={props.onSearch} placeholder="Tìm toàn bộ File Workspace…" label="Tìm tệp" />
        {props.clipboardLabel ? <div className="react-file-clipboard"><span>{props.clipboardLabel}</span><button id="file-paste-button" className="button button-primary button-small" type="button" onClick={(event) => { event.stopPropagation(); props.onPaste(); }} disabled={!props.pasteAllowed}><ClipboardPaste /> Dán</button><button id="file-clear-clipboard-button" className="icon-button" type="button" onClick={(event) => { event.stopPropagation(); props.onClearClipboard(); }} aria-label="Huỷ clipboard"><X /></button></div> : null}
        {props.canModify ? <><button id="file-new-folder-button" className="button button-secondary" type="button" onClick={(event) => { event.stopPropagation(); props.onCreate(); }}><FolderPlus /> Thư mục</button><button id="file-upload-button" className="button button-primary" type="button" onClick={(event) => { event.stopPropagation(); uploadInput.current?.click(); }}><Upload /> Tải tệp</button></> : null}
        <details className="storage-more-actions"><summary aria-label="Thao tác Storage khác"><MoreHorizontal /></summary><div><button id="file-up-button" type="button" disabled={!props.path} onClick={(event) => { event.stopPropagation(); props.onUp(); }}>↑ Lên thư mục</button>{props.canModify ? <button id="folder-upload-button" type="button" onClick={(event) => { event.stopPropagation(); folderInput.current?.click(); }}><UploadCloud /> Tải thư mục</button> : null}{props.canShare ? <button id="react-file-share-history-button" type="button" data-react-share-history onClick={(event) => { event.stopPropagation(); props.onShareHistory(); }}>⌁ Lịch sử chia sẻ</button> : null}<button id="refresh-file-volumes" type="button" onClick={(event) => { event.stopPropagation(); props.onRefresh(); }}><RefreshCw className={props.fetching ? 'is-spinning' : ''} /> Quét lại volumes</button><button id="connect-client-drive" type="button" onClick={(event) => { event.stopPropagation(); props.onConnectClientDrive?.(); }} disabled={props.clientDriveSupported === false}>{props.clientDriveConnected ? '↻ Đổi thư mục máy này' : '＋ Kết nối ổ máy này'}</button></div></details>
        <input ref={uploadInput} id="react-file-upload-input" className="hidden" type="file" multiple onChange={(event) => { if (event.target.files?.length) props.onUpload(event.target.files); event.target.value = ''; }} />
        <input ref={folderInput} id="react-folder-upload-input" className="hidden" type="file" multiple onChange={(event) => { if (event.target.files?.length) props.onFolderUpload(event.target.files); event.target.value = ''; }} />
      </div>
    </div>
  </>;
}
