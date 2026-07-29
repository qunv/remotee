import { UploadCloud } from 'lucide-react';

export function FileDropOverlay({ visible, target }: { visible: boolean; target: string }) {
  return <div id="react-file-drop-overlay" className={`react-file-drop-overlay${visible ? ' is-visible' : ''}`} aria-hidden={!visible}><UploadCloud /><strong>Thả tệp để tải lên</strong><span>{target || 'Thư mục gốc'}</span></div>;
}
