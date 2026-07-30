import { Check, MessageSquare, UserRound, X } from 'lucide-react';
import type { FriendAcceptanceRecord, FriendRecord, FriendRequestRecord } from '../friends-api';
import { friendEventTime, friendInitials, friendPresenceLabel } from '../friends-model';

export function FriendPerson({ friend, compact = false, onProfile, onMessage }: { friend: FriendRecord; compact?: boolean; onProfile: () => void; onMessage: () => void }) {
  return <article className={`friend-item${compact ? ' friends-quick-person' : ''}${friend.online ? ' is-online' : ''}`}>
    <button className="friend-profile-button" type="button" data-view-profile={friend.id} onClick={onProfile} aria-label={`Xem hồ sơ ${friend.displayName}`}>
      <span className="friend-avatar-wrap"><span className="friend-avatar">{friendInitials(friend.displayName)}</span>{friend.online ? <i className="presence-dot is-online" aria-hidden="true" /> : null}</span>
      <span className="friend-copy"><strong>{friend.displayName}</strong><small>{friendPresenceLabel(friend)}</small></span>
    </button>
    <button className="friend-message-icon" type="button" data-message-user={friend.id} onClick={onMessage} aria-label={`Nhắn tin với ${friend.displayName}`}><MessageSquare /></button>
  </article>;
}

export function FriendRequestItem({ request, compact = false, busy, onProfile, onAccept, onDelete }: { request: FriendRequestRecord; compact?: boolean; busy: boolean; onProfile: () => void; onAccept: () => void; onDelete: () => void }) {
  return <article className={compact ? 'friends-quick-request' : 'friend-request-item'}>
    <button className="friend-update-profile" type="button" data-view-profile={request.userId} onClick={onProfile} aria-label={`Xem hồ sơ ${request.displayName}`}>
      <span className="friend-avatar">{friendInitials(request.displayName)}</span><span><strong>{request.displayName}</strong><small>@{request.username}{compact ? '' : ` · ${friendEventTime(request.createdAt)}`}</small></span>
    </button>
    <span className="friend-request-actions"><button type="button" className="friend-accept-button" data-accept-friend-request={request.id} disabled={busy} onClick={onAccept}>Chấp nhận</button><button type="button" className="friend-delete-button" data-delete-friend-request={request.id} disabled={busy} onClick={onDelete}>Xoá</button></span>
  </article>;
}

export function FriendAcceptanceItem({ item, compact = false, busy, onProfile, onDismiss }: { item: FriendAcceptanceRecord; compact?: boolean; busy: boolean; onProfile: () => void; onDismiss: () => void }) {
  return <article className={`friend-acceptance-item${item.read ? '' : ' is-unread'}`}>
    <button className="friend-acceptance-main" type="button" data-view-profile={item.userId} onClick={onProfile} aria-label={`Xem hồ sơ ${item.displayName}`}>
      <span className="friend-update-icon" aria-hidden="true"><Check /></span><span><strong>{item.displayName} đã chấp nhận lời mời</strong><small>{friendEventTime(item.acceptedAt)}{compact ? '' : ' · Xem trang cá nhân'}</small></span>
    </button>
    <button className="friend-acceptance-dismiss" type="button" data-dismiss-friend-acceptance={item.id} disabled={busy} onClick={onDismiss} aria-label={`Xoá thông báo của ${item.displayName}`} title="Xoá thông báo"><X /></button>
  </article>;
}

export function FriendsEmpty({ search = false, compact = false }: { search?: boolean; compact?: boolean }) {
  return <div className={compact ? 'notification-empty' : 'friends-empty'}>{search ? <UserRound /> : <UserRound />}<strong>{search ? 'Không tìm thấy người liên hệ' : 'Chưa có bạn bè'}</strong><p>{search ? 'Thử tìm bằng tên hiển thị hoặc tài khoản.' : compact ? 'Bảng này vẫn luôn hiển thị để bạn có thể kiểm tra nhanh.' : 'Gửi lời mời từ trang cá nhân của một thành viên.'}</p></div>;
}
