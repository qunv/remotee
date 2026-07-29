import { Search } from 'lucide-react';

export function FriendsSidebar() {
  return (
    <>
      <button id="friends-sidebar-backdrop" className="friends-sidebar-backdrop" type="button" tabIndex={-1} aria-label="Đóng danh sách bạn bè" />
      <aside id="friends-sidebar" className="friends-sidebar" aria-label="Người liên hệ">
        <header className="friends-sidebar-heading">
          <div><p className="eyebrow">CONTACTS</p><h3>Người liên hệ</h3></div>
          <div className="friends-heading-actions"><span id="friends-count" className="friends-count">0</span><button id="friends-sidebar-close" className="friends-sidebar-close" type="button" aria-label="Đóng danh sách bạn bè">×</button></div>
        </header>
        <section className="self-presence" aria-labelledby="self-presence-title">
          <div className="self-presence-copy"><span id="self-presence-dot" className="presence-dot is-online" aria-hidden="true" /><div><strong id="self-presence-title">Trạng thái hoạt động</strong><small id="self-presence-label">Đang đồng bộ…</small></div></div>
          <label className="presence-switch" title="Cho phép bạn bè thấy khi bạn đang hoạt động">
            <input id="activity-visibility-toggle" type="checkbox" role="switch" aria-label="Hiển thị trạng thái hoạt động" defaultChecked />
            <span aria-hidden="true" />
          </label>
        </section>
        <section id="friend-requests-section" className="friend-updates-section" aria-labelledby="friend-requests-title">
          <div className="friends-list-heading"><strong id="friend-requests-title">Lời mời kết bạn</strong><span id="friend-requests-count">0 lời mời</span></div>
          <div id="friend-requests-list" className="friend-updates-list"><div className="friend-requests-empty" role="status">Không có lời mời kết bạn nào.</div></div>
        </section>
        <section id="friend-acceptances-section" className="friend-updates-section hidden" aria-labelledby="friend-acceptances-title">
          <div className="friends-list-heading"><strong id="friend-acceptances-title">Hoạt động mới</strong><span>2 giờ gần đây</span></div>
          <div id="friend-acceptances-list" className="friend-updates-list" />
        </section>
        <div className="friends-list-heading"><strong>Bạn bè</strong><span id="friends-online-count">0 đang hoạt động</span></div>
        <label className="friend-search"><Search aria-hidden="true" /><input id="friends-search" type="search" placeholder="Tìm người liên hệ" autoComplete="off" /></label>
        <div id="friends-list" className="friends-list"><div className="friends-empty"><span>♙</span><strong>Chưa có bạn bè</strong><p>Gửi lời mời từ trang cá nhân của một thành viên.</p></div></div>
      </aside>
    </>
  );
}
