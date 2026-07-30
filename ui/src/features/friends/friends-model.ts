import type { FriendAcceptanceRecord, FriendRecord, FriendsSnapshot } from './friends-api';

export const friendAcceptanceLifetimeMs = 2 * 60 * 60 * 1000;

export function visibleFriendAcceptances(items: FriendAcceptanceRecord[], now = Date.now()): FriendAcceptanceRecord[] {
  const cutoff = now - friendAcceptanceLifetimeMs;
  return items.filter((item) => {
    const acceptedAt = new Date(item.acceptedAt || '').getTime();
    return Number.isFinite(acceptedAt) && acceptedAt >= cutoff;
  });
}

export function sortedFriends(items: FriendRecord[], query = ''): FriendRecord[] {
  const normalized = query.trim().toLocaleLowerCase();
  return [...items]
    .sort((left, right) => Number(right.online) - Number(left.online)
      || (new Date(right.lastSeenAt || 0).getTime() || 0) - (new Date(left.lastSeenAt || 0).getTime() || 0)
      || left.displayName.localeCompare(right.displayName))
    .filter((friend) => `${friend.displayName} ${friend.username}`.toLocaleLowerCase().includes(normalized));
}

export function recentFriends(items: FriendRecord[], limit = 6): FriendRecord[] {
  return sortedFriends(items).slice(0, limit);
}

export function onlineFriendCount(items: FriendRecord[]): number {
  return items.filter((friend) => friend.online).length;
}

export function friendsUnreadCount(snapshot: FriendsSnapshot | undefined): number {
  if (!snapshot) return 0;
  return snapshot.incomingRequests.length + visibleFriendAcceptances(snapshot.acceptedNotifications).filter((item) => !item.read).length;
}

export function friendInitials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || '?';
}

export function friendPresenceLabel(friend: FriendRecord): string {
  if (friend.online) return 'Đang hoạt động';
  const time = new Date(friend.lastSeenAt || '').getTime();
  if (!Number.isFinite(time)) return 'Chưa có hoạt động gần đây';
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return 'Vừa hoạt động';
  if (seconds < 3600) return `Hoạt động ${Math.floor(seconds / 60)} phút trước`;
  if (seconds < 86400) return `Hoạt động ${Math.floor(seconds / 3600)} giờ trước`;
  return `Hoạt động ${new Date(time).toLocaleString()}`;
}

export function friendEventTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Không xác định' : date.toLocaleString();
}
