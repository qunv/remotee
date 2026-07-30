import { Copy, Download, Link2, LoaderCircle, QrCode, Settings2, Share2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { formatDate, infoRows } from '../files-model';
import { FileIcon } from './FileIcon';

interface Props {
  item: FileItem | null;
  volume: string;
  onClose: () => void;
}

export function FileInfoModal({ item, volume, onClose }: Props) {
  const query = useQuery({ queryKey: ['files', 'info', volume, item?.path], queryFn: () => filesApi.info(volume, item!.path), enabled: Boolean(item) });
  if (!item) return null;
  const data = query.data;
  return <div className="file-viewer-backdrop react-file-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section id="react-file-info-modal" className="react-file-info-modal" role="dialog" aria-modal="true" aria-labelledby="react-file-info-title"><header><div className="react-file-info-identity"><FileIcon item={item} large /><div><p className="eyebrow">FILE INSPECTOR</p><h3 id="react-file-info-title">{item.name}</h3><p className="muted">{item.path}</p></div></div><button className="icon-button" type="button" onClick={onClose} aria-label="Đóng"><X /></button></header>{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>Đang đọc metadata…</strong></div> : null}{query.error ? <div className="notice">{query.error instanceof Error ? query.error.message : 'Không thể đọc thông tin tệp.'}</div> : null}{data ? <div className="react-file-info-content"><dl className="react-file-info-grid">{infoRows(data.item).map((row) => <div key={row.label}><dt>{row.label}</dt><dd><strong>{row.value}</strong>{row.detail ? <small>{row.detail}</small> : null}</dd></div>)}</dl><section className="react-file-share-summary"><header><div><p className="eyebrow">SHARING</p><h4>{data.activeShareCount} link đang hoạt động</h4></div>{data.canManageShares ? <button className="button button-primary button-small" type="button" data-file-share={item.path} onClick={onClose}><Share2 /> Tạo link</button> : null}</header>{data.shares.length ? <div className="react-file-share-list">{data.shares.map((share) => <article key={share.token}><div><span className={`state-pill ${share.status === 'active' ? 'active-pill' : 'inactive-pill'}`}>{share.status}</span><strong>{share.accessScope === 'users' ? 'Riêng tư' : 'Công khai'}</strong><small>{share.createdByName || 'Tài khoản đã xoá'} · {formatDate(share.createdAt)}</small></div><div><span>{share.downloadCount} lượt tải</span>{share.status === 'active' ? <><button className="icon-button" type="button" data-drive-share-settings={share.token} aria-label="Tuỳ chỉnh link"><Settings2 /></button><button className="icon-button" type="button" data-drive-share-qr={share.token} aria-label="Mở QR code"><QrCode /></button><button className="icon-button" type="button" onClick={() => void navigator.clipboard.writeText(new URL(share.sharePath, window.location.origin).toString())} aria-label="Sao chép link"><Copy /></button></> : null}</div></article>)}</div> : <div className="react-files-empty is-compact"><Link2 /><strong>Chưa có link chia sẻ</strong></div>}</section></div> : null}<footer>{!item.directory ? <a className="button button-secondary" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download />Tải xuống</a> : null}<button className="button button-secondary" type="button" onClick={onClose}>Đóng</button></footer></section></div>;
}
