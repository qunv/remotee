import { ChevronRight, Home } from 'lucide-react';
import { normalizeFilePath } from '../files-model';
import { fileTx } from '../files-i18n';

export function FileBreadcrumbs({ root, path, onOpen }: { root: string; path: string; onOpen: (path: string) => void }) {
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  return <nav id="file-breadcrumb" className="file-breadcrumb react-file-breadcrumb" aria-label={fileTx('files.folderPathLabel', 'Đường dẫn thư mục', 'Folder path')}><button className="file-crumb file-crumb-root" type="button" onClick={() => onOpen('')}><Home />{root}</button>{parts.map((part, index) => { const target = parts.slice(0, index + 1).join('/'); return <span className="react-file-crumb-part" key={target}><ChevronRight className="file-crumb-separator" /><button className="file-crumb" type="button" onClick={() => onOpen(target)}>{part}</button></span>; })}</nav>;
}
