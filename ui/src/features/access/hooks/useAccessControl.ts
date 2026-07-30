import { useQuery } from '@tanstack/react-query';
import { accessApi } from '../access-api';

export const accessUsersKey = ['access', 'users'] as const;
export const accessSitesKey = ['access', 'sites'] as const;

export function useAccessControl() {
  const usersQuery = useQuery({
    queryKey: accessUsersKey,
    queryFn: accessApi.users,
    staleTime: 5_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const sitesQuery = useQuery({
    queryKey: accessSitesKey,
    queryFn: accessApi.sites,
    staleTime: 10_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  return { usersQuery, sitesQuery };
}
