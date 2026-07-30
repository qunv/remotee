import { useMutation, useQueryClient } from '@tanstack/react-query';
import { friendsApi, type FriendsSnapshot } from '../friends-api';
import { friendsQueryKey } from './useFriends';

export type FriendRequestAction = 'accept' | 'delete';

export function useFriendMutations() {
  const queryClient = useQueryClient();

  const refreshRelationshipViews = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: friendsQueryKey }),
      window.RemoteeReactScreens?.refreshMembers?.() ?? Promise.resolve(),
      window.RemoteeReactScreens?.refreshProfile?.() ?? Promise.resolve(),
    ]);
  };

  const requestMutation = useMutation({
    mutationFn: ({ action, requestId }: { action: FriendRequestAction; requestId: number }) => action === 'accept'
      ? friendsApi.acceptRequest(requestId)
      : friendsApi.deleteRequest(requestId),
    onSuccess: async (_, input) => {
      await refreshRelationshipViews();
      window.RemoteeCommandBridge?.toast?.(input.action === 'accept' ? 'Đã chấp nhận lời mời kết bạn.' : 'Đã xoá lời mời kết bạn.', 'success');
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật lời mời kết bạn.', 'error'),
  });

  const markReadMutation = useMutation({
    mutationFn: friendsApi.markNotificationsRead,
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: friendsQueryKey });
      const previous = queryClient.getQueryData<FriendsSnapshot>(friendsQueryKey);
      queryClient.setQueryData<FriendsSnapshot>(friendsQueryKey, (current) => current ? {
        ...current,
        acceptedNotifications: current.acceptedNotifications.map((item) => ({ ...item, read: true })),
        unreadCount: current.incomingRequests.length,
      } : current);
      return { previous };
    },
    onError: (_error, _input, context) => queryClient.setQueryData(friendsQueryKey, context?.previous),
  });

  const dismissMutation = useMutation({
    mutationFn: friendsApi.dismissNotification,
    onMutate: async (notificationId) => {
      await queryClient.cancelQueries({ queryKey: friendsQueryKey });
      const previous = queryClient.getQueryData<FriendsSnapshot>(friendsQueryKey);
      queryClient.setQueryData<FriendsSnapshot>(friendsQueryKey, (current) => current ? {
        ...current,
        acceptedNotifications: current.acceptedNotifications.filter((item) => item.id !== notificationId),
      } : current);
      return { previous };
    },
    onError: (error, _input, context) => {
      queryClient.setQueryData(friendsQueryKey, context?.previous);
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể xoá thông báo kết bạn.', 'error');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: friendsQueryKey }),
  });

  const presenceMutation = useMutation({
    mutationFn: friendsApi.updatePresence,
    onMutate: async (activityVisible) => {
      await queryClient.cancelQueries({ queryKey: friendsQueryKey });
      const previous = queryClient.getQueryData<FriendsSnapshot>(friendsQueryKey);
      queryClient.setQueryData<FriendsSnapshot>(friendsQueryKey, (current) => current ? { ...current, activityVisible } : current);
      return { previous };
    },
    onSuccess: (response) => queryClient.setQueryData<FriendsSnapshot>(friendsQueryKey, (current) => current ? { ...current, activityVisible: response.activityVisible } : current),
    onError: (error, _input, context) => {
      queryClient.setQueryData(friendsQueryKey, context?.previous);
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái hoạt động.', 'error');
    },
  });

  return { requestMutation, markReadMutation, dismissMutation, presenceMutation };
}
