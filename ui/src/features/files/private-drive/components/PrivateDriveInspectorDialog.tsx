import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock3, Download, History, LoaderCircle, Star, Tags } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { formatBytes, formatDate } from '../../files-model';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { privateDriveActionLabel, privateDriveEventActor } from '../private-drive-model';
import { PrivateDriveDialog } from './PrivateDriveDialog';

function toast(message: string, type: 'success' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function PrivateDriveInspectorDialog({ item, canModify, onClose, onEditTags, refreshFiles }: {
  item: FileItem;
  canModify: boolean;
  onClose: () => void;
  onEditTags: () => void;
  refreshFiles: () => Promise<unknown>;
}) {
  const client = useQueryClient();
  const metadata = useQuery({ queryKey: privateDriveKeys.metadata(item.path), queryFn: () => privateDriveApi.metadata(item.path) });
  const invalidate = async () => {
    await Promise.all([client.invalidateQueries({ queryKey: privateDriveKeys.root }), client.invalidateQueries({ queryKey: ['files'] })]);
    await refreshFiles();
  };
  const star = useMutation({
    mutationFn: (value: boolean) => privateDriveApi.updateStar(item.path, value),
    onSuccess: async (result) => { toast(result.starred ? 'Đã đánh dấu sao.' : 'Đã bỏ đánh dấu sao.'); await invalidate(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể cập nhật đánh dấu sao.', 'error'),
  });
  const createVersion = useMutation({
    mutationFn: () => privateDriveApi.createVersion(item.path),
    onSuccess: async () => { toast('Đã lưu phiên bản hiện tại.'); await invalidate(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể tạo phiên bản.', 'error'),
  });
  const restoreVersion = useMutation({
    mutationFn: (versionId: string) => privateDriveApi.restoreVersion(item.path, versionId),
    onSuccess: async () => { toast('Đã khôi phục phiên bản.'); await invalidate(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể khôi phục phiên bản.', 'error'),
  });
  const confirmRestore = async (versionId: string) => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({ title: 'Khôi phục phiên bản', message: 'Khôi phục nội dung về phiên bản đã chọn?', detail: 'Phiên bản hiện tại sẽ được lưu lại trước khi thay thế.', confirmText: 'Khôi phục phiên bản', tone: 'warning' });
    if (confirmed !== false) restoreVersion.mutate(versionId);
  };

  return <PrivateDriveDialog title="Hoạt động & phiên bản" summary={item.path} onClose={onClose} toolbar={!item.directory && canModify ? <button className="button button-primary button-small" type="button" onClick={() => createVersion.mutate()} disabled={createVersion.isPending}><History /> Lưu phiên bản hiện tại</button> : null}>
    {metadata.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang tải metadata…</strong></div> : null}
    {metadata.error ? <div className="private-drive-empty"><strong>Không thể tải thông tin</strong><p>{metadata.error instanceof Error ? metadata.error.message : 'Yêu cầu không thành công.'}</p></div> : null}
    {metadata.data ? <div className="private-drive-inspector">
      <section><header><h4>Metadata cá nhân</h4><div><button className="button button-secondary button-small" type="button" onClick={() => star.mutate(!metadata.data.starred)} disabled={star.isPending}><Star /> {metadata.data.starred ? 'Bỏ sao' : 'Đánh dấu sao'}</button><button className="button button-secondary button-small" type="button" onClick={onEditTags}><Tags /> Tags</button></div></header><div className="private-drive-tag-row">{metadata.data.tags.length ? metadata.data.tags.map((tag) => <span key={tag}>{tag}</span>) : <small>Chưa có tag</small>}</div></section>
      {!item.directory ? <section><header><h4>Phiên bản</h4><small>{metadata.data.versions.length} bản lưu</small></header>{metadata.data.versions.length ? <div className="private-drive-version-list">{[...metadata.data.versions].reverse().map((version) => <article key={version.id}><div><strong>{version.reason || 'Phiên bản'}</strong><small>{formatDate(version.createdAt)} · {version.createdByName || '–'} · {formatBytes(version.size)}</small></div><div><a className="button button-secondary button-small" href={privateDriveApi.versionDownloadUrl(item.path, version.id)}><Download /> Tải bản này</a>{canModify ? <button className="button button-primary button-small" type="button" onClick={() => void confirmRestore(version.id)} disabled={restoreVersion.isPending}>Khôi phục</button> : null}</div></article>)}</div> : <div className="private-drive-empty"><History /><strong>Chưa có phiên bản</strong><p>Lưu phiên bản hiện tại hoặc chỉnh sửa file văn bản để tạo lịch sử.</p></div>}</section> : null}
      <section><header><h4>Hoạt động</h4><small>{metadata.data.events.length} sự kiện gần nhất</small></header>{metadata.data.events.length ? <div className="private-drive-event-list">{metadata.data.events.map((event) => <article key={event.id}><Clock3 /><span>{privateDriveActionLabel(event.action)}</span><div><strong>{privateDriveEventActor(event)}</strong><small>{formatDate(event.at)}</small></div></article>)}</div> : <div className="private-drive-empty"><Clock3 /><strong>Chưa có hoạt động</strong><p>Các thao tác trong Private Drive sẽ được ghi tại đây.</p></div>}</section>
    </div> : null}
  </PrivateDriveDialog>;
}
