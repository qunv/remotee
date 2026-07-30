import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { SettingsPage } from './SettingsPage';
import { settingsQueryKey } from './hooks/useSettings';

let settingsRoot: Root | null = null;
let settingsContainer: HTMLElement | null = null;

export function mountSettings(container: HTMLElement, user: RemoteeUser): void {
  if (settingsContainer !== container) {
    settingsRoot?.unmount();
    settingsContainer = container;
    settingsRoot = createRoot(container);
  }
  settingsRoot?.render(<QueryClientProvider client={queryClient}><SettingsPage user={user} /></QueryClientProvider>);
}

export function unmountSettings(): void {
  settingsRoot?.unmount();
  settingsRoot = null;
  settingsContainer = null;
}

export async function refreshSettings(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: settingsQueryKey });
}
