import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { dockerApi, type ContainerAction } from './docker-api';
import { ContainersPage } from './ContainersPage';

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
      <ContainersPage user={user} />
    </QueryClientProvider>,
  );
}

export function unmountContainers(): void {
  containersRoot?.unmount();
  containersRoot = null;
  containersContainer = null;
}

export async function refreshContainers(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['docker'] });
}

function dispatchAfterReactCommit(name: string, detail: Record<string, unknown>): void {
  const dispatch = () => window.dispatchEvent(new CustomEvent(name, { detail }));
  dispatch();
  window.requestAnimationFrame(() => window.requestAnimationFrame(dispatch));
}

export function focusContainer(name: string): void {
  dispatchAfterReactCommit('remotee-react-containers-focus', { name });
}

export function openStack(id: number): void {
  dispatchAfterReactCommit('remotee-react-stack-open', { id });
}

export async function runContainerAction(id: string, action: ContainerAction, name = ''): Promise<boolean> {
  const data = await dockerApi.containerAction(id, action);
  window.RemoteeCommandBridge?.toast?.(data.message || `Đã ${action} container ${name || id.slice(0, 12)}.`, 'success');
  await queryClient.invalidateQueries({ queryKey: ['docker'] });
  return true;
}
