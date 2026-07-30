import type { ProfileFriendAction, ProfileMediaKind, ProfileRecord } from './profile-api';

export function profileDate(value: string): string {
  if (!value) return 'Chưa cập nhật';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return 'Chưa cập nhật';
  return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'vi', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
}

export function profileDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'vi', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
}

export function roleLabel(role: string): string {
  if (role === 'admin') return 'Admin';
  if (role === 'operator') return 'Operator';
  return 'Viewer';
}

export function profileInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

export function profileFriendAction(profile: ProfileRecord): ProfileFriendAction | null {
  if (profile.friendshipStatus === 'pending_sent') return 'cancel';
  if (profile.friendshipStatus === 'pending_received') return 'accept';
  if (profile.friendshipStatus === 'none') return 'send';
  return null;
}

export function friendActionLabel(action: ProfileFriendAction): string {
  if (action === 'send') return 'Kết bạn';
  if (action === 'accept') return 'Chấp nhận lời mời';
  if (action === 'cancel') return 'Huỷ lời mời';
  return 'Từ chối lời mời';
}

export function validateProfileMedia(kind: ProfileMediaKind, file: File): string | null {
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowed.has(file.type)) return 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.';
  const limit = kind === 'avatar' ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
  if (!file.size || file.size > limit) return kind === 'avatar'
    ? 'Ảnh đại diện phải nhỏ hơn hoặc bằng 4 MB.'
    : 'Ảnh bìa phải nhỏ hơn hoặc bằng 8 MB.';
  return null;
}
