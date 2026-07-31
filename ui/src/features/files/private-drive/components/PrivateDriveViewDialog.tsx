import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileUp, LoaderCircle, Search, Tags, Trash2 } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { formatBytes, formatDate } from '../../files-model';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import type { PrivateDriveFileType, PrivateDriveOverlay, PrivateDriveView } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';
import { PrivateDriveItemList } from './PrivateDriveItemList';

const titles: Record<Exclude<PrivateDriveView, 'files'>, { title: [string, string]; summary: [string, string] }> = {
  search: {
    title: ['Tìm kiếm toàn bộ Drive', 'Search all of Drive'],
    summary: ['Kết quả được lấy từ chỉ mục Private Drive.', 'Results are loaded from the Private Drive index.'],
  },
  recent: {
    title: ['Tệp gần đây', 'Recent files'],
    summary: ['Các nội dung bạn vừa xem, tải, chỉnh sửa, upload hoặc chia sẻ.', 'Files you recently viewed, downloaded, edited, uploaded, or shared.'],
  },
  starred: {
    title: ['Đã đánh dấu sao', 'Starred files'],
    summary: ['Các tệp và thư mục quan trọng của bạn.', 'Your important files and folders.'],
  },
  tags: {
    title: ['Tệp theo thẻ', 'Files by tag'],
    summary: ['Duyệt tệp theo thẻ được gắn trong Private Drive.', 'Browse files by their Private Drive tags.'],
  },
  trash: {
    title: ['Thùng rác', 'Trash'],
    summary: ['Khôi phục nội dung đã xoá hoặc xoá vĩnh viễn.', 'Restore deleted content or remove it permanently.'],
  },
  requests: {
    title: ['Yêu cầu tệp', 'File requests'],
    summary: ['Quản lý các link nhận tệp vào Private Drive.', 'Manage links that receive files into Private Drive.'],
  },
  duplicates: {
    title: ['Tệp trùng', 'Duplicate files'],
    summary: ['Các nhóm tệp có nội dung SHA-256 giống nhau.', 'Groups of files with matching SHA-256 content.'],
  },
};

type ViewOverlay = Extract<NonNullable<PrivateDriveOverlay>, { kind: 'view' }>;

