import { Download, HardDrive, X } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { infoRows } from '../../files-model';
import { FileIcon } from '../../components/FileIcon';
import { clientInfoResponse } from '../client-drive-model';

export function ClientDriveInfoModal({ item, rootLabel, onClose, onDownload }: { item: FileItem | null; rootLabel: string; onClose: () => void; onDownload: (item: FileItem) => void }) {
  if (!item) return null;
  const data = clientInfoResponse(item, rootLabel);
  return <div className="file-viewer-backdrop react-file-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section id="client-drive-info-modal" className="react-file-info-modal" role="dialog" aria-modal="true" aria-labelledby="client-drive-info-title"><header><div className="react-file-info-identity"><FileIcon item={item} large /><div><p className="eyebrow">{fileTx('files.clientInspectorKicker', 'THÔNG TIN CLIENT DRIVE', 'CLIENT DRIVE INSPECTOR')}</p><h3 id="client-drive-info-title">{item.name}</h3><p className="muted">{item.path}</p></div></div><button className="icon-button" type="button" onClick={onClose} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header><div className="react-file-info-content"><dl className="react-file-info-grid">{infoRows(data.item).map((row) => <div key={row.label}><dt>{row.label}</dt><dd><strong>{row.value}</strong>{row.detail ? <small>{row.detail}</small> : null}</dd></div>)}</dl><div className="react-client-drive-local-note"><HardDrive /><div><strong>{fileTx('files.localDataTitle', 'Dữ liệu nằm trên thiết bị này', 'Data stays on this device')}</strong><p>{fileTx('files.localDataDetail', 'Remotee chỉ truy cập trong phạm vi thư mục mà trình duyệt đã cấp quyền. Client Drive không hỗ trợ chia sẻ công khai.', 'Remotee only accesses the folder granted by the browser. Client Drive does not support public sharing.')}</p></div></div></div><footer>{!item.directory ? <button className="button button-secondary" type="button" onClick={() => onDownload(item)}><Download /> {fileTx('common.download', 'Tải xuống', 'Download')}</button> : null}<button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.close', 'Đóng', 'Close')}</button></footer></section></div>;
}
