import { useMutation, useQueryClient } from '@tanstack/react-query';
import { membersQueryKey } from '../../members/hooks/useMembers';
import { profileApi, type ProfileFriendAction, type ProfileRecord } from '../profile-api';
import { profileQueryKey } from './useProfile';
import { friendsQueryKey } from '../../friends/hooks/useFriends';

export function useProfileFriendship(profile: ProfileRecord | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: ProfileFriendAction) => {
      if (!profile) throw new Error('Hồ sơ chưa sẵn sàng.');
      if (action === 'send') return profileApi.sendFriendRequest(profile.id);
      if (action === 'accept') return profileApi.acceptFriendRequest(profile.friendshipRequestId);
      return profileApi.deleteFriendRequest(profile.friendshipRequestId);
    },
    onSuccess: async (_, action) => {
      if (!profile) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: profileQueryKey(profile.id) }),
        queryClient.invalidateQueries({ queryKey: membersQueryKey }),
        queryClient.invalidateQueries({ queryKey: friendsQueryKey }),
      ]);
      const messages: Record<ProfileFriendAction, string> = {
        send: `Đã gửi lời mời kết bạn tới ${profile.displayName}.`,
        accept: `Bạn và ${profile.displayName} đã trở thành bạn bè.`,
        cancel: 'Đã huỷ lời mời kết bạn.',
        decline: 'Đã từ chối lời mời kết bạn.',
      };
      window.RemoteeCommandBridge?.toast?.(messages[action], 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật quan hệ bạn bè.', 'error'),
  });
}
