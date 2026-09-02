import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { membersQueryKey } from './hooks/useMembers';

const MembersPage = lazy(() => import('./MembersPage').then((module) => ({ default: module.MembersPage })));

let membersRoot: Root | null = null;
let membersContainer: HTMLElement | null = null;

export function mountMembers(container: HTMLElement, user: RemoteeUser): void {
  if (membersContainer !== container) {
    membersRoot?.unmount();
    membersContainer = container;
    membersRoot = createRoot(container);
  }
  membersRoot?.render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<ScreenChunkFallback />}><MembersPage user={user} /></Suspense>
    </QueryClientProvider>,
  );
}

export function unmountMembers(): void {
  membersRoot?.unmount();
  membersRoot = null;
  membersContainer = null;
}

export async function refreshMembers(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: membersQueryKey });
}
