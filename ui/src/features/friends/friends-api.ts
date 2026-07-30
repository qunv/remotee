import { apiRequest } from '../../lib/api';

export interface FriendRecord {
  id: number;
  username: string;
  displayName: string;
  online: boolean;
  lastSeenAt: string;
}

export interface FriendRequestRecord {
  id: number;
  userId: number;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface FriendAcceptanceRecord {
  id: number;
  userId: number;
  username: string;
  displayName: string;
  acceptedAt: string;
  read: boolean;
}

export interface FriendsSnapshot {
  activityVisible: boolean;
  friends: FriendRecord[];
  incomingRequests: FriendRequestRecord[];
  acceptedNotifications: FriendAcceptanceRecord[];
  unreadCount: number;
}

export const friendsApi = {
  snapshot: () => apiRequest<FriendsSnapshot>('/api/chat/friends'),
  acceptRequest: (requestId: number) => apiRequest<{ accepted: boolean }>(`/api/friends/requests/${requestId}/accept`, { method: 'POST' }),
  deleteRequest: (requestId: number) => apiRequest<{ deleted: boolean }>(`/api/friends/requests/${requestId}`, { method: 'DELETE' }),
  markNotificationsRead: () => apiRequest<{ read: boolean }>('/api/friends/notifications/read', { method: 'POST' }),
  dismissNotification: (notificationId: number) => apiRequest<{ deleted: boolean }>(`/api/friends/notifications/${notificationId}`, { method: 'DELETE' }),
  updatePresence: (activityVisible: boolean) => apiRequest<{ activityVisible: boolean }>('/api/chat/presence', {
    method: 'PUT',
    body: JSON.stringify({ activityVisible }),
  }),
};
