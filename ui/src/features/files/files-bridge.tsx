import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { FilesPage } from './FilesPage';
import type { FileItem } from './files-api';

let filesRoot: Root | null = null;
let filesContainer: HTMLElement | null = null;

function dispatchAfterCommit(name: string, detail: Record<string, unknown> = {}): void {
  const dispatch = () => window.dispatchEvent(new CustomEvent(name, { detail }));
  dispatch();
  window.requestAnimationFrame(() => window.requestAnimationFrame(dispatch));
}

export function mountFiles(container: HTMLElement, user: RemoteeUser): void {
  if (filesContainer !== container) {
    filesRoot?.unmount();
    filesContainer = container;
    filesRoot = createRoot(container);
  }
  filesRoot?.render(<QueryClientProvider client={queryClient}><FilesPage user={user} /></QueryClientProvider>);
}

export function unmountFiles(): void {
  filesRoot?.unmount();
  filesRoot = null;
  filesContainer = null;
}

export async function refreshFiles(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['files'] });
}

export function navigateFiles(volume: string, path: string, highlight = ''): void {
  dispatchAfterCommit('remotee-react-files-navigate', { volume, path, highlight });
}

export function previewFile(volume: string, path: string): void {
  dispatchAfterCommit('remotee-react-files-preview', { volume, path });
}

export function shareFile(item: FileItem): void {
  dispatchAfterCommit('remotee-react-files-share', { item });
}
