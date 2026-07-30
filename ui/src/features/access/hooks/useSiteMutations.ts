import { useMutation, useQueryClient } from '@tanstack/react-query';
import { accessApi, type SiteEditorInput } from '../access-api';
import { accessSitesKey, accessUsersKey } from './useAccessControl';

export function useSiteMutations() {
  const queryClient = useQueryClient();
  const refresh = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: accessSitesKey }),
    queryClient.invalidateQueries({ queryKey: accessUsersKey }),
  ]);
  const create = useMutation({
    mutationFn: (input: SiteEditorInput) => accessApi.createSite(input),
    onSuccess: async () => { await refresh(); window.RemoteeCommandBridge?.toast?.('Đã thêm site.', 'success'); },
    onError: reportSiteError,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: SiteEditorInput }) => accessApi.updateSite(id, input),
    onSuccess: async () => { await refresh(); window.RemoteeCommandBridge?.toast?.('Đã cập nhật site.', 'success'); },
    onError: reportSiteError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => accessApi.deleteSite(id),
    onSuccess: async () => { await refresh(); window.RemoteeCommandBridge?.toast?.('Đã xoá site.', 'success'); },
    onError: reportSiteError,
  });
  return { create, update, remove, busy: create.isPending || update.isPending || remove.isPending };
}

function reportSiteError(error: Error) {
  window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật site.', 'error');
}
