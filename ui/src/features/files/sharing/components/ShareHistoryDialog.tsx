import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Clock3, Copy, Download, ExternalLink, File, Link2, LoaderCircle, QrCode, RefreshCw, Settings2 } from 'lucide-react';
import { FileWorkspaceDialog } from '../../components/FileWorkspaceDialog';
import { formatDate } from '../../files-model';
import { privateDriveApi } from '../../private-drive/private-drive-api';
import { fileSharingApi, fileSharingKeys, fileShareUrl } from '../sharing-api';
import { fileShareAudience, fileShareDisplayName, fileShareStatusClass, fileShareStatusLabel, filterFileShares } from '../sharing-model';
import type { FileShareStatus } from '../sharing-types';

function toast(message: string, type: 'success' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function ShareHistoryDialog({ onClose, onRevoke, onSettings }: {
  onClose: () => void;
  onRevoke: (token: string, path: string) => Promise<boolean>;
  onSettings: (token: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<FileShareStatus | 'all'>('all');
  const history = useQuery({ queryKey: fileSharingKeys.history(), queryFn: fileSharingApi.history });
  const shares = history.data?.shares ?? [];
  const filtered = useMemo(() => filterFileShares(shares, query, status), [query, shares, status]);
  const copy = async (sharePath: string) => {
    try {
      await navigator.clipboard.writeText(fileShareUrl(sharePath));
      toast('Đã sao chép link chia sẻ.');
    } catch {
      toast('Không thể sao chép link chia sẻ.', 'error');
    }
  };
  const summary = history.data
    ? `${history.data.activeCount} link đang hoạt động · ${history.data.totalCount} link của tài khoản${filtered.length !== shares.length ? ` · ${filtered.length} kết quả` : ''}`
    : 'Đang tải lịch sử của tài khoản…';

  return <FileWorkspaceDialog title="Lịch sử chia sẻ link" summary={summary} eyebrow="SHARE HISTORY" className="react-share-history-dialog" onClose={onClose} toolbar={<div className="react-share-history-toolbar"><label><Link2 /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tên file, đường dẫn hoặc người nhận…" aria-label="Tìm lịch sử chia sẻ" /></label><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Lọc trạng thái link"><option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="expired">Đã hết hạn</option><option value="revoked">Đã thu hồi</option></select><button className="icon-button" type="button" onClick={() => void history.refetch()} disabled={history.isFetching} aria-label="Làm mới lịch sử"><RefreshCw className={history.isFetching ? 'is-spinning' : ''} /></button></div>}>
    {history.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang tải lịch sử chia sẻ…</strong></div> : null}
    {history.error ? <div className="react-files-empty"><Link2 /><strong>Không thể tải lịch sử chia sẻ</strong><p>{history.error instanceof Error ? history.error.message : 'Yêu cầu không thành công.'}</p></div> : null}
    {history.data && filtered.length ? <div className="react-share-history-list">{filtered.map((share) => {
      const active = share.status === 'active';
      const privateShare = share.accessScope === 'users';
      const firmwareShare = share.source === 'firmware';
      return <article className={active ? 'is-active' : ''} data-react-share-history-token={share.token} key={share.token}>
        <header><div><span className={`state-pill ${fileShareStatusClass(share.status)}`}>{fileShareStatusLabel(share.status)}</span><span className={`state-pill ${privateShare ? 'file-share-private' : 'file-share-public'}`}>{privateShare ? 'Riêng tư' : 'Công khai'}</span></div><time>{share.status === 'revoked' && share.revokedAt ? `Thu hồi ${formatDate(share.revokedAt)}` : `Hết hạn ${formatDate(share.expiresAt)}`}</time></header>
        <div className="react-share-history-main"><span><File /></span><div><strong>{fileShareDisplayName(share.path)}</strong><small title={share.path}>{share.path || '/'}</small><p>{fileShareAudience(share)}</p></div>{active ? <div className="react-share-history-actions"><a className="button button-secondary button-small" href={share.sharePath} target="_blank" rel="noopener"><ExternalLink /> Mở link</a><button className="button button-secondary button-small" type="button" onClick={() => window.open(privateDriveApi.shareQrUrl(share.token), '_blank', 'noopener')}><QrCode /> QR</button>{!firmwareShare ? <button className="button button-secondary button-small" type="button" onClick={() => onSettings(share.token)}><Settings2 /> Tuỳ chỉnh</button> : null}{share.canRevoke ? <button className="button button-danger button-small" type="button" onClick={() => void onRevoke(share.token, share.path)}>Tắt chia sẻ</button> : null}</div> : null}</div>
        {active ? <div className="react-share-history-url"><input value={fileShareUrl(share.sharePath)} readOnly aria-label={`Link chia sẻ ${fileShareDisplayName(share.path)}`} onFocus={(event) => event.currentTarget.select()} /><button className="icon-button" type="button" onClick={() => void copy(share.sharePath)} aria-label="Sao chép link"><Copy /></button></div> : null}
        <div className="react-share-history-stats"><div><Download /><span><small>Lượt tải</small><strong>{share.downloadCount || 0}</strong></span></div><div><Clock3 /><span><small>Tải gần nhất</small><strong>{share.lastDownloadedAt ? formatDate(share.lastDownloadedAt) : 'Chưa có lượt tải'}</strong></span></div><div><CalendarDays /><span><small>Ngày tạo</small><strong>{formatDate(share.createdAt)}</strong></span></div></div>
      </article>;
    })}</div> : null}
    {history.data && !filtered.length ? <div className="react-files-empty"><Link2 /><strong>{shares.length ? 'Không tìm thấy link phù hợp' : 'Chưa có lịch sử chia sẻ'}</strong><p>{shares.length ? 'Thử đổi từ khoá hoặc bộ lọc trạng thái.' : 'Các link bạn tạo từ File Workspace sẽ xuất hiện tại đây.'}</p></div> : null}
  </FileWorkspaceDialog>;
}
