import type { MemberProfile } from './members-api';

export function filterMembers(items: MemberProfile[], query: string): MemberProfile[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return items;
  return items.filter((member) => [member.displayName, member.username, member.hometown, member.education, member.description]
    .some((value) => String(value || '').toLocaleLowerCase().includes(needle)));
}

export function memberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

export function roleLabel(role: string): string {
  if (role === 'admin') return 'Admin';
  if (role === 'operator') return 'Operator';
  return 'Viewer';
}

export function friendshipLabel(status: string): string {
  if (status === 'self') return 'Bạn';
  if (status === 'friend') return 'Bạn bè';
  if (status === 'pending_sent') return 'Đã gửi lời mời';
  if (status === 'pending_received') return 'Đang chờ bạn phản hồi';
  return 'Thành viên';
}

export function friendshipTone(status: string): 'primary' | 'success' | 'warning' | 'neutral' {
  if (status === 'self') return 'primary';
  if (status === 'friend') return 'success';
  if (status === 'pending_sent' || status === 'pending_received') return 'warning';
  return 'neutral';
}
