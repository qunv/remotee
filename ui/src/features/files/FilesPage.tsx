import { useState } from 'react';
import type { RemoteeUser } from '../../lib/api';
import { FilesOverlays } from './components/FilesOverlays';
import { FilesWorkspace } from './components/FilesWorkspace';
import { PrivateDriveOverlays } from './private-drive/components/PrivateDriveOverlays';
import { SharingOverlays } from './sharing/components/SharingOverlays';
import { ClientDriveWorkspace } from './client-drive/components/ClientDriveWorkspace';
import { resolveClientItem } from './client-drive/client-drive-api';
import { useClientDrive } from './client-drive/hooks/useClientDrive';
import { useClientDriveOperations } from './client-drive/hooks/useClientDriveOperations';
import type { FileItem } from './files-api';
import { useExternalFileDrop } from './hooks/useExternalFileDrop';
import { useFileNavigation } from './hooks/useFileNavigation';
import { useFilesBridge } from './hooks/useFilesBridge';
import { useFilesModalLifecycle } from './hooks/useFilesModalLifecycle';
import { useFilesOperations } from './hooks/useFilesOperations';
import { useFilesWorkspaceData } from './hooks/useFilesWorkspaceData';
import { usePrivateDrive } from './private-drive/hooks/usePrivateDrive';
import { useFileSharing } from './sharing/hooks/useFileSharing';
import './files.css';
import './private-drive/private-drive.css';

export function FilesPage({ user }: { user: RemoteeUser }) {
  const navigation = useFileNavigation();
  const clientActive = navigation.volume === 'client';
  const data = useFilesWorkspaceData({ user, volume: navigation.volume, path: navigation.path });
  const operations = useFilesOperations(navigation.volume, navigation.path);
  const clientDrive = useClientDrive(user.username, navigation.path);
  const clientOperations = useClientDriveOperations(clientDrive.rootHandle, navigation.path);
  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [infoItem, setInfoItem] = useState<FileItem | null>(null);
  const privateDrive = usePrivateDrive({ currentPath: navigation.path, refreshFiles: data.refresh });
  const sharing = useFileSharing();
  const drop = useExternalFileDrop({ enabled: !clientActive && data.canModify, onUpload: (files) => void operations.transfer.upload(files) });
  const clientItems = clientDrive.listQuery.data ?? [];
  const bridgeVolumes = clientDrive.volume && !data.volumes.some((volume) => volume.id === clientDrive.volume?.id) ? [...data.volumes, clientDrive.volume] : data.volumes;
  const bridgeListing = clientActive && clientDrive.connected ? { volumeKind: 'client', root: clientDrive.label } : data.listing;

  useFilesBridge({
    navigation,
    listing: bridgeListing,
    items: clientActive ? clientItems : data.listedItems,
    volumes: bridgeVolumes,
    canModify: clientActive ? clientDrive.connected : data.canModify,
    canShare: clientActive ? false : data.canShare,
    hasMore: clientActive ? false : data.hasMore,
    view: data.view,
    onPreview: clientActive ? clientOperations.openPreview : setPreviewItem,
    onInfo: clientActive ? clientOperations.openInfo : setInfoItem,
    resolveItem: clientActive && clientDrive.rootHandle ? (path) => resolveClientItem(clientDrive.rootHandle!, path) : undefined,
  });
  useFilesModalLifecycle({
    previewItem: clientActive ? clientOperations.previewItem : previewItem,
    infoItem: clientActive ? clientOperations.infoItem : infoItem,
    mutationOpen: clientActive ? Boolean(clientOperations.mutationModal) : Boolean(operations.mutationModal),
    moveOpen: clientActive ? false : Boolean(operations.moveItem),
    editorOpen: clientActive ? Boolean(clientOperations.editorItem) : Boolean(operations.editorItem),
    closePreview: clientActive ? clientOperations.closePreview : () => setPreviewItem(null),
    closeInfo: clientActive ? clientOperations.closeInfo : () => setInfoItem(null),
    closeMutation: clientActive ? clientOperations.closeMutation : operations.closeMutation,
    closeMove: clientActive ? () => {} : operations.closeMove,
    closeEditor: clientActive ? clientOperations.closeEditor : operations.closeEditor,
  });

  const connectClientDrive = async (chooseAnother = false) => {
    try {
      if (chooseAnother) await clientDrive.chooseAnother();
      else await clientDrive.connect();
      if (clientActive) navigation.replace('client', '');
      else navigation.selectVolume('client');
    } catch (error) {
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể kết nối Client Drive.', 'error');
    }
  };
  const forgetClientDrive = async () => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({ title: 'Quên Client Drive', message: `Xoá kết nối đã lưu với “${clientDrive.label}”?`, detail: 'Dữ liệu trong thư mục không bị xoá.', confirmText: 'Quên kết nối', tone: 'warning' });
    if (confirmed === false) return;
    await clientDrive.forget();
    navigation.selectVolume('samba');
  };
  const openPrivateDriveItem = (item: FileItem) => {
    privateDrive.close();
    if (item.directory) navigation.open(item.path);
    else setPreviewItem(item);
  };

  return clientActive ? <ClientDriveWorkspace navigation={navigation} data={data} drive={clientDrive} operations={clientOperations} onConnect={() => void connectClientDrive()} onChoose={() => void connectClientDrive(true)} onForget={() => void forgetClientDrive()} /> : <>
    <FilesWorkspace navigation={navigation} data={data} operations={operations} drop={drop} privateDrive={privateDrive} sharing={sharing} onPreview={setPreviewItem} onInfo={setInfoItem} clientVolume={clientDrive.volume} clientDriveSupported={clientDrive.supported} clientDriveConnected={clientDrive.connected} onConnectClientDrive={() => void connectClientDrive(clientDrive.connected)} />
    <FilesOverlays navigation={navigation} data={data} operations={operations} drop={drop} privateDrive={privateDrive} sharing={sharing} previewItem={previewItem} infoItem={infoItem} onClosePreview={() => setPreviewItem(null)} onCloseInfo={() => setInfoItem(null)} />
    <PrivateDriveOverlays controller={privateDrive} canModify={data.canModify} onOpenItem={openPrivateDriveItem} />
    <SharingOverlays controller={sharing} currentUserId={user.id} onSettings={privateDrive.openShareSettings} />
  </>;
}
