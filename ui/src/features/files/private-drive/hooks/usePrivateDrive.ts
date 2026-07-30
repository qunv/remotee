import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../../files-api';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import type { PrivateDriveFileActions, PrivateDriveFileType, PrivateDriveOverlay, PrivateDriveView } from '../private-drive-types';
import { installPrivateDriveCompatibility } from '../private-drive-compat';

function toast(message: string, type: 'success' | 'warning' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function usePrivateDrive(options: { currentPath: string; refreshFiles: () => Promise<unknown> }) {
  const queryClient = useQueryClient();
  const [overlay, setOverlay] = useState<PrivateDriveOverlay>(null);
  const [activeView, setActiveView] = useState<PrivateDriveView>('files');

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: privateDriveKeys.root }),
      queryClient.invalidateQueries({ queryKey: ['files'] }),
    ]);
  };

  const starMutation = useMutation({
    mutationFn: async (item: FileItem) => {
      const metadata = await privateDriveApi.metadata(item.path);
      return privateDriveApi.updateStar(item.path, !metadata.starred);
    },
    onSuccess: async (result) => {
      toast(result.starred ? 'Đã đánh dấu sao.' : 'Đã bỏ đánh dấu sao.');
      await invalidate();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể cập nhật đánh dấu sao.', 'error'),
  });

  const openView = (view: Exclude<PrivateDriveView, 'files'>, input: { query?: string; type?: PrivateDriveFileType; tag?: string } = {}) => {
    setActiveView(view);
    setOverlay({ kind: 'view', view, ...input });
  };
  const close = () => {
    setOverlay(null);
    setActiveView('files');
  };
  const selectView = (view: PrivateDriveView) => {
    if (view === 'files') close();
    else openView(view);
  };

  useEffect(() => installPrivateDriveCompatibility({
    openShareSettings: (token) => setOverlay({ kind: 'share-settings', token }),
    previewFile: (path) => window.RemoteeReactScreens?.previewFile('samba', path),
  }), []);

  const fileActions = useMemo<PrivateDriveFileActions>(() => ({
    inspect: (item) => setOverlay({ kind: 'inspector', item }),
    toggleStar: (item) => starMutation.mutate(item),
    editTags: (item) => setOverlay({ kind: 'tags', item }),
    checksum: (item) => setOverlay({ kind: 'checksum', item }),
  }), [starMutation]);

  return {
    overlay,
    activeView,
    currentPath: options.currentPath,
    busy: starMutation.isPending,
    fileActions,
    close,
    selectView,
    openSearch: (query: string, type: PrivateDriveFileType = 'all') => openView('search', { query, type }),
    openTag: (tag: string) => openView('search', { tag }),
    openRequestForm: () => setOverlay({ kind: 'request-form' }),
    openShareSettings: (token: string) => setOverlay({ kind: 'share-settings', token }),
    refresh: async () => { await invalidate(); await options.refreshFiles(); },
  };
}

export type PrivateDriveController = ReturnType<typeof usePrivateDrive>;
