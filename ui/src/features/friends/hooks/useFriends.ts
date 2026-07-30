import { useQuery } from '@tanstack/react-query';
import { friendsApi } from '../friends-api';

export const friendsQueryKey = ['friends', 'snapshot'] as const;

export function useFriends() {
  return useQuery({
    queryKey: friendsQueryKey,
    queryFn: friendsApi.snapshot,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    staleTime: 5_000,
  });
}
