import { FolderLock, FolderOpen, HardDrive, LoaderCircle, RefreshCw, Unplug } from 'lucide-react';
import { fileTx } from '../../files-i18n';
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
  if (restoring) return <div className="react-client-drive-connection"><LoaderCircle className="is-spinning" /><h3>{fileTx('files.restoringClientDrive', 'Đang khôi phục Client Drive…', 'Restoring Client Drive…')}</h3><p>{fileTx('files.restoringClientDriveDetail', 'Remotee đang kiểm tra thư mục đã lưu và quyền của trình duyệt.', 'Remotee is checking the saved folder and browser permissions.')}</p></div>;
  if (!supported) return <div className="react-client-drive-connection is-warning"><FolderLock /><h3>{fileTx('files.clientDriveUnsupportedTitle', 'Trình duyệt chưa hỗ trợ Client Drive', 'The browser does not support Client Drive')}</h3><p>{fileTx('files.clientDriveUnsupportedDetail', 'Mở Remotee qua HTTPS bằng Chrome hoặc Edge để dùng File System Access API.', 'Open Remotee over HTTPS in Chrome or Edge to use the File System Access API.')}</p></div>;
  return <div className={`react-client-drive-connection${permission === 'denied' ? ' is-warning' : ''}`} data-client-drive-connection="true">
    {hasStoredHandle ? <HardDrive /> : <FolderOpen />}
    <h3>{hasStoredHandle ? fileTx('files.reconnectClientDrive', 'Kết nối lại “{{label}}”', 'Reconnect “{{label}}”', { label }) : fileTx('files.connectLocalFolder', 'Kết nối thư mục trên máy này', 'Connect a folder on this computer')}</h3>
    <p>{error?.message || (hasStoredHandle ? fileTx('files.regrantClientDriveDetail', 'Trình duyệt cần bạn cấp lại quyền trước khi Remotee có thể đọc và ghi.', 'The browser needs permission again before Remotee can read and write.') : fileTx('files.chooseLocalFolderDetail', 'Chọn một thư mục cục bộ. Handle được lưu riêng cho tài khoản này trong IndexedDB.', 'Choose a local folder. Its handle is stored in IndexedDB for this account only.'))}</p>
    <div>{hasStoredHandle ? <button id="client-drive-reconnect" className="button button-primary" type="button" onClick={onConnect}><RefreshCw /> {fileTx('files.grantAgain', 'Cấp quyền lại', 'Grant access again')}</button> : null}<button id="client-drive-choose" className={hasStoredHandle ? 'button button-secondary' : 'button button-primary'} type="button" onClick={onChoose}><FolderOpen /> {hasStoredHandle ? fileTx('files.chooseAnotherFolder', 'Chọn thư mục khác', 'Choose another folder') : fileTx('files.chooseFolder', 'Chọn thư mục', 'Choose folder')}</button>{hasStoredHandle ? <button id="client-drive-forget" className="button button-danger" type="button" onClick={onForget}><Unplug /> {fileTx('files.forgetConnection', 'Quên kết nối', 'Forget connection')}</button> : null}</div>
  </div>;
}
