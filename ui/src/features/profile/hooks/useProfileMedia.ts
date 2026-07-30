import { useMutation, useQueryClient } from '@tanstack/react-query';
import { profileApi, type ProfileMediaKind } from '../profile-api';
import { validateProfileMedia } from '../profile-model';
import { profileQueryKey, syncOwnProfileCaches } from './useProfile';

export function useProfileMedia(profileId: number) {
  const queryClient = useQueryClient();
  const refresh = async () => {
    const data = await queryClient.fetchQuery({
      queryKey: profileQueryKey(profileId),
      queryFn: () => profileApi.get(profileId),
      staleTime: 0,
    });
    await syncOwnProfileCaches(queryClient, data.profile);
  };
  const upload = useMutation({
    mutationFn: ({ kind, file }: { kind: ProfileMediaKind; file: File }) => {
      const error = validateProfileMedia(kind, file);
      if (error) throw new Error(error);
      return profileApi.uploadMedia(kind, file);
    },
    onSuccess: async ({ kind }) => {
      await refresh();
      window.RemoteeCommandBridge?.toast?.(kind === 'avatar' ? 'Đã cập nhật ảnh đại diện.' : 'Đã cập nhật ảnh bìa.', 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật ảnh hồ sơ.', 'error'),
  });
  const remove = useMutation({
    mutationFn: (kind: ProfileMediaKind) => profileApi.removeMedia(kind),
    onSuccess: async ({ kind }) => {
      await refresh();
      window.RemoteeCommandBridge?.toast?.(kind === 'avatar' ? 'Đã xoá ảnh đại diện.' : 'Đã xoá ảnh bìa.', 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể xoá ảnh hồ sơ.', 'error'),
  });
  return { upload, remove, busy: upload.isPending || remove.isPending };
}
