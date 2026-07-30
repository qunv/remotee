import { Search, X } from 'lucide-react';
import { FriendAcceptanceItem, FriendPerson, FriendRequestItem, FriendsEmpty } from './FriendRows';
import { useFriendsShell } from '../FriendsProvider';

export function FriendsSidebar() {
  const friends = useFriendsShell();
  return (
    <>
      <button id="friends-sidebar-backdrop" className={`friends-sidebar-backdrop${friends.sidebarOpen ? ' is-open' : ''}`} type="button" tabIndex={-1} aria-label="Đóng danh sách bạn bè" onClick={friends.closeSidebar} />
      <aside id="friends-sidebar" className={`friends-sidebar${friends.sidebarOpen ? ' is-open' : ''}`} aria-label="Người liên hệ" data-react-friends="true">
        <header className="friends-sidebar-heading">
          <div><p className="eyebrow">CONTACTS</p><h3>Người liên hệ</h3></div>
          <div className="friends-heading-actions"><span id="friends-count" className="friends-count">{friends.friends.length}</span><button id="friends-sidebar-close" className="friends-sidebar-close" type="button" aria-label="Đóng danh sách bạn bè" onClick={friends.closeSidebar}><X /></button></div>
        </header>
        <section className="self-presence" aria-labelledby="self-presence-title">
          <div className="self-presence-copy"><span id="self-presence-dot" className={`presence-dot ${friends.activityVisible ? 'is-online' : 'is-hidden'}`} aria-hidden="true" /><div><strong id="self-presence-title">Trạng thái hoạt động</strong><small id="self-presence-label">{friends.activityVisible ? 'Bạn bè có thể thấy bạn online' : 'Đã ẩn trạng thái với bạn bè'}</small></div></div>
          <label className="presence-switch" title="Cho phép bạn bè thấy khi bạn đang hoạt động">
            <input id="activity-visibility-toggle" type="checkbox" role="switch" aria-label="Hiển thị trạng thái hoạt động" checked={friends.activityVisible} disabled={friends.presenceSaving} onChange={(event) => void friends.setActivityVisible(event.target.checked)} />
            <span aria-hidden="true" />
          </label>
        </section>
        <section id="friend-requests-section" className="friend-updates-section" aria-labelledby="friend-requests-title">
          <div className="friends-list-heading"><strong id="friend-requests-title">Lời mời kết bạn</strong><span id="friend-requests-count">{friends.incomingRequests.length} lời mời</span></div>
          <div id="friend-requests-list" className="friend-updates-list">{friends.incomingRequests.length ? friends.incomingRequests.map((request) => <FriendRequestItem request={request} busy={friends.busyRequestId === request.id} onProfile={() => void friends.openProfile(request.userId)} onAccept={() => void friends.requestAction('accept', request.id)} onDelete={() => void friends.requestAction('delete', request.id)} key={request.id} />) : <div className="friend-requests-empty" role="status">Không có lời mời kết bạn nào.</div>}</div>
        </section>
        {friends.acceptances.length ? <section id="friend-acceptances-section" className="friend-updates-section" aria-labelledby="friend-acceptances-title"><div className="friends-list-heading"><strong id="friend-acceptances-title">Hoạt động mới</strong><span>2 giờ gần đây</span></div><div id="friend-acceptances-list" className="friend-updates-list">{friends.acceptances.slice(0, 6).map((item) => <FriendAcceptanceItem item={item} busy={friends.busyAcceptanceId === item.id} onProfile={() => void friends.openProfile(item.userId)} onDismiss={() => void friends.dismissAcceptance(item.id)} key={item.id} />)}</div></section> : null}
        <div className="friends-list-heading"><strong>Bạn bè</strong><span id="friends-online-count">{friends.onlineCount} đang hoạt động</span></div>
        <label className="friend-search"><Search aria-hidden="true" /><input id="friends-search" type="search" placeholder="Tìm người liên hệ" autoComplete="off" value={friends.search} onChange={(event) => friends.setSearch(event.target.value)} /></label>
        <div id="friends-list" className="friends-list">{friends.loading ? <div className="friends-empty"><strong>Đang tải người liên hệ…</strong></div> : friends.error ? <div className="friends-empty"><strong>Không thể tải bạn bè.</strong><button className="button button-secondary button-small" type="button" onClick={() => void friends.refresh()}>Thử lại</button></div> : friends.visibleFriends.length ? friends.visibleFriends.map((friend) => <FriendPerson friend={friend} onProfile={() => void friends.openProfile(friend.id)} onMessage={() => void friends.messageUser(friend.id)} key={friend.id} />) : <FriendsEmpty search={Boolean(friends.search.trim())} />}</div>
      </aside>
    </>
  );
}
