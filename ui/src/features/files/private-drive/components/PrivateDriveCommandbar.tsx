import { useState } from 'react';
import { Archive, Clock3, Copy, FileUp, Link2, Search, Star, Tags, Trash2 } from 'lucide-react';
import type { PrivateDriveFileType, PrivateDriveView } from '../private-drive-types';

const views: Array<{ value: PrivateDriveView; label: string; icon: typeof Archive }> = [
  { value: 'files', label: 'Tệp của tôi', icon: Archive },
  { value: 'recent', label: 'Gần đây', icon: Clock3 },
  { value: 'starred', label: 'Đánh dấu sao', icon: Star },
  { value: 'tags', label: 'Tags', icon: Tags },
  { value: 'trash', label: 'Thùng rác', icon: Trash2 },
  { value: 'requests', label: 'File Request', icon: FileUp },
  { value: 'duplicates', label: 'File trùng', icon: Copy },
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
      {views.map((view) => {
        const Icon = view.icon;
        return <button className={activeView === view.value ? 'is-active' : ''} type="button" data-private-drive-view={view.value} onClick={() => onView(view.value)} key={view.value}><Icon /> {view.label}</button>;
      })}
      <button type="button" data-private-drive-view="links" onClick={onLinks}><Link2 /> Link chia sẻ</button>
    </div>
    <form className="private-drive-search" role="search" onSubmit={(event) => { event.preventDefault(); onSearch(query.trim(), type); }}>
      <Search aria-hidden="true" />
      <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Tìm toàn bộ Drive theo tên hoặc đường dẫn…" autoComplete="off" aria-label="Tìm toàn bộ Private Drive" />
      <select value={type} onChange={(event) => setType(event.target.value as PrivateDriveFileType)} aria-label="Loại file"><option value="all">Mọi loại</option><option value="folder">Thư mục</option><option value="image">Ảnh</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">Bảng tính</option><option value="presentation">Trình chiếu</option><option value="archive">File nén</option></select>
      <button className="button button-primary button-small" type="submit">Tìm kiếm</button>
    </form>
  </section>;
}
