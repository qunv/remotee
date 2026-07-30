import { useMutation, useQueryClient } from '@tanstack/react-query';
import { profileApi, type ProfileUpdateInput } from '../profile-api';
import { syncOwnProfileCaches } from './useProfile';

export function useProfileEditor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ProfileUpdateInput) => profileApi.update(input),
    onSuccess: async ({ profile }) => {
      await syncOwnProfileCaches(queryClient, profile);
      window.RemoteeCommandBridge?.toast?.('Đã cập nhật hồ sơ cá nhân.', 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật hồ sơ.', 'error'),
  });
}
