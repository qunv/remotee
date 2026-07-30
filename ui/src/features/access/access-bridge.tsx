import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { AccessPage } from './AccessPage';
import { accessSitesKey, accessUsersKey } from './hooks/useAccessControl';

let accessRoot: Root | null = null;
let accessContainer: HTMLElement | null = null;

export function mountAccess(container: HTMLElement, user: RemoteeUser): void {
  if (accessContainer !== container) {
    accessRoot?.unmount();
    accessContainer = container;
    accessRoot = createRoot(container);
  }
  accessRoot?.render(<QueryClientProvider client={queryClient}><AccessPage user={user} /></QueryClientProvider>);
}

export function unmountAccess(): void {
  accessRoot?.unmount();
  accessRoot = null;
  accessContainer = null;
}

export async function refreshAccess(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: accessUsersKey }),
    queryClient.invalidateQueries({ queryKey: accessSitesKey }),
  ]);
}
