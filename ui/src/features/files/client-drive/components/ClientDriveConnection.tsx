import { FolderLock, FolderOpen, HardDrive, LoaderCircle, RefreshCw, Unplug } from 'lucide-react';
import type { ClientDrivePermission } from '../client-drive-types';

export function ClientDriveConnection({ supported, restoring, permission, hasStoredHandle, label, error, onConnect, onChoose, onForget }: {
  supported: boolean;
  restoring: boolean;
  permission: ClientDrivePermission;
  hasStoredHandle: boolean;
  label: string;
  error: Error | null;
  onConnect: () => void;
  onChoose: () => void;
  onForget: () => void;
}) {
  if (restoring) return <div className="react-client-drive-connection"><LoaderCircle className="is-spinning" /><h3>Đang khôi phục Client Drive…</h3><p>Remotee đang kiểm tra thư mục đã lưu và quyền của trình duyệt.</p></div>;
  if (!supported) return <div className="react-client-drive-connection is-warning"><FolderLock /><h3>Trình duyệt chưa hỗ trợ Client Drive</h3><p>Mở Remotee qua HTTPS bằng Chrome hoặc Edge để dùng File System Access API.</p></div>;
  return <div className={`react-client-drive-connection${permission === 'denied' ? ' is-warning' : ''}`} data-client-drive-connection="true">
    {hasStoredHandle ? <HardDrive /> : <FolderOpen />}
    <h3>{hasStoredHandle ? `Kết nối lại “${label}”` : 'Kết nối thư mục trên máy này'}</h3>
    <p>{error?.message || (hasStoredHandle ? 'Trình duyệt cần bạn cấp lại quyền trước khi Remotee có thể đọc và ghi.' : 'Chọn một thư mục cục bộ. Handle được lưu riêng cho tài khoản này trong IndexedDB.')}</p>
    <div>{hasStoredHandle ? <button id="client-drive-reconnect" className="button button-primary" type="button" onClick={onConnect}><RefreshCw /> Cấp quyền lại</button> : null}<button id="client-drive-choose" className={hasStoredHandle ? 'button button-secondary' : 'button button-primary'} type="button" onClick={onChoose}><FolderOpen /> {hasStoredHandle ? 'Chọn thư mục khác' : 'Chọn thư mục'}</button>{hasStoredHandle ? <button id="client-drive-forget" className="button button-danger" type="button" onClick={onForget}><Unplug /> Quên kết nối</button> : null}</div>
  </div>;
}
