import { useState } from 'react';
import type { RemoteeUser } from '../../lib/api';
import { FilesOverlays } from './components/FilesOverlays';
import { FilesWorkspace } from './components/FilesWorkspace';
import type { FileItem } from './files-api';
import { useExternalFileDrop } from './hooks/useExternalFileDrop';
import { useFileNavigation } from './hooks/useFileNavigation';
import { useFilesBridge } from './hooks/useFilesBridge';
import { useFilesModalLifecycle } from './hooks/useFilesModalLifecycle';
import { useFilesOperations } from './hooks/useFilesOperations';
import { useFilesWorkspaceData } from './hooks/useFilesWorkspaceData';
import './files.css';

export function FilesPage({ user }: { user: RemoteeUser }) {
  const navigation = useFileNavigation();
  const data = useFilesWorkspaceData({ user, volume: navigation.volume, path: navigation.path });
  const operations = useFilesOperations(navigation.volume, navigation.path);
  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [infoItem, setInfoItem] = useState<FileItem | null>(null);
  const drop = useExternalFileDrop({ enabled: data.canModify, onUpload: (files) => void operations.transfer.upload(files) });

  useFilesBridge({ navigation, listing: data.listing, items: data.listedItems, volumes: data.volumes, canModify: data.canModify, canShare: data.canShare, hasMore: data.hasMore, view: data.view, onPreview: setPreviewItem, onInfo: setInfoItem });
  useFilesModalLifecycle({
    previewItem,
    infoItem,
    mutationOpen: Boolean(operations.mutationModal),
    moveOpen: Boolean(operations.moveItem),
    editorOpen: Boolean(operations.editorItem),
    closePreview: () => setPreviewItem(null),
    closeInfo: () => setInfoItem(null),
    closeMutation: operations.closeMutation,
    closeMove: operations.closeMove,
    closeEditor: operations.closeEditor,
  });

  return <>
    <FilesWorkspace navigation={navigation} data={data} operations={operations} drop={drop} onPreview={setPreviewItem} onInfo={setInfoItem} />
    <FilesOverlays navigation={navigation} data={data} operations={operations} drop={drop} previewItem={previewItem} infoItem={infoItem} onClosePreview={() => setPreviewItem(null)} onCloseInfo={() => setInfoItem(null)} />
  </>;
}
