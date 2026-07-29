import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Boxes,
  Clock3,
  Folder,
  MessageSquare,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
} from 'lucide-react';

export type ScreenName = 'dashboard' | 'activity' | 'containers' | 'files' | 'security' | 'users' | 'chat' | 'members' | 'profile' | 'settings';

export type NavigationItem = {
  screen: ScreenName;
  href: string;
  label: string;
  translationKey: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  badgeId?: string;
};

export type NavigationGroup = {
  id: string;
  label: string;
  translationKey: string;
  items: NavigationItem[];
};

export const navigationGroups: NavigationGroup[] = [
  {
    id: 'nav-monitor-label',
    label: 'Monitor',
    translationKey: 'nav.monitor',
    items: [
      { screen: 'dashboard', href: '/dashboard', label: 'Tổng quan', translationKey: 'nav.overview', icon: Activity },
      { screen: 'activity', href: '/activity', label: 'Hoạt động', translationKey: 'nav.activity', icon: Clock3, adminOnly: true },
    ],
  },
  {
    id: 'nav-infrastructure-label',
    label: 'Infrastructure',
    translationKey: 'nav.infrastructure',
    items: [
      { screen: 'containers', href: '/containers', label: 'Docker', translationKey: 'nav.docker', icon: Boxes },
      { screen: 'files', href: '/files', label: 'Storage', translationKey: 'nav.storage', icon: Folder },
    ],
  },
  {
    id: 'nav-access-label',
    label: 'Access & Security',
    translationKey: 'nav.accessSecurity',
    items: [
      { screen: 'security', href: '/security', label: 'Security', translationKey: 'nav.security', icon: ShieldCheck },
      { screen: 'users', href: '/users', label: 'Access', translationKey: 'nav.access', icon: Users, adminOnly: true },
    ],
  },
  {
    id: 'nav-collaboration-label',
    label: 'Collaboration',
    translationKey: 'nav.collaboration',
    items: [
      { screen: 'chat', href: '/chat', label: 'Nhắn tin', translationKey: 'nav.messages', icon: MessageSquare, badgeId: 'chat-nav-badge' },
      { screen: 'members', href: '/members', label: 'Thành viên', translationKey: 'nav.members', icon: Users },
    ],
  },
];

export const accountNavigation: NavigationItem[] = [
  { screen: 'profile', href: '/profile', label: 'Hồ sơ', translationKey: 'nav.profile', icon: UserCircle },
  { screen: 'settings', href: '/settings', label: 'Cài đặt', translationKey: 'nav.settings', icon: Settings },
];

export const screenHeadings: Record<ScreenName, { kicker: string; title: string }> = {
  dashboard: { kicker: 'OVERVIEW', title: 'Tổng quan' },
  activity: { kicker: 'ACTIVITY', title: 'Hoạt động' },
  containers: { kicker: 'INFRASTRUCTURE', title: 'Docker' },
  files: { kicker: 'STORAGE', title: 'Storage' },
  security: { kicker: 'SECURITY', title: 'Security' },
  users: { kicker: 'ACCESS', title: 'Access' },
  chat: { kicker: 'COLLABORATION', title: 'Nhắn tin' },
  members: { kicker: 'COLLABORATION', title: 'Thành viên' },
  profile: { kicker: 'ACCOUNT', title: 'Hồ sơ' },
  settings: { kicker: 'PREFERENCES', title: 'Cài đặt' },
};

export function screenFromLocation(): ScreenName {
  const normalized = window.location.pathname.replace(/\/+$/, '') || '/';
  const match = navigationGroups
    .flatMap((group) => group.items)
    .concat(accountNavigation)
    .find((item) => item.href === normalized);
  return match?.screen ?? 'dashboard';
}
