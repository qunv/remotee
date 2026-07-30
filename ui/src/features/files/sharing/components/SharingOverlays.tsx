import type { FileSharingController } from '../hooks/useFileSharing';
import { CreateShareDialog } from './CreateShareDialog';
import { ShareHistoryDialog } from './ShareHistoryDialog';

export function SharingOverlays({ controller, currentUserId, onSettings }: {
  controller: FileSharingController;
  currentUserId: number;
  onSettings: (token: string) => void;
}) {
  const overlay = controller.overlay;
  if (!overlay) return null;
  const openSettings = (token: string) => {
    controller.close();
    onSettings(token);
  };
  if (overlay.kind === 'create') return <CreateShareDialog item={overlay.item} currentUserId={currentUserId} onClose={controller.close} onCreated={controller.invalidate} onRevoke={controller.revoke} onSettings={openSettings} />;
  if (overlay.kind === 'history') return <ShareHistoryDialog onClose={controller.close} onRevoke={controller.revoke} onSettings={openSettings} />;
  return null;
}
