import type { AccessRole, AccessUser, ManagedSite } from './access-api';

export const permissionRows = [
  { capability: 'Xem infrastructure và metrics', admin: true, operator: true, viewer: true },
  { capability: 'Start, restart và deploy workloads', admin: true, operator: true, viewer: false },
  { capability: 'Quản lý files và archive jobs', admin: true, operator: true, viewer: false },
  { capability: 'Quản lý users và sites', admin: true, operator: false, viewer: false },
  { capability: 'Network policy, vault và audit', admin: true, operator: false, viewer: false },
] as const;

export function roleLabel(role: AccessRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'operator') return 'Operator';
  return 'Viewer';
}

export function roleDescription(role: AccessRole): string {
  if (role === 'admin') return 'Toàn quyền quản trị và mọi site';
  if (role === 'operator') return 'Vận hành workload trong site được cấp';
  return 'Chỉ xem tài nguyên trong site được cấp';
}

export function formatAccessDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'vi', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
}

export function accessSummary(users: AccessUser[]) {
  return {
    total: users.length,
    administrators: users.filter((user) => user.role === 'admin').length,
    active: users.filter((user) => user.active).length,
    scoped: users.filter((user) => user.role !== 'admin' && user.siteKeys.length > 0).length,
  };
}

export function filterAccessUsers(users: AccessUser[], query: string): AccessUser[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return users;
  return users.filter((user) => [
    user.displayName, user.username, user.role, user.status,
    user.hometown, user.education, ...user.siteKeys,
  ].join(' ').toLocaleLowerCase().includes(needle));
}

export function activeSiteChoices(sites: ManagedSite[]): ManagedSite[] {
  return sites.filter((site) => site.active).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export function siteScopeLabel(user: AccessUser): string {
  if (user.role === 'admin') return 'Tất cả sites';
  if (!user.siteKeys.length) return 'Chưa cấp site';
  return user.siteKeys.join(', ');
}
