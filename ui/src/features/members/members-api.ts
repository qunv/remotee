import { apiRequest } from '../../lib/api';

export type FriendshipStatus = 'self' | 'friend' | 'pending_sent' | 'pending_received' | 'none' | string;

export interface MemberProfile {
  id: number;
  username: string;
  displayName: string;
  role: string;
  dateOfBirth: string;
  hometown: string;
  description: string;
  education: string;
  createdAt: string;
  updatedAt: string;
  friendshipStatus: FriendshipStatus;
  friendshipRequestId: number;
  avatarUrl: string;
  coverUrl: string;
}

export interface MembersResponse {
  items: MemberProfile[];
}

export const membersApi = {
  list: () => apiRequest<MembersResponse>('/api/profiles'),
  sendFriendRequest: (userId: number) => apiRequest<{ created: boolean }>('/api/friends/requests', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  }),
  acceptFriendRequest: (requestId: number) => apiRequest<{ accepted: boolean }>(`/api/friends/requests/${requestId}/accept`, { method: 'POST' }),
  deleteFriendRequest: (requestId: number) => apiRequest<{ deleted: boolean }>(`/api/friends/requests/${requestId}`, { method: 'DELETE' }),
};
