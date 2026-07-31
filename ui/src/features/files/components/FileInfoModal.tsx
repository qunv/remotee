import { Copy, Download, Link2, LoaderCircle, QrCode, Settings2, Share2, Trash2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { formatDate, infoRows } from '../files-model';
import { privateDriveApi } from '../private-drive/private-drive-api';
import { fileShareUrl } from '../sharing/sharing-api';
import { fileShareStatusClass, fileShareStatusLabel } from '../sharing/sharing-model';
import { FileIcon } from './FileIcon';
import { fileTx } from '../files-i18n';

interface Props {
  item: FileItem | null;
  volume: string;
  onClose: () => void;
  onShare: (item: FileItem) => void;
  onShareSettings: (token: string) => void;
  onShareRevoke: (token: string, path: string) => Promise<boolean>;
}

function toast(message: string, type: 'success' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function FileInfoModal({ item, volume, onClose, onShare, onShareSettings, onShareRevoke }: Props) {
  const query = useQuery({ queryKey: ['files', 'info', volume, item?.path], queryFn: () => filesApi.info(volume, item!.path), enabled: Boolean(item) });
  if (!item) return null;
  const data = query.data;
  const createShare = () => { onClose(); onShare(item); };
  const openSettings = (token: string) => { onClose(); onShareSettings(token); };
  const copy = async (sharePath: string) => {
    try {
      await navigator.clipboard.writeText(fileShareUrl(sharePath));
      toast(fileTx('files.shareLinkCopied', 'Đã sao chép link chia sẻ.', 'Share link copied.'));
    } catch {
      toast(fileTx('files.shareLinkCopyFailed', 'Không thể sao chép link chia sẻ.', 'Unable to copy the share link.'), 'error');
    }
  };
  return <div className="file-viewer-backdrop react-file-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section id="react-file-info-modal" className="react-file-info-modal" role="dialog" aria-modal="true" aria-labelledby="react-file-info-title">
      <header><div className="react-file-info-identity"><FileIcon item={item} large /><div><p className="eyebrow">{fileTx('files.inspectorKicker', 'THÔNG TIN TỆP', 'FILE INSPECTOR')}</p><h3 id="react-file-info-title">{item.name}</h3><p className="muted">{item.path}</p></div></div><button className="icon-button" type="button" onClick={onClose} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header>
      {query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.readingMetadata', 'Đang đọc metadata…', 'Reading metadata…')}</strong></div> : null}
      {query.error ? <div className="notice">{query.error instanceof Error ? query.error.message : fileTx('files.infoReadFailed', 'Không thể đọc thông tin tệp.', 'Unable to read file information.')}</div> : null}
      {data ? <div className="react-file-info-content">
        <dl className="react-file-info-grid">{infoRows(data.item).map((row) => <div key={row.label}><dt>{row.label}</dt><dd><strong>{row.value}</strong>{row.detail ? <small>{row.detail}</small> : null}</dd></div>)}</dl>
        <section className="react-file-share-summary"><header><div><p className="eyebrow">{fileTx('files.sharingKicker', 'CHIA SẺ', 'SHARING')}</p><h4>{fileTx('files.activeShareCount', '{{count}} link đang hoạt động', '{{count}} active links', { count: data.activeShareCount })}</h4></div>{data.canManageShares ? <button className="button button-primary button-small" type="button" data-react-file-info-share onClick={createShare}><Share2 /> {fileTx('files.createLink', 'Tạo link', 'Create link')}</button> : null}</header>
          {data.shares.length ? <div className="react-file-share-list">{data.shares.map((share) => <article key={share.token}><div><span className={`state-pill ${fileShareStatusClass(share.status)}`}>{fileShareStatusLabel(share.status)}</span><strong>{share.accessScope === 'users' ? fileTx('files.private', 'Riêng tư', 'Private') : fileTx('files.public', 'Công khai', 'Public')}</strong><small>{share.createdByName || fileTx('files.deletedAccount', 'Tài khoản đã xoá', 'Deleted account')} · {formatDate(share.createdAt)}</small></div><div><span>{fileTx('files.downloadCount', '{{count}} lượt tải', '{{count}} downloads', { count: share.downloadCount })}</span>{share.status === 'active' ? <><button className="icon-button" type="button" onClick={() => void copy(share.sharePath)} aria-label={fileTx('files.copyLink', 'Sao chép link', 'Copy link')}><Copy /></button><button className="icon-button" type="button" onClick={() => window.open(privateDriveApi.shareQrUrl(share.token), '_blank', 'noopener')} aria-label={fileTx('files.openQr', 'Mở QR code', 'Open QR code')}><QrCode /></button>{share.source !== 'firmware' ? <button className="icon-button" type="button" onClick={() => openSettings(share.token)} aria-label={fileTx('files.customizeLink', 'Tuỳ chỉnh link', 'Customize link')}><Settings2 /></button> : null}{share.canRevoke ? <button className="icon-button is-danger" type="button" onClick={() => void onShareRevoke(share.token, item.path)} aria-label={fileTx('files.disableShare', 'Tắt chia sẻ', 'Disable sharing')}><Trash2 /></button> : null}</> : null}</div></article>)}</div> : <div className="react-files-empty is-compact"><Link2 /><strong>{fileTx('files.noShareLinks', 'Chưa có link chia sẻ', 'No share links')}</strong></div>}
        </section>
      </div> : null}
      <footer>{!item.directory ? <a className="button button-secondary" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download />{fileTx('common.download', 'Tải xuống', 'Download')}</a> : null}<button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.close', 'Đóng', 'Close')}</button></footer>
    </section>
  </div>;
}
