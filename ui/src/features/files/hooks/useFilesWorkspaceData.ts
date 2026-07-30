import { useDeferredValue, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { RemoteeUser } from '../../../lib/api';
import { filesApi } from '../files-api';
import type { FileViewMode } from '../files-model';

const viewStorageKey = 'remotee-file-view';

export function useFilesWorkspaceData(options: { user: RemoteeUser; volume: string; path: string }) {
  const clientVolume = options.volume === 'client';
  const [view, setViewState] = useState<FileViewMode>(() => window.localStorage.getItem(viewStorageKey) === 'grid' ? 'grid' : 'list');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim());
  const volumesQuery = useQuery({ queryKey: ['files', 'volumes'], queryFn: filesApi.volumes, refetchInterval: 15_000 });
  const listQuery = useInfiniteQuery({
    queryKey: ['files', 'list', options.volume, options.path],
    queryFn: ({ pageParam }) => filesApi.list(options.volume, options.path, pageParam, 250),
    initialPageParam: 0,
    getNextPageParam: (page) => page.hasMore ? page.offset + page.items.length : undefined,
    enabled: !clientVolume,
  });
  const serverSearch = !clientVolume && deferredSearch.length >= 2 && options.volume === 'samba';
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
  const activeVolume = volumes.find((volume) => volume.id === options.volume);
  const canModify = Boolean(listing?.canModify && options.user.role !== 'viewer');
  const canShare = Boolean(listing?.canShare && options.user.role !== 'viewer');
  const root = serverSearch ? `Kết quả cho “${deferredSearch}”` : listing?.root || activeVolume?.label || 'File Workspace';
  const fetching = volumesQuery.isFetching || (!clientVolume && listQuery.isFetching) || searchQuery.isFetching;

  const setView = (next: FileViewMode) => {
    setViewState(next);
    window.localStorage.setItem(viewStorageKey, next);
  };
  const refresh = async () => {
    await Promise.all([volumesQuery.refetch(), !clientVolume ? listQuery.refetch() : Promise.resolve(), serverSearch ? searchQuery.refetch() : Promise.resolve()]);
  };

  return {
    view,
    setView,
    search,
    setSearch,
    serverSearch,
    listing,
    listedItems,
    items,
    volumes,
    canModify,
    canShare,
    root,
    fetching,
    errors: [volumesQuery.error, listQuery.error, searchQuery.error].filter(Boolean),
    loading: !clientVolume && (listQuery.isPending || (serverSearch && searchQuery.isPending)),
    hasMore: !clientVolume && !serverSearch && Boolean(listQuery.hasNextPage),
    loadingMore: listQuery.isFetchingNextPage,
    fetchMore: () => listQuery.fetchNextPage(),
    refresh,
  };
}
