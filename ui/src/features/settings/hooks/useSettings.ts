import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../settings-api';

export const settingsQueryKey = ['settings', 'preferences'] as const;

export function useSettings() {
  return useQuery({
    queryKey: settingsQueryKey,
    queryFn: settingsApi.get,
    staleTime: 30_000,
  });
}
