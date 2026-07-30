import { useQuery } from '@tanstack/react-query';
import { membersApi } from '../members-api';

export const membersQueryKey = ['members', 'profiles'] as const;

export function useMembers() {
  return useQuery({
    queryKey: membersQueryKey,
    queryFn: membersApi.list,
    staleTime: 10_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}
