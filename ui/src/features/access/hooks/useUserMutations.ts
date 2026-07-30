import { useMutation, useQueryClient } from '@tanstack/react-query';
import { membersQueryKey } from '../../members/hooks/useMembers';
import { accessApi, type UserEditorInput } from '../access-api';
import { accessUsersKey } from './useAccessControl';

export function useUserMutations(currentUserId: number) {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accessUsersKey }),
      queryClient.invalidateQueries({ queryKey: membersQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['profile'] }),
    ]);
  };
  const create = useMutation({
    mutationFn: (input: UserEditorInput) => accessApi.createUser(input),
    onSuccess: async () => { await refresh(); window.RemoteeCommandBridge?.toast?.('Đã tạo người dùng mới.', 'success'); },
    onError: reportUserError,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: UserEditorInput }) => accessApi.updateUser(id, input),
    onSuccess: async ({ user }) => {
      await refresh();
      if (user.id === currentUserId) window.RemoteeCommandBridge?.syncCurrentUser?.({ displayName: user.displayName, avatarUrl: user.avatarUrl });
      window.RemoteeCommandBridge?.toast?.('Đã cập nhật người dùng.', 'success');
    },
    onError: reportUserError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => accessApi.deleteUser(id),
    onSuccess: async () => { await refresh(); window.RemoteeCommandBridge?.toast?.('Đã xoá người dùng.', 'success'); },
    onError: reportUserError,
  });
  return { create, update, remove, busy: create.isPending || update.isPending || remove.isPending };
}

function reportUserError(error: Error) {
  window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật người dùng.', 'error');
}
