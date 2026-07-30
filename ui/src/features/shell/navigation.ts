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
import type { RemoteeUser } from '../../lib/api';

export type ScreenName = 'dashboard' | 'activity' | 'containers' | 'files' | 'security' | 'users' | 'chat' | 'members' | 'profile' | 'settings';
export type NavigationHistoryMode = 'push' | 'replace' | 'none';

export type ScreenRoute = {
  screen: ScreenName;
  profileId: number | null;
  filePath: string;
  fileVolumeId: string;
};

export type NavigationOptions = {
  history?: NavigationHistoryMode;
  profileId?: number;
  filePath?: string;
  fileVolumeId?: string;
};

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

export const screenHeadings: Record<ScreenName, { kicker: string; kickerKey: string; title: string; titleKey: string }> = {
  dashboard: { kicker: 'OVERVIEW', kickerKey: 'screen.dashboard.kicker', title: 'Tổng quan', titleKey: 'screen.dashboard.title' },
  activity: { kicker: 'ACTIVITY', kickerKey: 'screen.activity.kicker', title: 'Hoạt động', titleKey: 'screen.activity.title' },
  containers: { kicker: 'INFRASTRUCTURE', kickerKey: 'screen.containers.kicker', title: 'Docker', titleKey: 'screen.containers.title' },
  files: { kicker: 'STORAGE', kickerKey: 'screen.files.kicker', title: 'Storage', titleKey: 'screen.files.title' },
  security: { kicker: 'SECURITY', kickerKey: 'screen.security.kicker', title: 'Security', titleKey: 'screen.security.title' },
  users: { kicker: 'ACCESS', kickerKey: 'screen.users.kicker', title: 'Access', titleKey: 'screen.users.title' },
  chat: { kicker: 'COLLABORATION', kickerKey: 'screen.chat.kicker', title: 'Nhắn tin', titleKey: 'screen.chat.title' },
  members: { kicker: 'COLLABORATION', kickerKey: 'screen.members.kicker', title: 'Thành viên', titleKey: 'screen.members.title' },
  profile: { kicker: 'ACCOUNT', kickerKey: 'screen.profile.kicker', title: 'Hồ sơ', titleKey: 'screen.profile.title' },
  settings: { kicker: 'PREFERENCES', kickerKey: 'screen.settings.kicker', title: 'Cài đặt', titleKey: 'screen.settings.title' },
};

const navigationItems = navigationGroups.flatMap((group) => group.items).concat(accountNavigation);
const screenPaths = Object.freeze(Object.fromEntries(navigationItems.map((item) => [item.screen, item.href])) as Record<ScreenName, string>);
const screenNames = new Set<ScreenName>(navigationItems.map((item) => item.screen));
const adminOnlyScreens = new Set<ScreenName>(navigationItems.filter((item) => item.adminOnly).map((item) => item.screen));

export function isScreenName(value: unknown): value is ScreenName {
  return typeof value === 'string' && screenNames.has(value as ScreenName);
}

export function canOpenScreen(user: RemoteeUser, screen: ScreenName): boolean {
  return !adminOnlyScreens.has(screen) || user.role === 'admin';
}

export function normalizeFilePath(path = ''): string {
  return String(path || '').replace(/^\/+|\/+$/g, '');
}

export function screenFromPathname(pathname: string): ScreenName | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (normalized === '/') return 'dashboard';
  return navigationItems.find((item) => item.href === normalized)?.screen ?? null;
}

export function routeFromLocation(user: RemoteeUser, location: Pick<Location, 'pathname' | 'search'> = window.location): ScreenRoute {
  const requested = screenFromPathname(location.pathname);
  const screen = requested && canOpenScreen(user, requested) ? requested : 'dashboard';
  const search = new URLSearchParams(location.search);
  const profileValue = Number(search.get('id'));
  const profileId = screen === 'profile' && Number.isSafeInteger(profileValue) && profileValue > 0 ? profileValue : user.id;
  const volumeValue = search.get('volume') || 'samba';
  const fileVolumeId = screen === 'files' && /^[A-Za-z0-9-]{1,80}$/.test(volumeValue) ? volumeValue : 'samba';
  return {
    screen,
    profileId: screen === 'profile' ? profileId : null,
    filePath: screen === 'files' ? normalizeFilePath(search.get('path') || '') : '',
    fileVolumeId,
  };
}

export function routeForScreen(user: RemoteeUser, screen: ScreenName, options: NavigationOptions = {}): ScreenRoute | null {
  if (!canOpenScreen(user, screen)) return null;
  const profileId = Number(options.profileId);
  const volume = String(options.fileVolumeId || 'samba');
  return {
    screen,
    profileId: screen === 'profile' && Number.isSafeInteger(profileId) && profileId > 0 ? profileId : screen === 'profile' ? user.id : null,
    filePath: screen === 'files' ? normalizeFilePath(options.filePath || '') : '',
    fileVolumeId: screen === 'files' && /^[A-Za-z0-9-]{1,80}$/.test(volume) ? volume : 'samba',
  };
}

export function pathForRoute(user: RemoteeUser, route: ScreenRoute): string {
  if (route.screen === 'profile' && route.profileId && route.profileId !== user.id) {
    return `${screenPaths.profile}?id=${encodeURIComponent(route.profileId)}`;
  }
  if (route.screen === 'files') {
    const search = new URLSearchParams();
    if (route.fileVolumeId !== 'samba') search.set('volume', route.fileVolumeId);
    if (route.filePath) search.set('path', route.filePath);
    return `${screenPaths.files}${search.size ? `?${search}` : ''}`;
  }
  return screenPaths[route.screen];
}

export function historyStateForRoute(route: ScreenRoute): ScreenRoute {
  return { ...route };
}

export function routesEqual(left: ScreenRoute | null, right: ScreenRoute): boolean {
  return Boolean(left
    && left.screen === right.screen
    && left.profileId === right.profileId
    && left.filePath === right.filePath
    && left.fileVolumeId === right.fileVolumeId);
}

export function screenFromLocation(): ScreenName {
  return screenFromPathname(window.location.pathname) ?? 'dashboard';
}
