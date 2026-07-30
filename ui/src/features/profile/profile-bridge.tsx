import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ProfilePage } from './ProfilePage';
import { profileQueryKey } from './hooks/useProfile';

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
      <ProfilePage user={user} profileId={activeProfileId} />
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
