import { UploadCloud } from 'lucide-react';
import { fileTx } from '../files-i18n';

export function FileDropOverlay({ visible, target }: { visible: boolean; target: string }) {
  return <div id="react-file-drop-overlay" className={`react-file-drop-overlay${visible ? ' is-visible' : ''}`} aria-hidden={!visible}><UploadCloud /><strong>{fileTx('storage.dropUpload', 'Thả tệp để tải lên', 'Drop files to upload')}</strong><span>{target || fileTx('files.rootFolder', 'Thư mục gốc', 'Root folder')}</span></div>;
}
