import { QueryNotice } from '../../../components/ui';
import type { FileItem, StorageVolume } from '../files-api';
import { fileTx } from '../files-i18n';
import { parentDirectory } from '../files-model';
import type { useExternalFileDrop } from '../hooks/useExternalFileDrop';
import type { useFileNavigation } from '../hooks/useFileNavigation';
import type { useFilesOperations } from '../hooks/useFilesOperations';
import type { useFilesWorkspaceData } from '../hooks/useFilesWorkspaceData';
import type { PrivateDriveController } from '../private-drive/hooks/usePrivateDrive';
import { PrivateDriveCommandbar } from '../private-drive/components/PrivateDriveCommandbar';
import type { FileSharingController } from '../sharing/hooks/useFileSharing';
import { FileBreadcrumbs } from './FileBreadcrumbs';
import { FileBrowser } from './FileBrowser';
import { FilesToolbar } from './FilesToolbar';

type Navigation = ReturnType<typeof useFileNavigation>;
type WorkspaceData = ReturnType<typeof useFilesWorkspaceData>;
type Operations = ReturnType<typeof useFilesOperations>;
type DropHandlers = ReturnType<typeof useExternalFileDrop>;

export function FilesWorkspace({ navigation, data, operations, drop, privateDrive, sharing, onPreview, onInfo, clientVolume, clientDriveSupported, clientDriveConnected, onConnectClientDrive }: {
  navigation: Navigation;
  data: WorkspaceData;
  operations: Operations;
  drop: DropHandlers;
  privateDrive: PrivateDriveController;
  sharing: FileSharingController;
  onPreview: (item: FileItem) => void;
  onInfo: (item: FileItem) => void;
  clientVolume?: StorageVolume | null;
  clientDriveSupported?: boolean;
  clientDriveConnected?: boolean;
  onConnectClientDrive?: () => void;
}) {
  const openItem = (item: FileItem) => {
    if (data.serverSearch) {
      navigation.open(item.directory ? item.path : parentDirectory(item.path));
      data.setSearch('');
      return;
    }
    navigation.open(item.path);
  };

  const volumes = clientVolume && !data.volumes.some((volume) => volume.id === clientVolume.id) ? [...data.volumes, clientVolume] : data.volumes;

  return <section className="storage-workspace react-files-page" data-react-files="true" aria-busy={data.fetching} onDragEnter={drop.onDragEnter} onDragOver={drop.onDragOver} onDragLeave={drop.onDragLeave} onDrop={drop.onDrop}>
    <FilesToolbar
      root={data.root}
      count={data.items.length}
      hasMore={data.hasMore}
      mode={data.canModify ? fileTx('files.manageMode', 'Quản lý', 'Manage') : fileTx('files.viewDownloadMode', 'Chỉ xem và tải xuống', 'View and download only')}
      volume={navigation.volume}
      volumes={volumes}
      view={data.view}
      search={data.search}
      canModify={data.canModify}
      canShare={data.canShare}
      path={navigation.path}
      fetching={data.fetching}
      clipboardLabel={operations.clipboard.clipboard ? fileTx(operations.clipboard.clipboard.mode === 'copy' ? 'files.clipboardCopy' : 'files.clipboardMove', operations.clipboard.clipboard.mode === 'copy' ? 'Sao chép: {{name}}' : 'Di chuyển: {{name}}', operations.clipboard.clipboard.mode === 'copy' ? 'Copy: {{name}}' : 'Move: {{name}}', { name: operations.clipboard.clipboard.item.name }) : undefined}
      pasteAllowed={operations.clipboard.validation.allowed && !operations.mutationBusy}
      onVolume={navigation.selectVolume}
      onView={data.setView}
      onSearch={data.setSearch}
      onUp={navigation.up}
      onRefresh={() => void data.refresh()}
      onCreate={operations.openCreate}
      onUpload={(files) => void operations.transfer.upload(files)}
      onFolderUpload={(files) => void operations.transfer.upload(files)}
      onPaste={operations.clipboard.paste}
      onClearClipboard={operations.clipboard.clear}
      onShareHistory={sharing.openHistory}
      clientDriveSupported={clientDriveSupported}
      clientDriveConnected={clientDriveConnected}
      onConnectClientDrive={onConnectClientDrive}
    />

    {navigation.volume === 'samba' ? <PrivateDriveCommandbar activeView={privateDrive.activeView} onView={privateDrive.selectView} onSearch={privateDrive.openSearch} onLinks={sharing.openHistory} /> : null}
    <div className="files-workspace">
      {!data.serverSearch ? <FileBreadcrumbs root={data.listing?.root || data.root} path={navigation.path} onOpen={navigation.open} /> : null}
      {data.errors.map((error, index) => <QueryNotice error={error} fallback={fileTx('files.workspaceLoadFailed', 'Không thể tải File Workspace.', 'Unable to load File Workspace.')} key={index} />)}
      <FileBrowser
        items={data.items}
        volume={navigation.volume}
        view={data.view}
        canModify={data.canModify}
        canShare={data.canShare}
        privateDriveActions={navigation.volume === 'samba' ? privateDrive.fileActions : undefined}
        loading={data.loading}
        hasMore={data.hasMore}
        loadingMore={data.loadingMore}
        onOpen={(path) => openItem({ name: path.split('/').at(-1) || path, path, directory: true, size: 0, modifiedAt: '' })}
        onPreview={onPreview}
        onInfo={onInfo}
        onEdit={operations.openEditor}
        onArchive={(item) => void operations.transfer.archive(item)}
        onShare={sharing.openCreate}
        onRename={operations.openRename}
        onCopy={operations.clipboard.selectCopy}
        onCut={operations.clipboard.selectMove}
        onMove={operations.openMove}
        onDelete={(item) => void operations.mutations.deleteItem(item)}
        onMoveDrop={(source, destination) => void operations.moveDrop(source, destination)}
        onMore={() => void data.fetchMore()}
      />
    </div>
  </section>;
}
