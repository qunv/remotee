import { HardDrive, RefreshCw, Unplug } from 'lucide-react';
import type { StorageVolume } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { filterClientItems } from '../client-drive-model';
import { downloadClientItem } from '../client-drive-api';
import type { useClientDrive } from '../hooks/useClientDrive';
import type { useClientDriveOperations } from '../hooks/useClientDriveOperations';
import type { useFileNavigation } from '../../hooks/useFileNavigation';
import type { useFilesWorkspaceData } from '../../hooks/useFilesWorkspaceData';
import { FileBreadcrumbs } from '../../components/FileBreadcrumbs';
import { FilesToolbar } from '../../components/FilesToolbar';
import { ClientDriveBrowser } from './ClientDriveBrowser';
import { ClientDriveConnection } from './ClientDriveConnection';
import { ClientDriveOverlays } from './ClientDriveOverlays';
import '../client-drive.css';

type Navigation = ReturnType<typeof useFileNavigation>;
type WorkspaceData = ReturnType<typeof useFilesWorkspaceData>;
type Drive = ReturnType<typeof useClientDrive>;
type Operations = ReturnType<typeof useClientDriveOperations>;

export function ClientDriveWorkspace({ navigation, data, drive, operations, onConnect, onChoose, onForget }: {
  navigation: Navigation;
  data: WorkspaceData;
  drive: Drive;
  operations: Operations;
  onConnect: () => void;
  onChoose: () => void;
  onForget: () => void;
}) {
  const fallbackVolume: StorageVolume = { id: 'client', label: fileTx('files.clientDriveVolumeLabel', 'Máy này · {{label}}', 'This computer · {{label}}', { label: drive.label }), kind: 'client', removable: true, writable: drive.connected, totalBytes: 0, availableBytes: 0 };
  const volumes = [...data.volumes.filter((volume) => volume.id !== 'client'), drive.volume ?? fallbackVolume];
  const items = filterClientItems(drive.listQuery.data ?? [], data.search);
  const download = async (item: (typeof items)[number]) => {
    try { await downloadClientItem(drive.rootHandle!, item); }
    catch (error) { window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : fileTx('files.localDownloadFailed', 'Không thể tải tệp cục bộ.', 'Unable to download the local file.'), 'error'); }
  };
  const upload = (files: FileList, preserveDirectories = false) => operations.upload.mutate({ files, preserveDirectories });
  const onDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (drive.connected && event.dataTransfer.files.length) upload(event.dataTransfer.files);
  };

  return <>
    <section className="storage-workspace react-files-page react-client-drive" data-react-files="true" data-react-client-drive="true" aria-busy={drive.restoring || drive.listQuery.isFetching || operations.busy} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
      <FilesToolbar
        root={drive.connected ? drive.label : fileTx('files.clientDrive', 'Client Drive', 'Client Drive')}
        count={items.length}
        hasMore={false}
        mode={drive.connected ? fileTx('files.localReadWrite', 'Thiết bị này · Đọc/ghi', 'This device · Read/write') : fileTx('files.connectionRequired', 'Cần kết nối', 'Connection required')}
        volume="client"
        volumes={volumes}
        view={data.view}
        search={data.search}
        canModify={drive.connected}
        canShare={false}
        path={navigation.path}
        fetching={drive.listQuery.isFetching}
        pasteAllowed={false}
        onVolume={navigation.selectVolume}
        onView={data.setView}
        onSearch={data.setSearch}
        onUp={navigation.up}
        onRefresh={() => void drive.refresh()}
        onCreate={operations.openCreate}
        onUpload={(files) => upload(files)}
        onFolderUpload={(files) => upload(files, true)}
        onPaste={() => {}}
        onClearClipboard={() => {}}
        clientDriveSupported={drive.supported}
        clientDriveConnected={drive.connected}
        onConnectClientDrive={drive.connected ? onChoose : onConnect}
      />
      <div className="files-workspace">
        {drive.connected ? <>
          <div className="react-client-drive-status"><div><HardDrive /><span><strong>{drive.label}</strong><small>{fileTx('files.browserPermissionManaged', 'Quyền đọc/ghi được quản lý bởi trình duyệt.', 'Read/write access is managed by the browser.')}</small></span></div><div><button className="button button-secondary button-small" type="button" onClick={() => void drive.refresh()}><RefreshCw className={drive.listQuery.isFetching ? 'is-spinning' : ''} /> {fileTx('common.refresh', 'Làm mới', 'Refresh')}</button><button id="client-drive-disconnect" className="button button-secondary button-small" type="button" onClick={drive.disconnect}><Unplug /> {fileTx('files.disconnect', 'Ngắt kết nối', 'Disconnect')}</button></div></div>
          <FileBreadcrumbs root={drive.label} path={navigation.path} onOpen={navigation.open} />
          {drive.listQuery.error ? <div className="notice">{drive.listQuery.error instanceof Error ? drive.listQuery.error.message : fileTx('files.clientReadFailed', 'Không thể đọc Client Drive.', 'Unable to read Client Drive.')}</div> : null}
          <ClientDriveBrowser items={items} view={data.view} loading={drive.listQuery.isPending} busy={operations.busy} onOpen={(item) => navigation.open(item.path)} onPreview={operations.openPreview} onInfo={operations.openInfo} onEdit={operations.openEditor} onRename={operations.openRename} onDelete={(item) => void operations.deleteItem(item)} onDownload={(item) => void download(item)} />
        </> : <ClientDriveConnection supported={drive.supported} restoring={drive.restoring} permission={drive.permission} hasStoredHandle={Boolean(drive.storedHandle)} label={drive.label} error={drive.restoreError} onConnect={onConnect} onChoose={onChoose} onForget={onForget} />}
      </div>
    </section>
    <ClientDriveOverlays root={drive.rootHandle} rootLabel={drive.label} operations={operations} onDownload={(item) => void download(item)} />
  </>;
}