function toast(message: string, type: 'success' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function PrivateDriveViewDialog({ overlay, onClose, onOpenItem, onTag, onNewRequest, refreshFiles }: {
  overlay: ViewOverlay;
  onClose: () => void;
  onOpenItem: (item: FileItem) => void;
  onTag: (tag: string) => void;
  onNewRequest: () => void;
  refreshFiles: () => Promise<unknown>;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState(overlay.query ?? '');
  const [type, setType] = useState<PrivateDriveFileType>(overlay.type ?? 'all');
  const [searchInput, setSearchInput] = useState(overlay.query ?? '');
  const view = overlay.view;
  const searchInputKey = { query: search, type, tag: overlay.tag, starred: view === 'starred' };

  const searchQuery = useQuery({
    queryKey: privateDriveKeys.search(searchInputKey),
    queryFn: ({ signal }) => privateDriveApi.search({ ...searchInputKey, signal }),
    enabled: view === 'search' || view === 'starred',
  });
  const recentQuery = useQuery({ queryKey: privateDriveKeys.recent(), queryFn: privateDriveApi.recent, enabled: view === 'recent' });
  const tagsQuery = useQuery({ queryKey: privateDriveKeys.tags(), queryFn: privateDriveApi.tags, enabled: view === 'tags' });
  const trashQuery = useQuery({ queryKey: privateDriveKeys.trash(), queryFn: privateDriveApi.trash, enabled: view === 'trash' });
  const duplicatesQuery = useQuery({ queryKey: privateDriveKeys.duplicates(), queryFn: privateDriveApi.duplicates, enabled: view === 'duplicates' });
  const requestsQuery = useQuery({ queryKey: privateDriveKeys.requests(), queryFn: privateDriveApi.fileRequests, enabled: view === 'requests' });
  const activeQuery = [searchQuery, recentQuery, tagsQuery, trashQuery, duplicatesQuery, requestsQuery]
    .find((item) => item.isEnabled && (item.isPending || item.isFetching || item.error));

  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: privateDriveKeys.root }),
      client.invalidateQueries({ queryKey: ['files'] }),
    ]);
    await refreshFiles();
  };

  const restoreTrash = useMutation({
    mutationFn: (id: string) => privateDriveApi.restoreTrash(id),
    onSuccess: async () => {
      toast(fileTx('files.restoredFromTrash', 'Đã khôi phục tệp.', 'File restored.'));
      await invalidate();
    },
    onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.restoreFailed', 'Không thể khôi phục tệp.', 'Unable to restore the file.'), 'error'),
  });
  const purgeTrash = useMutation({
    mutationFn: (id?: string) => privateDriveApi.purgeTrash(id),
    onSuccess: async () => {
      toast(fileTx('files.permanentlyDeleted', 'Đã xoá vĩnh viễn.', 'Permanently deleted.'));
      await invalidate();
    },
    onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.deleteFailed', 'Không thể xoá nội dung.', 'Unable to delete the content.'), 'error'),
  });
  const deactivateRequest = useMutation({
    mutationFn: privateDriveApi.deactivateFileRequest,
    onSuccess: async () => {
      toast(fileTx('files.requestDisabled', 'Đã tắt yêu cầu tệp.', 'File request disabled.'));
      await client.invalidateQueries({ queryKey: privateDriveKeys.requests() });
    },
    onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.disableRequestFailed', 'Không thể tắt yêu cầu tệp.', 'Unable to disable the file request.'), 'error'),
  });

  const confirmPurge = async (id?: string) => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({
      title: id ? fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently') : fileTx('files.emptyTrash', 'Dọn sạch thùng rác', 'Empty Trash'),
      message: id
        ? fileTx('files.permanentDeleteTrashMessage', 'Nội dung này sẽ bị xoá vĩnh viễn khỏi thùng rác.', 'This content will be permanently deleted from Trash.')
        : fileTx('files.emptyTrashMessage', 'Xoá vĩnh viễn toàn bộ nội dung trong thùng rác?', 'Permanently delete everything in Trash?'),
      detail: fileTx('common.irreversible', 'Hành động không thể hoàn tác.', 'This action cannot be undone.'),
      confirmText: id ? fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently') : fileTx('files.emptyTrash', 'Dọn sạch', 'Empty Trash'),
      tone: 'danger',
    });
    if (confirmed !== false) purgeTrash.mutate(id);
  };
  const confirmDeactivate = async (token: string) => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({
      title: fileTx('files.disableRequest', 'Tắt yêu cầu tệp', 'Disable file request'),
      message: fileTx('files.disableRequestMessage', 'Link nhận tệp này sẽ ngừng hoạt động ngay lập tức.', 'This upload link will stop working immediately.'),
      confirmText: fileTx('files.disableRequest', 'Tắt yêu cầu', 'Disable request'),
      tone: 'danger',
    });
    if (confirmed !== false) deactivateRequest.mutate(token);
  };

  const config = titles[view];
  const title = fileTx(`files.privateView.${view}.title`, config.title[0], config.title[1]);
  const summary = fileTx(`files.privateView.${view}.summary`, config.summary[0], config.summary[1]);
  const toolbar = view === 'search' ? <form className="private-drive-modal-search" onSubmit={(event) => { event.preventDefault(); setSearch(searchInput.trim()); }}>
    <Search aria-hidden="true" />
    <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} type="search" placeholder={fileTx('files.searchByNamePath', 'Tìm theo tên hoặc đường dẫn', 'Search by name or path')} />
    <select value={type} onChange={(event) => setType(event.target.value as PrivateDriveFileType)} aria-label={fileTx('files.fileType', 'Loại tệp', 'File type')}>
      <option value="all">{fileTx('files.allTypes', 'Mọi loại', 'All types')}</option>
      <option value="folder">{fileTx('files.typeFolder', 'Thư mục', 'Folder')}</option>
      <option value="image">{fileTx('files.typeImage', 'Ảnh', 'Images')}</option>
      <option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option>
      <option value="spreadsheet">{fileTx('files.typeSpreadsheet', 'Bảng tính', 'Spreadsheet')}</option>
      <option value="presentation">{fileTx('files.typePresentation', 'Trình chiếu', 'Presentation')}</option>
      <option value="archive">{fileTx('files.typeArchive', 'Tệp nén', 'Archive')}</option>
    </select>
    <button className="button button-primary button-small" type="submit">{fileTx('common.search', 'Tìm', 'Search')}</button>
  </form> : view === 'requests' ? <button className="button button-primary button-small" type="button" onClick={onNewRequest}><FileUp /> {fileTx('files.newRequest', 'Tạo yêu cầu', 'New request')}</button> : null;
  const footer = view === 'trash' ? <>
    <button className="button button-danger" type="button" onClick={() => void confirmPurge()} disabled={purgeTrash.isPending}>{fileTx('files.emptyTrash', 'Dọn sạch thùng rác', 'Empty Trash')}</button>
    <button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.close', 'Đóng', 'Close')}</button>
  </> : undefined;

  return <PrivateDriveDialog title={title} summary={summary} toolbar={toolbar} footer={footer} className="react-private-drive-view-dialog" onClose={onClose}>
    <div data-private-drive-view-content={view}>
      {activeQuery?.isPending || activeQuery?.isFetching ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('common.loading', 'Đang tải dữ liệu…', 'Loading data…')}</strong></div> : null}
      {activeQuery?.error ? <div className="private-drive-empty"><strong>{fileTx('files.dataLoadFailed', 'Không thể tải dữ liệu', 'Unable to load data')}</strong><p>{activeQuery.error instanceof Error ? activeQuery.error.message : fileTx('api.requestFailed', 'Yêu cầu không thành công.', 'The request failed.')}</p></div> : null}

      {(view === 'search' || view === 'starred') && searchQuery.data ? <>
        {['pending', 'indexing'].includes(searchQuery.data.indexStatus) ? <div className="private-drive-index-note"><LoaderCircle className="is-spinning" /><div><strong>{fileTx('files.indexingSearch', 'Đang xây dựng chỉ mục tìm kiếm', 'Building the search index')}</strong><p>{fileTx('files.indexedEntryCount', '{{count}} mục đã được lập chỉ mục.', '{{count}} entries indexed.', { count: searchQuery.data.indexedEntries ?? 0 })}</p></div></div> : null}
        <PrivateDriveItemList items={searchQuery.data.items} onOpen={onOpenItem} emptyTitle={fileTx('files.noMatchingItems', 'Không tìm thấy nội dung', 'No matching content')} emptyMessage={fileTx('files.tryAnotherFilter', 'Thử đổi từ khoá, loại tệp hoặc thẻ.', 'Try another query, file type, or tag.')} />
      </> : null}

      {view === 'recent' && recentQuery.data ? <PrivateDriveItemList items={recentQuery.data.items} onOpen={onOpenItem} emptyTitle={fileTx('files.noRecentActivity', 'Chưa có hoạt động gần đây', 'No recent activity')} emptyMessage={fileTx('files.noRecentActivityDetail', 'Mở hoặc chỉnh sửa một tệp để nội dung xuất hiện tại đây.', 'Open or edit a file for it to appear here.')} /> : null}

      {view === 'tags' && tagsQuery.data ? tagsQuery.data.items.length ? <div className="private-drive-tag-cloud">{tagsQuery.data.items.map((tag) => <button type="button" onClick={() => onTag(tag.name)} key={tag.name}><Tags /><span>{tag.name}</span><b>{tag.count}</b></button>)}</div> : <div className="private-drive-empty"><Tags /><strong>{fileTx('files.noTags', 'Chưa có thẻ', 'No tags yet')}</strong><p>{fileTx('files.noTagsDetail', 'Mở menu của tệp để gắn thẻ.', 'Open a file menu to add tags.')}</p></div> : null}

      {view === 'trash' && trashQuery.data ? trashQuery.data.items.length ? <div className="private-drive-result-list">{trashQuery.data.items.map((item) => <article className="private-drive-item-card" key={item.id}><div className="private-drive-item-main"><Trash2 /><span><strong>{item.name}</strong><small>{item.originalPath}</small></span></div><div className="private-drive-item-meta"><span>{fileTx('files.deletedBy', 'Xoá bởi {{name}}', 'Deleted by {{name}}', { name: item.deletedByName || '–' })}</span><span>{formatDate(item.deletedAt)}</span><span>{formatBytes(item.size)}</span><button className="button button-primary button-small" type="button" onClick={() => restoreTrash.mutate(item.id)} disabled={restoreTrash.isPending}>{fileTx('common.restore', 'Khôi phục', 'Restore')}</button><button className="button button-danger button-small" type="button" onClick={() => void confirmPurge(item.id)} disabled={purgeTrash.isPending}>{fileTx('files.deletePermanently', 'Xoá vĩnh viễn', 'Delete permanently')}</button></div></article>)}</div> : <div className="private-drive-empty"><Trash2 /><strong>{fileTx('files.trashEmpty', 'Thùng rác đang trống', 'Trash is empty')}</strong><p>{fileTx('files.trashEmptyDetail', 'Tệp bị xoá từ File Workspace sẽ xuất hiện tại đây.', 'Files deleted from File Workspace will appear here.')}</p></div> : null}

      {view === 'duplicates' && duplicatesQuery.data ? duplicatesQuery.data.groups.length ? <div className="private-drive-duplicate-list">{duplicatesQuery.data.groups.map((group) => <section className="private-drive-duplicate-group" key={group.checksum}><header><div><strong>{fileTx('files.duplicateGroupCount', '{{count}} bản giống nhau', '{{count}} identical copies', { count: group.items.length })}</strong><small>{fileTx('files.duplicateSpace', '{{size}} mỗi tệp · có thể giải phóng {{wasted}}', '{{size}} each · {{wasted}} can be reclaimed', { size: formatBytes(group.size), wasted: formatBytes(group.wastedBytes) })}</small></div><code title={group.checksum}>{group.checksum.slice(0, 18)}…</code></header>{group.items.map((item) => <button type="button" onClick={() => onOpenItem({ ...item, directory: false, size: group.size, modifiedAt: '' })} key={item.path}><Copy /><span>{item.name}</span><small>{item.path}</small></button>)}</section>)}</div> : <div className="private-drive-empty"><Copy /><strong>{fileTx('files.noDuplicates', 'Không phát hiện tệp trùng', 'No duplicate files detected')}</strong><p>{fileTx('files.noDuplicatesDetail', 'Không có nhóm tệp cùng nội dung trong phạm vi đã quét.', 'No matching-content file groups were found in the scanned scope.')}</p></div> : null}

      {view === 'requests' && requestsQuery.data ? requestsQuery.data.items.length ? <div className="private-drive-request-list">{requestsQuery.data.items.map((item) => <article key={item.token}><div><span className={`state-pill ${item.active ? 'active-pill' : 'inactive-pill'}`}>{item.active ? fileTx('common.active', 'Đang hoạt động', 'Active') : fileTx('common.inactive', 'Đã tắt', 'Inactive')}</span><h4>{item.title}</h4><p>{item.description || item.destinationPath || fileTx('files.rootFolder', 'Thư mục gốc', 'Root folder')}</p></div><dl><div><dt>{fileTx('files.submissions', 'Lượt gửi', 'Submissions')}</dt><dd>{item.submissionCount}</dd></div><div><dt>{fileTx('files.receivedData', 'Dữ liệu nhận', 'Data received')}</dt><dd>{formatBytes(item.receivedBytes)}</dd></div><div><dt>{fileTx('files.folder', 'Thư mục', 'Folder')}</dt><dd>{item.destinationPath || fileTx('files.rootFolder', 'Thư mục gốc', 'Root folder')}</dd></div></dl><div className="private-drive-request-actions"><button className="button button-secondary button-small" type="button" onClick={() => void navigator.clipboard.writeText(new URL(`/request/${item.token}`, location.origin).toString())}>{fileTx('common.copyLink', 'Sao chép link', 'Copy link')}</button><a className="button button-secondary button-small" href={`/request/${item.token}`} target="_blank" rel="noopener">{fileTx('common.open', 'Mở link', 'Open link')}</a>{item.active ? <button className="button button-danger button-small" type="button" onClick={() => void confirmDeactivate(item.token)} disabled={deactivateRequest.isPending}>{fileTx('common.disable', 'Tắt', 'Disable')}</button> : null}</div></article>)}</div> : <div className="private-drive-empty"><FileUp /><strong>{fileTx('files.noRequests', 'Chưa có yêu cầu tệp', 'No file requests yet')}</strong><p>{fileTx('files.noRequestsDetail', 'Tạo yêu cầu đầu tiên để nhận tệp từ người ngoài.', 'Create your first request to receive files from external senders.')}</p></div> : null}
    </div>
  </PrivateDriveDialog>;
}
