import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { SecurityPage } from './SecurityPage';
import { securityKeys } from './hooks/useSecurityCenter';

let securityRoot: Root | null = null;
let securityContainer: HTMLElement | null = null;

export function mountSecurity(container: HTMLElement, user: RemoteeUser): void {
  if (securityContainer !== container) {
    securityRoot?.unmount();
    securityContainer = container;
    securityRoot = createRoot(container);
  }
  securityRoot?.render(<QueryClientProvider client={queryClient}><SecurityPage user={user} /></QueryClientProvider>);
}

export function unmountSecurity(): void {
  securityRoot?.unmount();
  securityRoot = null;
  securityContainer = null;
}

export async function refreshSecurity(): Promise<void> {
  await Promise.all(Object.values(securityKeys).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
