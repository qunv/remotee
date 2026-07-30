import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileUp, LoaderCircle, Search, Tags, Trash2 } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { formatBytes, formatDate } from '../../files-model';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import type { PrivateDriveFileType, PrivateDriveOverlay, PrivateDriveView } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';
import { PrivateDriveItemList } from './PrivateDriveItemList';

const titles: Record<Exclude<PrivateDriveView, 'files'>, { title: string; summary: string }> = {
  search: { title: 'Tìm kiếm toàn bộ Drive', summary: 'Kết quả được lấy từ chỉ mục PostgreSQL, không quét lại toàn bộ ổ đĩa.' },
  recent: { title: 'File gần đây', summary: 'Các nội dung bạn vừa xem, tải, chỉnh sửa, upload hoặc chia sẻ.' },
  starred: { title: 'Đã đánh dấu sao', summary: 'Các file và thư mục quan trọng của bạn.' },
  tags: { title: 'Tags', summary: 'Duyệt file theo nhãn được gắn trong Private Drive.' },
  trash: { title: 'Thùng rác', summary: 'File đã xoá được giữ lại để khôi phục hoặc xoá vĩnh viễn.' },
  requests: { title: 'File Request', summary: 'Tạo link để người ngoài upload vào một thư mục nhưng không xem được file khác.' },
  duplicates: { title: 'Phát hiện file trùng', summary: 'Private Drive so sánh kích thước rồi xác minh bằng SHA-256.' },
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
  const searchQuery = useQuery({
    queryKey: privateDriveKeys.search({ query: search, type, tag: overlay.tag, starred: view === 'starred' }),
    queryFn: ({ signal }) => privateDriveApi.search({ query: search, type, tag: overlay.tag, starred: view === 'starred', signal }),
    enabled: view === 'search' || view === 'starred',
  });
  const recentQuery = useQuery({ queryKey: privateDriveKeys.recent(), queryFn: privateDriveApi.recent, enabled: view === 'recent' });
  const tagsQuery = useQuery({ queryKey: privateDriveKeys.tags(), queryFn: privateDriveApi.tags, enabled: view === 'tags' });
  const trashQuery = useQuery({ queryKey: privateDriveKeys.trash(), queryFn: privateDriveApi.trash, enabled: view === 'trash' });
  const duplicatesQuery = useQuery({ queryKey: privateDriveKeys.duplicates(), queryFn: privateDriveApi.duplicates, enabled: view === 'duplicates' });
  const requestsQuery = useQuery({ queryKey: privateDriveKeys.requests(), queryFn: privateDriveApi.fileRequests, enabled: view === 'requests' });
  const activeQuery = [searchQuery, recentQuery, tagsQuery, trashQuery, duplicatesQuery, requestsQuery].find((item) => item.isEnabled && (item.isPending || item.isFetching || item.error));

  const invalidate = async () => {
    await Promise.all([client.invalidateQueries({ queryKey: privateDriveKeys.root }), client.invalidateQueries({ queryKey: ['files'] })]);
    await refreshFiles();
  };
  const restoreTrash = useMutation({
    mutationFn: (id: string) => privateDriveApi.restoreTrash(id),
    onSuccess: async () => { toast('Đã khôi phục file.'); await invalidate(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể khôi phục file.', 'error'),
  });
  const purgeTrash = useMutation({
    mutationFn: (id?: string) => privateDriveApi.purgeTrash(id),
    onSuccess: async () => { toast('Đã xoá vĩnh viễn.'); await invalidate(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể xoá nội dung.', 'error'),
  });
  const deactivateRequest = useMutation({
    mutationFn: privateDriveApi.deactivateFileRequest,
    onSuccess: async () => { toast('Đã tắt File Request.'); await client.invalidateQueries({ queryKey: privateDriveKeys.requests() }); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể tắt File Request.', 'error'),
  });

  const confirmPurge = async (id?: string) => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({
      title: id ? 'Xoá vĩnh viễn' : 'Dọn sạch thùng rác',
      message: id ? 'Nội dung này sẽ bị xoá vĩnh viễn khỏi thùng rác.' : 'Xoá vĩnh viễn toàn bộ nội dung trong thùng rác?',
      detail: 'Hành động không thể hoàn tác.', confirmText: id ? 'Xoá vĩnh viễn' : 'Dọn sạch', tone: 'danger',
    });
    if (confirmed !== false) purgeTrash.mutate(id);
  };
  const confirmDeactivate = async (token: string) => {
    const confirmed = await window.RemoteeCommandBridge?.confirmAction?.({ title: 'Tắt File Request', message: 'Link nhận tệp này sẽ ngừng hoạt động ngay lập tức.', confirmText: 'Tắt File Request', tone: 'danger' });
    if (confirmed !== false) deactivateRequest.mutate(token);
  };

  const config = titles[view];
  const toolbar = view === 'search' ? <form className="private-drive-modal-search" onSubmit={(event) => { event.preventDefault(); setSearch(searchInput.trim()); }}>
    <Search aria-hidden="true" /><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} type="search" placeholder="Tìm theo tên hoặc đường dẫn" />
    <select value={type} onChange={(event) => setType(event.target.value as PrivateDriveFileType)}><option value="all">Mọi loại</option><option value="folder">Thư mục</option><option value="image">Ảnh</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">Bảng tính</option><option value="presentation">Trình chiếu</option><option value="archive">File nén</option></select>
    <button className="button button-primary button-small" type="submit">Tìm</button>
  </form> : view === 'requests' ? <button className="button button-primary button-small" type="button" onClick={onNewRequest}><FileUp /> Tạo yêu cầu</button> : null;
  const footer = view === 'trash' ? <><button className="button button-danger" type="button" onClick={() => void confirmPurge()} disabled={purgeTrash.isPending}>Dọn sạch thùng rác</button><button className="button button-secondary" type="button" onClick={onClose}>Đóng</button></> : undefined;

  return <PrivateDriveDialog title={config.title} summary={config.summary} toolbar={toolbar} footer={footer} className="react-private-drive-view-dialog" onClose={onClose}>
    {activeQuery?.isPending || activeQuery?.isFetching ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang tải dữ liệu…</strong></div> : null}
    {activeQuery?.error ? <div className="private-drive-empty"><strong>Không thể tải dữ liệu</strong><p>{activeQuery.error instanceof Error ? activeQuery.error.message : 'Yêu cầu không thành công.'}</p></div> : null}
    {(view === 'search' || view === 'starred') && searchQuery.data ? <>{['pending', 'indexing'].includes(searchQuery.data.indexStatus) ? <div className="private-drive-index-note"><LoaderCircle className="is-spinning" /><div><strong>Đang xây dựng chỉ mục tìm kiếm</strong><p>{searchQuery.data.indexedEntries ?? 0} mục đã được lập chỉ mục.</p></div></div> : null}<PrivateDriveItemList items={searchQuery.data.items} onOpen={onOpenItem} emptyTitle="Không tìm thấy nội dung" emptyMessage="Thử đổi từ khoá, loại file hoặc tag." /></> : null}
    {view === 'recent' && recentQuery.data ? <PrivateDriveItemList items={recentQuery.data.items} onOpen={onOpenItem} emptyTitle="Chưa có hoạt động gần đây" emptyMessage="Mở hoặc chỉnh sửa một file để nội dung xuất hiện tại đây." /> : null}
    {view === 'tags' && tagsQuery.data ? tagsQuery.data.items.length ? <div className="private-drive-tag-cloud">{tagsQuery.data.items.map((tag) => <button type="button" onClick={() => onTag(tag.name)} key={tag.name}><Tags /><span>{tag.name}</span><b>{tag.count}</b></button>)}</div> : <div className="private-drive-empty"><Tags /><strong>Chưa có tag</strong><p>Mở menu của file để gắn tag.</p></div> : null}
    {view === 'trash' && trashQuery.data ? trashQuery.data.items.length ? <div className="private-drive-result-list">{trashQuery.data.items.map((item) => <article className="private-drive-item-card" key={item.id}><div className="private-drive-item-main"><Trash2 /><span><strong>{item.name}</strong><small>{item.originalPath}</small></span></div><div className="private-drive-item-meta"><span>Xoá bởi {item.deletedByName || '–'}</span><span>{formatDate(item.deletedAt)}</span><span>{formatBytes(item.size)}</span><button className="button button-primary button-small" type="button" onClick={() => restoreTrash.mutate(item.id)} disabled={restoreTrash.isPending}>Khôi phục</button><button className="button button-danger button-small" type="button" onClick={() => void confirmPurge(item.id)} disabled={purgeTrash.isPending}>Xoá vĩnh viễn</button></div></article>)}</div> : <div className="private-drive-empty"><Trash2 /><strong>Thùng rác đang trống</strong><p>File bị xoá từ File Workspace sẽ xuất hiện tại đây.</p></div> : null}
    {view === 'duplicates' && duplicatesQuery.data ? duplicatesQuery.data.groups.length ? <div className="private-drive-duplicate-list">{duplicatesQuery.data.groups.map((group) => <section className="private-drive-duplicate-group" key={group.checksum}><header><div><strong>{group.items.length} bản giống nhau</strong><small>{formatBytes(group.size)} mỗi file · có thể giải phóng {formatBytes(group.wastedBytes)}</small></div><code title={group.checksum}>{group.checksum.slice(0, 18)}…</code></header>{group.items.map((item) => <button type="button" onClick={() => onOpenItem({ ...item, directory: false, size: group.size, modifiedAt: '' })} key={item.path}><Copy /><span>{item.name}</span><small>{item.path}</small></button>)}</section>)}</div> : <div className="private-drive-empty"><Copy /><strong>Không phát hiện file trùng</strong><p>Không có nhóm file cùng nội dung trong phạm vi đã quét.</p></div> : null}
    {view === 'requests' && requestsQuery.data ? requestsQuery.data.items.length ? <div className="private-drive-request-list">{requestsQuery.data.items.map((item) => <article key={item.token}><div><span className={`state-pill ${item.active ? 'active-pill' : 'inactive-pill'}`}>{item.active ? 'Đang hoạt động' : 'Đã tắt'}</span><h4>{item.title}</h4><p>{item.description || item.destinationPath || 'Thư mục gốc'}</p></div><dl><div><dt>Lượt gửi</dt><dd>{item.submissionCount}</dd></div><div><dt>Dữ liệu nhận</dt><dd>{formatBytes(item.receivedBytes)}</dd></div><div><dt>Thư mục</dt><dd>{item.destinationPath || 'Thư mục gốc'}</dd></div></dl><div className="private-drive-request-actions"><button className="button button-secondary button-small" type="button" onClick={() => void navigator.clipboard.writeText(new URL(`/request/${item.token}`, location.origin).toString())}>Sao chép link</button><a className="button button-secondary button-small" href={`/request/${item.token}`} target="_blank" rel="noopener">Mở link</a>{item.active ? <button className="button button-danger button-small" type="button" onClick={() => void confirmDeactivate(item.token)} disabled={deactivateRequest.isPending}>Tắt</button> : null}</div></article>)}</div> : <div className="private-drive-empty"><FileUp /><strong>Chưa có File Request</strong><p>Tạo yêu cầu đầu tiên để nhận file từ người ngoài.</p></div> : null}
  </PrivateDriveDialog>;
}
