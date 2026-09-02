import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';

const DashboardPage = lazy(() => import('./DashboardPage').then((module) => ({ default: module.DashboardPage })));

let dashboardRoot: Root | null = null;
let dashboardContainer: HTMLElement | null = null;

export function mountDashboard(container: HTMLElement, user: RemoteeUser): void {
  if (dashboardContainer !== container) {
    dashboardRoot?.unmount();
    dashboardContainer = container;
    dashboardRoot = createRoot(container);
  }
  dashboardRoot?.render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<ScreenChunkFallback />}><DashboardPage user={user} /></Suspense>
    </QueryClientProvider>,
  );
}

export function unmountDashboard(): void {
  dashboardRoot?.unmount();
  dashboardRoot = null;
  dashboardContainer = null;
}

export async function refreshDashboard(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}
