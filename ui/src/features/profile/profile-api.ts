import { apiRequest } from '../../lib/api';
import type { MemberProfile } from '../members/members-api';

export type ProfileMediaKind = 'avatar' | 'cover';
export type ProfileFriendAction = 'send' | 'accept' | 'cancel' | 'decline';
export type ProfileRecord = MemberProfile;

export interface ProfileUpdateInput {
  displayName: string;
  dateOfBirth: string;
  hometown: string;
  description: string;
  education: string;
}

export interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
}

export const profileApi = {
  get: (id: number) => apiRequest<{ profile: ProfileRecord }>(`/api/profiles/${id}`),
  update: (input: ProfileUpdateInput) => apiRequest<{ profile: ProfileRecord }>('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(input),
  }),
  uploadMedia: (kind: ProfileMediaKind, file: File) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file, file.name);
    return apiRequest<{ kind: ProfileMediaKind; url: string }>('/api/profile/media', {
      method: 'POST',
      body: form,
    });
  },
  removeMedia: (kind: ProfileMediaKind) => apiRequest<{ ok: boolean; kind: ProfileMediaKind }>(`/api/profile/media/${kind}`, { method: 'DELETE' }),
  changePassword: (input: PasswordChangeInput) => apiRequest<{ ok: boolean }>('/api/profile/password', {
    method: 'PUT',
    body: JSON.stringify(input),
  }),
  sendFriendRequest: (userId: number) => apiRequest<{ created: boolean }>('/api/friends/requests', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  }),
  acceptFriendRequest: (requestId: number) => apiRequest<{ accepted: boolean }>(`/api/friends/requests/${requestId}/accept`, { method: 'POST' }),
  deleteFriendRequest: (requestId: number) => apiRequest<{ deleted: boolean }>(`/api/friends/requests/${requestId}`, { method: 'DELETE' }),
};
