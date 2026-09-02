import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { dispatchWhenScreenReady, markScreenNotReady } from '../shell/screen-ready';
import type { FileItem } from './files-api';

const FilesPage = lazy(() => import('./FilesPage').then((module) => ({ default: module.FilesPage })));

let filesRoot: Root | null = null;
let filesContainer: HTMLElement | null = null;

export function mountFiles(container: HTMLElement, user: RemoteeUser): void {
  if (filesContainer !== container) {
    filesRoot?.unmount();
    filesContainer = container;
    filesRoot = createRoot(container);
  }
  filesRoot?.render(<QueryClientProvider client={queryClient}><Suspense fallback={<ScreenChunkFallback />}><FilesPage user={user} /></Suspense></QueryClientProvider>);
}

export function unmountFiles(): void {
  markScreenNotReady('files');
  filesRoot?.unmount();
  filesRoot = null;
  filesContainer = null;
}

export async function refreshFiles(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['files'] });
}

export function navigateFiles(volume: string, path: string, highlight = ''): void {
  dispatchWhenScreenReady('files', 'remotee-react-files-navigate', { volume, path, highlight });
}

export function previewFile(volume: string, path: string): void {
  dispatchWhenScreenReady('files', 'remotee-react-files-preview', { volume, path });
}

export function shareFile(item: FileItem): void {
  dispatchWhenScreenReady('files', 'remotee-react-files-share', { item });
}
