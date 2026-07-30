import { Users } from 'lucide-react';
import { FriendAcceptanceItem, FriendPerson, FriendRequestItem, FriendsEmpty } from './FriendRows';
import { useFriendsShell } from '../FriendsProvider';

export function FriendsQuickCenter() {
  const friends = useFriendsShell();
  return (
    <div id="friends-quick-center" className="notification-center">
      <button id="friends-sidebar-button" className={`notification-button friends-sidebar-button${friends.unreadCount ? ' has-unread' : ''}`} type="button" title="Bạn bè" aria-label={friends.unreadCount ? `Bạn bè, ${friends.unreadCount} cập nhật mới` : 'Mở bảng bạn bè'} aria-controls="friends-quick-panel" aria-expanded={friends.quickOpen} onClick={(event) => { event.stopPropagation(); friends.toggleQuick(); }}>
        <Users aria-hidden="true" />
        {friends.unreadCount > 0 ? <span id="friends-button-badge" className="topbar-message-badge" aria-hidden="true">{friends.unreadCount > 99 ? '99+' : friends.unreadCount}</span> : null}
      </button>
      <section id="friends-quick-panel" className={`notification-panel friends-quick-panel${friends.quickOpen ? '' : ' hidden'}`} aria-labelledby="friends-quick-title">
        <div className="notification-heading"><div><p className="eyebrow">CONTACTS</p><h3 id="friends-quick-title">Bạn bè</h3></div><span id="friends-quick-unread" className="notification-unread-label">{friends.unreadCount} mới</span></div>
        <div id="friends-quick-list" className="friends-quick-list">
          <div className="friends-quick-summary"><span><strong>{friends.friends.length} bạn bè</strong><small>{friends.onlineCount} đang hoạt động</small></span><i className={`presence-dot ${friends.activityVisible ? 'is-online' : 'is-hidden'}`} aria-hidden="true" /></div>
          {friends.loading ? <div className="notification-empty"><strong>Đang tải người liên hệ…</strong></div> : null}
          {friends.error ? <div className="notification-empty"><strong>Không thể tải bạn bè.</strong><button className="button button-secondary button-small" type="button" onClick={() => void friends.refresh()}>Thử lại</button></div> : null}
          {friends.incomingRequests.length ? <div className="friends-quick-section"><div className="friends-list-heading"><strong>Lời mời kết bạn</strong><span>{friends.incomingRequests.length} lời mời</span></div>{friends.incomingRequests.slice(0, 4).map((request) => <FriendRequestItem request={request} compact busy={friends.busyRequestId === request.id} onProfile={() => void friends.openProfile(request.userId)} onAccept={() => void friends.requestAction('accept', request.id)} onDelete={() => void friends.requestAction('delete', request.id)} key={request.id} />)}</div> : null}
          {friends.acceptances.length ? <div className="friends-quick-section"><div className="friends-list-heading"><strong>Hoạt động mới</strong><span>2 giờ</span></div>{friends.acceptances.slice(0, 3).map((item) => <FriendAcceptanceItem item={item} compact busy={friends.busyAcceptanceId === item.id} onProfile={() => void friends.openProfile(item.userId)} onDismiss={() => void friends.dismissAcceptance(item.id)} key={item.id} />)}</div> : null}
          {!friends.loading && !friends.error ? <div className="friends-quick-section"><div className="friends-list-heading"><strong>Bạn bè</strong><span>{friends.onlineCount} online</span></div>{friends.recentFriends.length ? friends.recentFriends.map((friend) => <FriendPerson friend={friend} compact onProfile={() => void friends.openProfile(friend.id)} onMessage={() => void friends.messageUser(friend.id)} key={friend.id} />) : <FriendsEmpty compact />}</div> : null}
        </div>
        <div className="notification-footer"><button className="notification-show-all" type="button" data-open-friends-sidebar onClick={friends.openSidebar}>Mở danh sách đầy đủ</button></div>
      </section>
    </div>
  );
}
