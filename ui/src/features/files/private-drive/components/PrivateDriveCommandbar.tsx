import { useState } from 'react';
import { Archive, Clock3, Copy, FileUp, Link2, Search, Star, Tags, Trash2 } from 'lucide-react';
import { fileTx } from '../../files-i18n';
import type { PrivateDriveFileType, PrivateDriveView } from '../private-drive-types';

const views: Array<{ value: PrivateDriveView; label: [string, string]; icon: typeof Archive }> = [
  { value: 'files', label: ['Tệp của tôi', 'My files'], icon: Archive },
  { value: 'recent', label: ['Gần đây', 'Recent'], icon: Clock3 },
  { value: 'starred', label: ['Đánh dấu sao', 'Starred'], icon: Star },
  { value: 'tags', label: ['Thẻ', 'Tags'], icon: Tags },
  { value: 'trash', label: ['Thùng rác', 'Trash'], icon: Trash2 },
  { value: 'requests', label: ['Yêu cầu tệp', 'File requests'], icon: FileUp },
  { value: 'duplicates', label: ['Tệp trùng', 'Duplicates'], icon: Copy },
];

export function PrivateDriveCommandbar({ activeView, onView, onSearch, onLinks }: {
  activeView: PrivateDriveView;
  onView: (view: PrivateDriveView) => void;
  onSearch: (query: string, type: PrivateDriveFileType) => void;
  onLinks: () => void;
}) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<PrivateDriveFileType>('all');
  return <section id="private-drive-commandbar" className="private-drive-commandbar" data-react-private-drive-commandbar>
    <div className="private-drive-nav" role="navigation" aria-label="Private Drive">
      {views.map((view) => { const Icon = view.icon; return <button className={activeView === view.value ? 'is-active' : ''} type="button" data-private-drive-view={view.value} onClick={() => onView(view.value)} key={view.value}><Icon /> {fileTx(`files.privateView.${view.value}`, view.label[0], view.label[1])}</button>; })}
      <button type="button" data-private-drive-view="links" onClick={onLinks}><Link2 /> {fileTx('files.shareLinks', 'Link chia sẻ', 'Share links')}</button>
    </div>
    <form className="private-drive-search" role="search" onSubmit={(event) => { event.preventDefault(); onSearch(query.trim(), type); }}>
      <Search aria-hidden="true" />
      <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={fileTx('files.searchPrivateDrivePlaceholder', 'Tìm toàn bộ Drive theo tên hoặc đường dẫn…', 'Search the entire Drive by name or path…')} autoComplete="off" aria-label={fileTx('files.searchPrivateDrive', 'Tìm toàn bộ Private Drive', 'Search all of Private Drive')} />
      <select value={type} onChange={(event) => setType(event.target.value as PrivateDriveFileType)} aria-label={fileTx('files.fileType', 'Loại tệp', 'File type')}><option value="all">{fileTx('files.allTypes', 'Mọi loại', 'All types')}</option><option value="folder">{fileTx('files.typeFolder', 'Thư mục', 'Folder')}</option><option value="image">{fileTx('files.typeImage', 'Ảnh', 'Images')}</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">{fileTx('files.typeSpreadsheet', 'Bảng tính', 'Spreadsheet')}</option><option value="presentation">{fileTx('files.typePresentation', 'Trình chiếu', 'Presentation')}</option><option value="archive">{fileTx('files.typeArchive', 'Tệp nén', 'Archive')}</option></select>
      <button className="button button-primary button-small" type="submit">{fileTx('common.search', 'Tìm kiếm', 'Search')}</button>
    </form>
  </section>;
}
