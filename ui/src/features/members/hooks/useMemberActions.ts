import { useMutation, useQueryClient } from '@tanstack/react-query';
import { membersApi } from '../members-api';
import { membersQueryKey } from './useMembers';
import { friendsQueryKey } from '../../friends/hooks/useFriends';

export type MemberFriendAction = 'send' | 'accept' | 'cancel' | 'decline';

interface MemberActionInput {
  action: MemberFriendAction;
  userId: number;
  requestId: number;
  displayName: string;
}

export function useMemberActions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: MemberActionInput) => {
      if (input.action === 'send') return membersApi.sendFriendRequest(input.userId);
      if (input.action === 'accept') return membersApi.acceptFriendRequest(input.requestId);
      return membersApi.deleteFriendRequest(input.requestId);
    },
    onSuccess: async (_, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membersQueryKey }),
        queryClient.invalidateQueries({ queryKey: friendsQueryKey }),
      ]);
      const messages: Record<MemberFriendAction, string> = {
        send: `Đã gửi lời mời kết bạn tới ${input.displayName}.`,
        accept: `Bạn và ${input.displayName} đã trở thành bạn bè.`,
        cancel: 'Đã huỷ lời mời kết bạn.',
        decline: 'Đã từ chối lời mời kết bạn.',
      };
      window.RemoteeCommandBridge?.toast?.(messages[input.action], 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật quan hệ bạn bè.', 'error'),
  });
}
