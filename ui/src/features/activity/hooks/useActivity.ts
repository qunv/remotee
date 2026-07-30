import { useQuery } from '@tanstack/react-query';
import { activityApi } from '../activity-api';

export const activityEventsKey = ['activity', 'events'] as const;
export const activityIntegrityKey = ['activity', 'integrity'] as const;

export function useActivity() {
  const eventsQuery = useQuery({
    queryKey: activityEventsKey,
    queryFn: activityApi.events,
    staleTime: 5_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const integrityQuery = useQuery({
    queryKey: activityIntegrityKey,
    queryFn: activityApi.integrity,
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  return { eventsQuery, integrityQuery };
}
