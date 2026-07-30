import type { FileItem } from '../files-api';
import type { useExternalFileDrop } from '../hooks/useExternalFileDrop';
import type { useFileNavigation } from '../hooks/useFileNavigation';
import type { useFilesOperations } from '../hooks/useFilesOperations';
import type { useFilesWorkspaceData } from '../hooks/useFilesWorkspaceData';
import type { PrivateDriveController } from '../private-drive/hooks/usePrivateDrive';
import type { FileSharingController } from '../sharing/hooks/useFileSharing';
import { FileDropOverlay } from './FileDropOverlay';
import { FileInfoModal } from './FileInfoModal';
import { FileMutationModal } from './FileMutationModal';
import { FilePreviewModal } from './FilePreviewModal';
import { MovePickerModal } from './MovePickerModal';
import { TextEditorModal } from './TextEditorModal';
import { TransferPanel } from './TransferPanel';

type Navigation = ReturnType<typeof useFileNavigation>;
type WorkspaceData = ReturnType<typeof useFilesWorkspaceData>;
type Operations = ReturnType<typeof useFilesOperations>;
type DropHandlers = ReturnType<typeof useExternalFileDrop>;

export function FilesOverlays({ navigation, data, operations, drop, privateDrive, sharing, previewItem, infoItem, onClosePreview, onCloseInfo }: {
  navigation: Navigation;
  data: WorkspaceData;
  operations: Operations;
  drop: DropHandlers;
  privateDrive: PrivateDriveController;
  sharing: FileSharingController;
  previewItem: FileItem | null;
  infoItem: FileItem | null;
  onClosePreview: () => void;
  onCloseInfo: () => void;
}) {
  return <>
    <FileDropOverlay visible={drop.visible} target={navigation.path} />
    <TransferPanel state={operations.transfer.state} onPause={operations.transfer.pause} onResume={operations.transfer.resume} onCancel={operations.transfer.cancel} onDismiss={operations.transfer.dismiss} />
    <FileInfoModal item={infoItem} volume={navigation.volume} onClose={onCloseInfo} onShare={sharing.openCreate} onShareSettings={privateDrive.openShareSettings} onShareRevoke={sharing.revoke} />
    <FilePreviewModal item={previewItem} volume={navigation.volume} canModify={data.canModify} onClose={onClosePreview} onEdit={operations.openEditor} />
    <FileMutationModal state={operations.mutationModal} busy={operations.mutationBusy} onClose={operations.closeMutation} onCreate={operations.createDirectory} onRename={operations.rename} />
    <MovePickerModal item={operations.moveItem} volume={navigation.volume} busy={operations.mutations.move.isPending} onClose={operations.closeMove} onMove={operations.move} />
    <TextEditorModal item={operations.editorItem} volume={navigation.volume} onClose={operations.closeEditor} />
  </>;
}
