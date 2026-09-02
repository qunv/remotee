import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { profileQueryKey } from './hooks/useProfile';

const ProfilePage = lazy(() => import('./ProfilePage').then((module) => ({ default: module.ProfilePage })));

let profileRoot: Root | null = null;
let profileContainer: HTMLElement | null = null;
let activeProfileId = 0;

export function mountProfile(container: HTMLElement, user: RemoteeUser, profileId: number): void {
  activeProfileId = profileId || user.id;
  if (profileContainer !== container) {
    profileRoot?.unmount();
    profileContainer = container;
    profileRoot = createRoot(container);
  }
  profileRoot?.render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<ScreenChunkFallback />}><ProfilePage user={user} profileId={activeProfileId} /></Suspense>
    </QueryClientProvider>,
  );
}

export function unmountProfile(): void {
  profileRoot?.unmount();
  profileRoot = null;
  profileContainer = null;
  activeProfileId = 0;
}

export async function refreshProfile(): Promise<void> {
  if (!activeProfileId) return;
  await queryClient.invalidateQueries({ queryKey: profileQueryKey(activeProfileId) });
}
