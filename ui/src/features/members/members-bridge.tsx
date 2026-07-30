import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { MembersPage } from './MembersPage';
import { membersQueryKey } from './hooks/useMembers';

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
      <MembersPage user={user} />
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
