import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileUp, LoaderCircle, RotateCcw, Tag } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { formatBytes, formatDate } from '../../files-model';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import type { PrivateDriveFileType, PrivateDriveView } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';
import { PrivateDriveItemList } from './PrivateDriveItemList';

const viewTitles: Record<Exclude<PrivateDriveView, 'files'>, [string, string]> = {
  recent: ['Tệp gần đây', 'Recent files'], starred: ['Đã đánh dấu sao', 'Starred files'], tags: ['Tệp theo thẻ', 'Files by tag'], trash: ['Thùng rác', 'Trash'], requests: ['Yêu cầu upload', 'Upload requests'], duplicates: ['Tệp trùng checksum', 'Duplicate files'], links: ['Link chia sẻ', 'Share links'], search: ['Kết quả tìm kiếm', 'Search results'],
};

function toast(message: string, type: 'success' | 'error' = 'success'): void { window.RemoteeCommandBridge?.toast?.(message, type); }

export function PrivateDriveViewDialog({ view, query, type, onClose, onOpen, onPreview, onInspect, onStar, onTags, onChecksum, onNewRequest, onShareSettings }: {
  view: Exclude<PrivateDriveView, 'files'>;
  query: string;
  type: PrivateDriveFileType;
  onClose: () => void;
  onOpen: (item: FileItem) => void;
  onPreview: (item: FileItem) => void;
  onInspect: (item: FileItem) => void;
  onStar: (item: FileItem) => void;
  onTags: (item: FileItem) => void;
  onChecksum: (item: FileItem) => void;
  onNewRequest: () => void;
  onShareSettings: (token: string) => void;
}) {
  const client = useQueryClient();
  const result = useQuery({ queryKey: privateDriveKeys.view(view, query, type), queryFn: () => view === 'recent' ? privateDriveApi.recent() : view === 'starred' ? privateDriveApi.starred() : view === 'tags' ? privateDriveApi.tags() : view === 'trash' ? privateDriveApi.trash() : view === 'requests' ? privateDriveApi.fileRequests() : view === 'duplicates' ? privateDriveApi.duplicates() : view === 'links' ? privateDriveApi.shareLinks() : privateDriveApi.search(query, type), enabled: view !== 'search' || query.trim().length >= 2 });
  const refresh = async () => { await Promise.all([client.invalidateQueries({ queryKey: privateDriveKeys.root }), client.invalidateQueries({ queryKey: privateDriveKeys.view(view, query, type) }), client.invalidateQueries({ queryKey: ['files'] })]); };
  const restore = useMutation({ mutationFn: (path: string) => privateDriveApi.restoreTrash(path), onSuccess: async () => { toast(fileTx('files.restoredFromTrash', 'Đã khôi phục khỏi thùng rác.', 'Restored from Trash.')); await refresh(); }, onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.restoreFailed', 'Không thể khôi phục.', 'Unable to restore the item.'), 'error') });
  const purge = useMutation({ mutationFn: async (path: string) => { const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({ title: fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently'), message: fileTx('files.permanentDeleteTrashMessage', 'Xoá vĩnh viễn nội dung này khỏi thùng rác?', 'Permanently delete this item from Trash?'), detail: fileTx('common.irreversible', 'Thao tác này không thể hoàn tác.', 'This action cannot be undone.'), confirmText: fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently'), tone: 'danger' }); if (confirmed === false) throw new Error('cancelled'); return privateDriveApi.purgeTrash(path); }, onSuccess: async () => { toast(fileTx('files.permanentlyDeleted', 'Đã xoá vĩnh viễn.', 'Permanently deleted.')); await refresh(); }, onError: (error) => { if (error instanceof Error && error.message === 'cancelled') return; toast(error instanceof Error ? error.message : fileTx('files.deleteFailed', 'Không thể xoá.', 'Unable to delete the item.'), 'error'); } });
  const revoke = useMutation({ mutationFn: (token: string) => privateDriveApi.revokeShare(token), onSuccess: async () => { toast(fileTx('files.shareDisabled', 'Đã tắt link chia sẻ.', 'Share link disabled.')); await refresh(); }, onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.disableShareFailed', 'Không thể tắt link.', 'Unable to disable the link.'), 'error') });
  const cancelRequest = useMutation({ mutationFn: (token: string) => privateDriveApi.cancelFileRequest(token), onSuccess: async () => { toast(fileTx('files.requestCancelled', 'Đã huỷ yêu cầu upload.', 'Upload request cancelled.')); await refresh(); }, onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.cancelRequestFailed', 'Không thể huỷ yêu cầu.', 'Unable to cancel the request.'), 'error') });
  const titlePair = viewTitles[view];
  const title = fileTx(`files.privateView.${view}`, titlePair[0], titlePair[1]);
  const summary = view === 'search' ? fileTx('files.searchSummary', 'Từ khoá “{{query}}” · loại {{type}}', 'Query “{{query}}” · type {{type}}', { query, type }) : fileTx('files.privateViewSummary', 'Dữ liệu được tổng hợp từ Private Drive.', 'Data aggregated from Private Drive.');
  const data = result.data as any;
  const items: FileItem[] = data?.items ?? [];
  const meta = Object.fromEntries(items.map((item: FileItem) => [item.path, { path: item.path, starred: Boolean(item.privateDrive?.starred), tags: item.privateDrive?.tags ?? [], mimeType: item.type ?? '', duplicateCount: Number(item.privateDrive?.duplicateCount ?? 0) }]));

  return <PrivateDriveDialog title={title} summary={summary} onClose={onClose} toolbar={view === 'requests' ? <button className="button button-primary button-small" type="button" onClick={onNewRequest}><FileUp /> {fileTx('files.newRequest', 'Tạo yêu cầu', 'New request')}</button> : null}>
    {result.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('common.loading', 'Đang tải dữ liệu…', 'Loading data…')}</strong></div> : null}
    {result.error ? <div className="private-drive-empty"><strong>{fileTx('files.dataLoadFailed', 'Không thể tải dữ liệu', 'Unable to load data')}</strong><p>{result.error instanceof Error ? result.error.message : fileTx('api.requestFailed', 'Yêu cầu không thành công.', 'The request failed.')}</p></div> : null}
    {data && ['recent', 'starred', 'tags', 'search'].includes(view) ? <PrivateDriveItemList items={items} meta={meta} onOpen={onOpen} onPreview={onPreview} onInspect={onInspect} onStar={onStar} onTags={onTags} onChecksum={onChecksum} /> : null}
    {data && view === 'trash' ? <div className="private-drive-trash-list">{(data.items ?? []).map((entry: any) => <article key={entry.trashPath}><div><strong>{entry.item?.name || entry.originalPath}</strong><small>{fileTx('files.originalPath', 'Đường dẫn cũ: {{path}}', 'Original path: {{path}}', { path: entry.originalPath })} · {formatDate(entry.trashedAt)}</small></div><div><button className="button button-secondary button-small" type="button" onClick={() => restore.mutate(entry.trashPath)}><RotateCcw /> {fileTx('common.restore', 'Khôi phục', 'Restore')}</button><button className="button button-danger button-small" type="button" onClick={() => purge.mutate(entry.trashPath)}>{fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently')}</button></div></article>)}{!data.items?.length ? <Empty /> : null}</div> : null}
    {data && view === 'duplicates' ? <div className="private-drive-duplicate-list">{(data.groups ?? []).map((group: any) => <section key={group.checksum}><header><Copy /><div><strong>{fileTx('files.duplicateGroupCount', '{{count}} tệp trùng', '{{count}} duplicate files', { count: group.items?.length ?? 0 })}</strong><small>{group.checksum}</small></div></header>{(group.items ?? []).map((entry: any) => <article key={entry.path}><span>{entry.path}</span><small>{formatBytes(entry.size)} · {formatDate(entry.modifiedAt)}</small></article>)}</section>)}{!data.groups?.length ? <Empty /> : null}</div> : null}
    {data && view === 'links' ? <div className="private-drive-link-list">{(data.items ?? []).map((link: any) => <article key={link.token}><div><strong>{link.name || link.path}</strong><small>{link.path} · {fileTx('files.downloadCount', '{{count}} lượt tải', '{{count}} downloads', { count: link.downloadCount ?? 0 })}</small></div><div><button className="button button-secondary button-small" type="button" onClick={() => onShareSettings(link.token)}>{fileTx('files.options', 'Tuỳ chọn', 'Options')}</button><button className="button button-danger button-small" type="button" onClick={() => revoke.mutate(link.token)}>{fileTx('files.disable', 'Tắt', 'Disable')}</button></div></article>)}{!data.items?.length ? <Empty /> : null}</div> : null}
    {data && view === 'requests' ? <div className="private-drive-request-list">{(data.items ?? []).map((request: any) => <article key={request.token}><div><strong>{request.title}</strong><small>{request.destinationPath} · {fileTx('files.receivedFileCount', '{{count}} tệp đã nhận', '{{count}} files received', { count: request.receivedFiles ?? 0 })}</small></div><div><a className="button button-secondary button-small" href={`/request/${request.token}`} target="_blank" rel="noopener">{fileTx('common.open', 'Mở', 'Open')}</a><button className="button button-danger button-small" type="button" onClick={() => cancelRequest.mutate(request.token)}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button></div></article>)}{!data.items?.length ? <Empty /> : null}</div> : null}
  </PrivateDriveDialog>;
}

function Empty() { return <div className="private-drive-empty"><Tag /><strong>{fileTx('files.noContent', 'Không có nội dung', 'No content')}</strong></div>; }
