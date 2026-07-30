import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ActivityPage } from './ActivityPage';
import { activityEventsKey, activityIntegrityKey } from './hooks/useActivity';

let activityRoot: Root | null = null;
let activityContainer: HTMLElement | null = null;

export function mountActivity(container: HTMLElement, user: RemoteeUser): void {
  if (activityContainer !== container) {
    activityRoot?.unmount();
    activityContainer = container;
    activityRoot = createRoot(container);
  }
  activityRoot?.render(<QueryClientProvider client={queryClient}><ActivityPage user={user} /></QueryClientProvider>);
}

export function unmountActivity(): void {
  activityRoot?.unmount();
  activityRoot = null;
  activityContainer = null;
}

export async function refreshActivity(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: activityEventsKey }),
    queryClient.invalidateQueries({ queryKey: activityIntegrityKey }),
  ]);
}
