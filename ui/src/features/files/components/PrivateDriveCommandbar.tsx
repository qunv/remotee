import { Archive, Clock3, Copy, FileUp, Link2, Search, Star, Tags, Trash2 } from 'lucide-react';

export function PrivateDriveCommandbar() {
  return <section id="private-drive-commandbar" className="private-drive-commandbar">
    <div className="private-drive-nav" role="navigation" aria-label="Private Drive">
      <button className="is-active" type="button" data-drive-view="files"><Archive /> Tệp của tôi</button>
      <button type="button" data-drive-view="recent"><Clock3 /> Gần đây</button>
      <button type="button" data-drive-view="starred"><Star /> Đánh dấu sao</button>
      <button type="button" data-drive-view="tags"><Tags /> Tags</button>
      <button type="button" data-drive-view="trash"><Trash2 /> Thùng rác</button>
      <button type="button" data-drive-view="requests"><FileUp /> File Request</button>
      <button type="button" data-drive-view="duplicates"><Copy /> File trùng</button>
      <button type="button" data-drive-view="links"><Link2 /> Link chia sẻ</button>
    </div>
    <form id="private-drive-search-form" className="private-drive-search" role="search">
      <Search aria-hidden="true" />
      <input id="private-drive-search-input" type="search" placeholder="Tìm toàn bộ Drive theo tên hoặc đường dẫn…" autoComplete="off" />
      <select id="private-drive-search-type" aria-label="Loại file"><option value="all">Mọi loại</option><option value="folder">Thư mục</option><option value="image">Ảnh</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">Bảng tính</option><option value="presentation">Trình chiếu</option><option value="archive">File nén</option></select>
      <button className="button button-primary button-small" type="submit">Tìm kiếm</button>
    </form>
  </section>;
}
