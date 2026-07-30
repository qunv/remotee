import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../../files-api';
import { privateDriveKeys } from '../../private-drive/private-drive-api';
import { fileSharingApi, fileSharingKeys } from '../sharing-api';
import { fileShareDisplayName } from '../sharing-model';
import type { FileSharingOverlay } from '../sharing-types';

function toast(message: string, type: 'success' | 'warning' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function useFileSharing() {
  const queryClient = useQueryClient();
  const [overlay, setOverlay] = useState<FileSharingOverlay>(null);

  useEffect(() => {
    const openFromBridge = (event: Event) => {
      const item = (event as CustomEvent<{ item?: FileItem }>).detail?.item;
      if (item?.path) setOverlay({ kind: 'create', item });
    };
    window.addEventListener('remotee-react-files-share', openFromBridge);
    return () => window.removeEventListener('remotee-react-files-share', openFromBridge);
  }, []);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: fileSharingKeys.root }),
      queryClient.invalidateQueries({ queryKey: ['files', 'info'] }),
      queryClient.invalidateQueries({ queryKey: privateDriveKeys.root }),
    ]);
  };

  const revokeMutation = useMutation({
    mutationFn: fileSharingApi.revoke,
    onSuccess: async () => {
      toast('Đã tắt chia sẻ link.');
      await invalidate();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể tắt chia sẻ link.', 'error'),
  });

  const revoke = async (token: string, path = ''): Promise<boolean> => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({
      title: 'Tắt chia sẻ link',
      message: `Tắt chia sẻ link của “${fileShareDisplayName(path)}”?`,
      detail: 'Link sẽ ngừng hoạt động ngay lập tức.',
      confirmText: 'Tắt chia sẻ',
      tone: 'danger',
    });
    if (confirmed === false) return false;
    try {
      await revokeMutation.mutateAsync(token);
      return true;
    } catch {
      return false;
    }
  };

  return {
    overlay,
    busy: revokeMutation.isPending,
    openCreate: (item: FileItem) => setOverlay({ kind: 'create', item }),
    openHistory: () => setOverlay({ kind: 'history' }),
    close: () => setOverlay(null),
    invalidate,
    revoke,
  };
}

export type FileSharingController = ReturnType<typeof useFileSharing>;
