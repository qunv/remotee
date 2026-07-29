import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { QueryNotice } from '../../components/ui';
import type { RemoteeUser } from '../../lib/api';
import { FileBreadcrumbs } from './components/FileBreadcrumbs';
import { FileBrowser } from './components/FileBrowser';
import { FileInfoModal } from './components/FileInfoModal';
import { FilePreviewModal } from './components/FilePreviewModal';
import { FilesToolbar } from './components/FilesToolbar';
import { LegacyFileWorkflows } from './components/LegacyFileWorkflows';
import { PrivateDriveCommandbar } from './components/PrivateDriveCommandbar';
import { filesApi, type FileItem } from './files-api';
import { normalizeFilePath, parentDirectory, type FileViewMode } from './files-model';
import { useFileNavigation } from './hooks/useFileNavigation';
import './files.css';

const viewStorageKey = 'remotee-file-view';

export function FilesPage({ user }: { user: RemoteeUser }) {
  const navigation = useFileNavigation();
  const [view, setViewState] = useState<FileViewMode>(() => window.localStorage.getItem(viewStorageKey) === 'grid' ? 'grid' : 'list');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim());
  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [infoItem, setInfoItem] = useState<FileItem | null>(null);

  const volumesQuery = useQuery({ queryKey: ['files', 'volumes'], queryFn: filesApi.volumes, refetchInterval: 15_000 });
  const listQuery = useInfiniteQuery({
    queryKey: ['files', 'list', navigation.volume, navigation.path],
    queryFn: ({ pageParam }) => filesApi.list(navigation.volume, navigation.path, pageParam, 250),
    initialPageParam: 0,
    getNextPageParam: (page) => page.hasMore ? page.offset + page.items.length : undefined,
  });
  const serverSearch = deferredSearch.length >= 2 && navigation.volume === 'samba';
  const searchQuery = useQuery({
    queryKey: ['files', 'search', deferredSearch],
    queryFn: () => filesApi.search(deferredSearch),
    enabled: serverSearch,
    staleTime: 10_000,
  });

  const pages = listQuery.data?.pages ?? [];
  const listing = pages[0];
  const listedItems = useMemo(() => pages.flatMap((page) => page.items), [pages]);
  const items = useMemo(() => {
    if (serverSearch) return searchQuery.data?.items ?? [];
    if (!deferredSearch) return listedItems;
    const query = deferredSearch.toLocaleLowerCase();
    return listedItems.filter((item) => `${item.name} ${item.path}`.toLocaleLowerCase().includes(query));
  }, [deferredSearch, listedItems, searchQuery.data, serverSearch]);
  const volumes = volumesQuery.data?.items ?? [];
  const activeVolume = volumes.find((volume) => volume.id === navigation.volume);
  const canModify = Boolean(listing?.canModify && user.role !== 'viewer');
  const canShare = Boolean(listing?.canShare && user.role !== 'viewer');
  const root = serverSearch ? `Kết quả cho “${deferredSearch}”` : listing?.root || activeVolume?.label || 'File Workspace';
  const fetching = volumesQuery.isFetching || listQuery.isFetching || searchQuery.isFetching;

  const setView = (next: FileViewMode) => {
    setViewState(next);
    window.localStorage.setItem(viewStorageKey, next);
  };

  const refresh = async () => {
    await Promise.all([volumesQuery.refetch(), listQuery.refetch(), serverSearch ? searchQuery.refetch() : Promise.resolve()]);
  };

  useEffect(() => {
    if (!listing) return;
    window.RemoteeCommandBridge?.syncFilesState?.({
      items: listedItems,
      volumes,
      path: navigation.path,
      volumeId: navigation.volume,
      volumeKind: listing.volumeKind,
      root: listing.root,
      canModify,
      canShare,
      hasMore: Boolean(listQuery.hasNextPage),
      nextOffset: listedItems.length,
      view,
    });
  }, [canModify, canShare, listQuery.hasNextPage, listedItems, listing, navigation.path, navigation.volume, view, volumes]);

  useEffect(() => {
    const navigate = (event: Event) => {
      const detail = (event as CustomEvent<{ volume?: string; path?: string; highlight?: string }>).detail ?? {};
      const volume = detail.volume || navigation.volume;
      const path = normalizeFilePath(detail.path || '');
      if (volume === navigation.volume) navigation.open(path);
      else navigation.selectVolume(volume);
      if (detail.highlight) window.setTimeout(() => document.querySelector(`[data-file-item-path="${CSS.escape(detail.highlight)}"]`)?.scrollIntoView({ block: 'center' }), 250);
    };
    window.addEventListener('remotee-react-files-navigate', navigate);
    return () => window.removeEventListener('remotee-react-files-navigate', navigate);
  }, [navigation]);

  const modalOpen = Boolean(previewItem || infoItem);
  useEffect(() => {
    document.body.classList.toggle('react-domain-modal-open', modalOpen);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !modalOpen) return;
      if (!document.querySelector('#security-reauth-modal')?.classList.contains('hidden')) return;
      const legacyModal = document.querySelector('#file-workflow-modal-host:not(.hidden), #file-viewer-modal-host:not(.hidden)');
      if (legacyModal) return;
      setPreviewItem(null);
      setInfoItem(null);
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.body.classList.remove('react-domain-modal-open');
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [modalOpen]);

  const openItem = (item: FileItem) => {
    if (serverSearch) {
      if (item.directory) navigation.open(item.path);
      else navigation.open(parentDirectory(item.path));
      setSearch('');
      return;
    }
    navigation.open(item.path);
  };

  return <section className="storage-workspace react-files-page" data-react-files="true" aria-busy={fetching}>
    <FilesToolbar
      root={root}
      count={items.length}
      hasMore={Boolean(listQuery.hasNextPage)}
      mode={canModify ? 'Quản lý' : 'Chỉ xem và tải xuống'}
      volume={navigation.volume}
      volumes={volumes}
      view={view}
      search={search}
      canModify={canModify}
      canShare={canShare}
      path={navigation.path}
      fetching={fetching}
      onVolume={navigation.selectVolume}
      onView={setView}
      onSearch={setSearch}
      onUp={navigation.up}
      onRefresh={() => void refresh()}
    />

    <PrivateDriveCommandbar />
    <div className="files-workspace">
      <LegacyFileWorkflows />
      {!serverSearch ? <FileBreadcrumbs root={listing?.root || root} path={navigation.path} onOpen={navigation.open} /> : null}
      {[volumesQuery.error, listQuery.error, searchQuery.error].filter(Boolean).map((error, index) => <QueryNotice error={error} fallback="Không thể tải File Workspace." key={index} />)}
      <FileBrowser
        items={items}
        volume={navigation.volume}
        view={view}
        canModify={canModify}
        canShare={canShare}
        loading={listQuery.isPending || (serverSearch && searchQuery.isPending)}
        hasMore={!serverSearch && Boolean(listQuery.hasNextPage)}
        loadingMore={listQuery.isFetchingNextPage}
        onOpen={(path) => openItem({ name: path.split('/').at(-1) || path, path, directory: true, size: 0, modifiedAt: '' })}
        onPreview={setPreviewItem}
        onInfo={setInfoItem}
        onMore={() => void listQuery.fetchNextPage()}
      />
    </div>

    <FileInfoModal item={infoItem} volume={navigation.volume} onClose={() => setInfoItem(null)} />
    <FilePreviewModal item={previewItem} volume={navigation.volume} canModify={canModify} onClose={() => setPreviewItem(null)} />
  </section>;
}
