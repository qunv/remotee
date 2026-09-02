import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { securityKeys } from './hooks/useSecurityCenter';

const SecurityPage = lazy(() => import('./SecurityPage').then((module) => ({ default: module.SecurityPage })));

let securityRoot: Root | null = null;
let securityContainer: HTMLElement | null = null;

export function mountSecurity(container: HTMLElement, user: RemoteeUser): void {
  if (securityContainer !== container) {
    securityRoot?.unmount();
    securityContainer = container;
    securityRoot = createRoot(container);
  }
  securityRoot?.render(<QueryClientProvider client={queryClient}><Suspense fallback={<ScreenChunkFallback />}><SecurityPage user={user} /></Suspense></QueryClientProvider>);
}

export function unmountSecurity(): void {
  securityRoot?.unmount();
  securityRoot = null;
  securityContainer = null;
}

export async function refreshSecurity(): Promise<void> {
  await Promise.all(Object.values(securityKeys).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
