import { useEffect } from 'react';
import type { FileItem, StorageVolume } from '../files-api';
import { filesApi } from '../files-api';
import { normalizeFilePath, previewKind, type FileViewMode } from '../files-model';

interface NavigationBridge {
  volume: string;
  path: string;
  open: (path: string) => void;
  selectVolume: (volume: string) => void;
}

export function useFilesBridge({ navigation, listing, items, volumes, canModify, canShare, hasMore, view, onPreview, onInfo, resolveItem }: {
  navigation: NavigationBridge;
  listing?: { volumeKind: string; root: string };
  items: FileItem[];
  volumes: StorageVolume[];
  canModify: boolean;
  canShare: boolean;
  hasMore: boolean;
  view: FileViewMode;
  onPreview: (item: FileItem) => void;
  onInfo: (item: FileItem) => void;
  resolveItem?: (path: string) => Promise<FileItem>;
}) {
  const { volume, path, open, selectVolume } = navigation;
  useEffect(() => {
    if (!listing) return;
    window.RemoteeCommandBridge?.syncFilesState?.({
      items,
      volumes,
      path,
      volumeId: volume,
      volumeKind: listing.volumeKind,
      root: listing.root,
      canModify,
      canShare,
      hasMore,
      nextOffset: items.length,
      view,
    });
  }, [canModify, canShare, hasMore, items, listing, path, view, volume, volumes]);

  useEffect(() => {
    const navigate = (event: Event) => {
      const detail = (event as CustomEvent<{ volume?: string; path?: string; highlight?: string }>).detail ?? {};
      const nextVolume = detail.volume || volume;
      const nextPath = normalizeFilePath(detail.path || '');
      if (nextVolume === volume) open(nextPath);
      else selectVolume(nextVolume);
      if (detail.highlight) {
        window.setTimeout(() => document.querySelector(`[data-file-item-path="${CSS.escape(detail.highlight!)}"]`)?.scrollIntoView({ block: 'center' }), 250);
      }
    };
    const preview = (event: Event) => {
      const detail = (event as CustomEvent<{ volume?: string; path?: string }>).detail ?? {};
      const nextVolume = detail.volume || volume;
      const nextPath = normalizeFilePath(detail.path || '');
      if (!nextPath) return;
      const itemRequest = nextVolume === volume && resolveItem
        ? resolveItem(nextPath)
        : filesApi.info(nextVolume, nextPath).then((result) => result.item);
      void itemRequest.then((item) => {
        if (previewKind(item)) onPreview(item);
        else onInfo(item);
      }).catch((error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể mở tệp.', 'error'));
    };
    window.addEventListener('remotee-react-files-navigate', navigate);
    window.addEventListener('remotee-react-files-preview', preview);
    return () => {
      window.removeEventListener('remotee-react-files-navigate', navigate);
      window.removeEventListener('remotee-react-files-preview', preview);
    };
  }, [onInfo, onPreview, open, resolveItem, selectVolume, volume]);
}
