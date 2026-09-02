import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { dispatchWhenScreenReady, markScreenNotReady } from '../shell/screen-ready';
import { dockerApi, type ContainerAction } from './docker-api';

const ContainersPage = lazy(() => import('./ContainersPage').then((module) => ({ default: module.ContainersPage })));

let containersRoot: Root | null = null;
let containersContainer: HTMLElement | null = null;

export function mountContainers(container: HTMLElement, user: RemoteeUser): void {
  if (containersContainer !== container) {
    containersRoot?.unmount();
    containersContainer = container;
    containersRoot = createRoot(container);
  }
  containersRoot?.render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<ScreenChunkFallback />}><ContainersPage user={user} /></Suspense>
    </QueryClientProvider>,
  );
}

export function unmountContainers(): void {
  markScreenNotReady('containers');
  containersRoot?.unmount();
  containersRoot = null;
  containersContainer = null;
}

export async function refreshContainers(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['docker'] });
}

export function focusContainer(name: string): void {
  dispatchWhenScreenReady('containers', 'remotee-react-containers-focus', { name });
}

export function openStack(id: number): void {
  dispatchWhenScreenReady('containers', 'remotee-react-stack-open', { id });
}

export async function runContainerAction(id: string, action: ContainerAction, name = ''): Promise<boolean> {
  const data = await dockerApi.containerAction(id, action);
  window.RemoteeCommandBridge?.toast?.(data.message || `Đã ${action} container ${name || id.slice(0, 12)}.`, 'success');
  await queryClient.invalidateQueries({ queryKey: ['docker'] });
  return true;
}
