import type { FileMutationModalState } from '../../hooks/useFilesOperations';
import { FileMutationModal } from '../../components/FileMutationModal';
import type { ClientDirectoryHandle } from '../client-drive-types';
import type { useClientDriveOperations } from '../hooks/useClientDriveOperations';
import { ClientDriveInfoModal } from './ClientDriveInfoModal';
import { ClientDrivePreviewModal } from './ClientDrivePreviewModal';
import { ClientDriveTextEditorModal } from './ClientDriveTextEditorModal';

type Operations = ReturnType<typeof useClientDriveOperations>;

export function ClientDriveOverlays({ root, rootLabel, operations, onDownload }: { root: ClientDirectoryHandle | null; rootLabel: string; operations: Operations; onDownload: (item: NonNullable<Operations['previewItem']>) => void }) {
  return <>
    <FileMutationModal
      state={operations.mutationModal as FileMutationModalState}
      busy={operations.busy}
      onClose={operations.closeMutation}
      onCreate={(path, name) => operations.createDirectory.mutate({ path, name })}
      onRename={(item, name) => operations.rename.mutate({ item, name })}
    />
    <ClientDrivePreviewModal root={root} rootLabel={rootLabel} item={operations.previewItem} onClose={operations.closePreview} onEdit={operations.openEditor} onDownload={onDownload} />
    <ClientDriveInfoModal item={operations.infoItem} rootLabel={rootLabel} onClose={operations.closeInfo} onDownload={onDownload} />
    <ClientDriveTextEditorModal root={root} rootLabel={rootLabel} item={operations.editorItem} onClose={operations.closeEditor} />
  </>;
}
