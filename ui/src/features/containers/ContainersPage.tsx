import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, Layers3, RefreshCw, ServerCog } from 'lucide-react';
import { QueryNotice, SegmentedTabs, WorkspaceHeader } from '../../components/ui';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { markScreenReady } from '../shell/screen-ready';
import { ContainerCreateModal } from './ContainerCreateModal';
import { ContainerWorkspace } from './ContainerWorkspace';
import { dockerApi, type DockerImage, type DockerView, type StackHealthFilter } from './docker-api';
import { dockerViewStorageKey } from './docker-ui';
import { ImageModal } from './ImageModal';
import { ImageWorkspace } from './ImageWorkspace';
import { StackDetailModal } from './StackDetailModal';
import { StackEditorModal } from './StackEditorModal';
import { StackWorkspace } from './StackWorkspace';
import { StackScaleSection } from './StackScaleSection';
import './containers.css';

interface StackEditorState { id?: number; discoveredKey?: string }
type ImageModalState = { mode: 'pull' } | { mode: 'tag'; image: DockerImage };

export function ContainersPage({ user }: { user: RemoteeUser }) {
  const { tx } = useStandaloneI18n();
  const [view, setViewState] = useState<DockerView>(() => {
    const saved = window.localStorage.getItem(dockerViewStorageKey);
    return saved === 'containers' || saved === 'images' ? saved : 'stacks';
  });
  const [stackFilter, setStackFilter] = useState<StackHealthFilter>('all');
  const [stackSearch, setStackSearch] = useState('');
  const [containerSearch, setContainerSearch] = useState('');
  const [imageSearch, setImageSearch] = useState('');
  const [stackEditor, setStackEditor] = useState<StackEditorState | null>(null);
  const [stackDetailId, setStackDetailId] = useState<number | null>(null);
  const [containerModalOpen, setContainerModalOpen] = useState(false);
  const [imageModal, setImageModal] = useState<ImageModalState | null>(null);

  const stacksQuery = useQuery({ queryKey: ['docker', 'stacks'], queryFn: dockerApi.stacks, refetchInterval: 10_000 });
  const containersQuery = useQuery({ queryKey: ['docker', 'containers'], queryFn: dockerApi.containers, refetchInterval: 10_000 });
  const imagesQuery = useQuery({ queryKey: ['docker', 'images'], queryFn: dockerApi.images, refetchInterval: 30_000 });

  const setView = (next: DockerView) => { setViewState(next); window.localStorage.setItem(dockerViewStorageKey, next); };
  const refreshAll = async () => { await Promise.all([stacksQuery.refetch(), containersQuery.refetch(), imagesQuery.refetch()]); };

  useEffect(() => {
    const focusContainer = (event: Event) => {
      const name = String((event as CustomEvent<{ name?: string }>).detail?.name ?? '');
      setView('containers'); setContainerSearch(name);
      window.setTimeout(() => document.querySelector<HTMLInputElement>('#container-search')?.focus(), 0);
    };
    const openStack = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
      if (!Number.isFinite(id) || id <= 0) return;
      setView('stacks'); setStackDetailId(id);
    };
    window.addEventListener('remotee-react-containers-focus', focusContainer);
    window.addEventListener('remotee-react-stack-open', openStack);
    const clearReady = markScreenReady('containers');
    return () => {
      clearReady();
      window.removeEventListener('remotee-react-containers-focus', focusContainer);
      window.removeEventListener('remotee-react-stack-open', openStack);
    };
  }, []);

  const modalOpen = Boolean(stackEditor || stackDetailId || containerModalOpen || imageModal);
  useEffect(() => {
    document.body.classList.toggle('react-domain-modal-open', modalOpen);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('#security-reauth-modal')) return;
      if (imageModal) setImageModal(null);
      else if (containerModalOpen) setContainerModalOpen(false);
      else if (stackEditor) setStackEditor(null);
      else if (stackDetailId) setStackDetailId(null);
      else return;
      event.preventDefault(); event.stopImmediatePropagation();
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => { document.body.classList.remove('react-domain-modal-open'); document.removeEventListener('keydown', closeOnEscape, true); };
  }, [containerModalOpen, imageModal, modalOpen, stackDetailId, stackEditor]);

  const mode = useMemo(() => {
    const readOnly = stacksQuery.data?.readOnly || containersQuery.data?.readOnly || imagesQuery.data?.readOnly;
    const canOperate = stacksQuery.data?.canOperate || containersQuery.data?.canOperate || imagesQuery.data?.canOperate;
    return readOnly ? tx('dashboard.readOnly', 'Chỉ đọc', 'Read-only') : canOperate ? tx('dashboard.operational', 'Có thể vận hành', 'Operational') : tx('dashboard.viewOnly', 'Chỉ xem', 'View only');
  }, [containersQuery.data, imagesQuery.data, stacksQuery.data, tx]);
  const fetching = stacksQuery.isFetching || containersQuery.isFetching || imagesQuery.isFetching;
  const errors = [stacksQuery.error, containersQuery.error, imagesQuery.error].filter(Boolean);

  return (
    <section className="docker-workspace-shell react-containers-page" data-react-containers="true" aria-busy={fetching}>
      <WorkspaceHeader className="docker-operations-header" eyebrow={tx('docker.infrastructure', 'HẠ TẦNG', 'INFRASTRUCTURE')} title={tx('docker.header', 'Vận hành Docker', 'Docker operations')} description={tx('docker.headerDetail', 'Theo dõi ứng dụng Compose, container riêng lẻ và image với trạng thái runtime, phiên bản và quyền vận hành rõ ràng.', 'Monitor Compose applications, individual containers, and images with clear runtime state, version, and operating permissions.')} meta={<div id="container-mode" className="mode-label">{mode}</div>} actions={<button className="button button-secondary button-small" type="button" onClick={() => void refreshAll()} disabled={fetching}><RefreshCw className={fetching ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button>} />
      {errors.map((error, index) => <QueryNotice error={error} fallback={tx('docker.loadFailed', 'Không thể tải dữ liệu Docker.', 'Unable to load Docker data.')} key={index} />)}
      <SegmentedTabs className="docker-view-tabs" value={view} onChange={setView} ariaLabel={tx('docker.manageMode', 'Chế độ quản lý Docker', 'Docker management mode')} dataAttribute="data-docker-view" items={[
        { value: 'stacks', label: tx('docker.applications', 'Ứng dụng', 'Applications'), icon: <Layers3 /> },
        { value: 'containers', label: tx('docker.containers', 'Container', 'Containers'), icon: <ServerCog /> },
        { value: 'images', label: tx('docker.images', 'Image', 'Images'), icon: <Boxes /> },
      ]} />
      {view === 'stacks' ? <StackWorkspace data={stacksQuery.data} loading={stacksQuery.isPending} filter={stackFilter} search={stackSearch} onFilter={setStackFilter} onSearch={setStackSearch} onCreate={() => setStackEditor({})} onEdit={(id) => { setStackDetailId(null); setStackEditor({ id }); }} onOpen={setStackDetailId} onRefresh={refreshAll} /> : null}
      {view === 'stacks' ? <StackScaleSection /> : null}
      {view === 'containers' ? <ContainerWorkspace data={containersQuery.data} stacks={stacksQuery.data?.items ?? []} search={containerSearch} onSearch={setContainerSearch} onCreate={() => setContainerModalOpen(true)} onOpenStack={setStackDetailId} onShowStacks={() => setView('stacks')} onRefresh={refreshAll} /> : null}
      {view === 'images' ? <ImageWorkspace data={imagesQuery.data} search={imageSearch} onSearch={setImageSearch} onPull={() => setImageModal({ mode: 'pull' })} onTag={(image) => setImageModal({ mode: 'tag', image })} onRefresh={refreshAll} /> : null}
      <StackEditorModal state={stackEditor} user={user} onClose={() => setStackEditor(null)} onSaved={async (id) => { setStackEditor(null); await refreshAll(); if (id) setStackDetailId(id); }} />
      <StackDetailModal id={stackDetailId} user={user} permissions={stacksQuery.data} onClose={() => setStackDetailId(null)} onEdit={(id) => { setStackDetailId(null); setStackEditor({ id }); }} onDeleted={async () => { setStackDetailId(null); await refreshAll(); }} onRefresh={refreshAll} />
      <ContainerCreateModal open={containerModalOpen} images={imagesQuery.data?.items ?? []} onClose={() => setContainerModalOpen(false)} onSaved={async () => { setContainerModalOpen(false); await refreshAll(); }} />
      <ImageModal state={imageModal} onClose={() => setImageModal(null)} onSaved={async () => { setImageModal(null); await refreshAll(); }} />
    </section>
  );
}
