import { useQuery, type QueryClient } from '@tanstack/react-query';
import { membersQueryKey } from '../../members/hooks/useMembers';
import { profileApi, type ProfileRecord } from '../profile-api';

export function profileQueryKey(id: number) {
  return ['profile', id] as const;
}

export function useProfile(id: number) {
  return useQuery({
    queryKey: profileQueryKey(id),
    queryFn: () => profileApi.get(id),
    enabled: id > 0,
    staleTime: 5_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

export async function syncOwnProfileCaches(queryClient: QueryClient, profile: ProfileRecord): Promise<void> {
  queryClient.setQueryData(profileQueryKey(profile.id), { profile });
  await queryClient.invalidateQueries({ queryKey: membersQueryKey });
  window.RemoteeCommandBridge?.syncCurrentUser?.({
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    coverUrl: profile.coverUrl,
  });
}
