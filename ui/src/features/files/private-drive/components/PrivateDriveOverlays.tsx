import type { FileItem } from '../../files-api';
import type { PrivateDriveController } from '../hooks/usePrivateDrive';
import { FileRequestDialog } from './FileRequestDialog';
import { PrivateDriveChecksumDialog } from './PrivateDriveChecksumDialog';
import { PrivateDriveInspectorDialog } from './PrivateDriveInspectorDialog';
import { PrivateDriveTagsDialog } from './PrivateDriveTagsDialog';
import { PrivateDriveViewDialog } from './PrivateDriveViewDialog';
import { ShareSettingsDialog } from './ShareSettingsDialog';

export function PrivateDriveOverlays({ controller, canModify, onOpenItem }: {
  controller: PrivateDriveController;
  canModify: boolean;
  onOpenItem: (item: FileItem) => void;
}) {
  const overlay = controller.overlay;
  if (!overlay) return null;
  if (overlay.kind === 'view') return <PrivateDriveViewDialog overlay={overlay} onClose={controller.close} onOpenItem={onOpenItem} onTag={controller.openTag} onNewRequest={controller.openRequestForm} refreshFiles={controller.refresh} />;
  if (overlay.kind === 'inspector') return <PrivateDriveInspectorDialog item={overlay.item} canModify={canModify} onClose={controller.close} onEditTags={() => controller.fileActions.editTags(overlay.item)} refreshFiles={controller.refresh} />;
  if (overlay.kind === 'tags') return <PrivateDriveTagsDialog item={overlay.item} onClose={controller.close} refreshFiles={controller.refresh} />;
  if (overlay.kind === 'checksum') return <PrivateDriveChecksumDialog item={overlay.item} onClose={controller.close} />;
  if (overlay.kind === 'request-form') return <FileRequestDialog initialPath={controller.currentPath} onClose={controller.close} />;
  if (overlay.kind === 'share-settings') return <ShareSettingsDialog token={overlay.token} onClose={controller.close} />;
  return null;
}
