import type { RemoteeUser } from '../../lib/api';
import type { ScreenName, ScreenRoute } from './navigation';

export interface ScreenLifecycleAdapter {
  mountDashboard: (container: HTMLElement, user: RemoteeUser) => void;
  unmountDashboard: () => void;
  refreshDashboard: () => Promise<void>;
  mountContainers: (container: HTMLElement, user: RemoteeUser) => void;
  unmountContainers: () => void;
  refreshContainers: () => Promise<void>;
  focusContainer: (name: string) => void;
  openStack: (id: number) => void;
  runContainerAction: (id: string, action: 'start' | 'stop' | 'restart' | 'remove', name?: string) => Promise<boolean>;
  mountFiles: (container: HTMLElement, user: RemoteeUser) => void;
  unmountFiles: () => void;
  refreshFiles: () => Promise<void>;
  navigateFiles: (volume: string, path: string, highlight?: string) => void;
  previewFile: (volume: string, path: string) => void;
  shareFile: (item: { name: string; path: string; directory: boolean; size: number; modifiedAt: string; type?: string }) => void;
  mountChat: (container: HTMLElement, user: RemoteeUser) => void;
  unmountChat: () => void;
  refreshChat: () => Promise<void>;
  openChatConversation: (id: number) => void;
  openChatPip: (id: number) => void;
  startDirectChat: (userId: number) => Promise<number>;
  mountMembers: (container: HTMLElement, user: RemoteeUser) => void;
  unmountMembers: () => void;
  refreshMembers: () => Promise<void>;
  mountProfile: (container: HTMLElement, user: RemoteeUser, profileId: number) => void;
  unmountProfile: () => void;
  refreshProfile: () => Promise<void>;
  mountAccess: (container: HTMLElement, user: RemoteeUser) => void;
  unmountAccess: () => void;
  refreshAccess: () => Promise<void>;
  mountActivity: (container: HTMLElement, user: RemoteeUser) => void;
  unmountActivity: () => void;
  refreshActivity: () => Promise<void>;
  mountSettings: (container: HTMLElement, user: RemoteeUser) => void;
  unmountSettings: () => void;
  refreshSettings: () => Promise<void>;
  mountSecurity: (container: HTMLElement, user: RemoteeUser) => void;
  unmountSecurity: () => void;
  refreshSecurity: () => Promise<void>;
}

export function mountScreen(adapter: ScreenLifecycleAdapter, container: HTMLElement, user: RemoteeUser, route: ScreenRoute): void {
  switch (route.screen) {
    case 'dashboard': adapter.mountDashboard(container, user); break;
    case 'containers': adapter.mountContainers(container, user); break;
    case 'files': adapter.mountFiles(container, user); break;
    case 'chat': adapter.mountChat(container, user); break;
    case 'members': adapter.mountMembers(container, user); break;
    case 'profile': adapter.mountProfile(container, user, route.profileId || user.id); break;
    case 'users': adapter.mountAccess(container, user); break;
    case 'activity': adapter.mountActivity(container, user); break;
    case 'settings': adapter.mountSettings(container, user); break;
    case 'security': adapter.mountSecurity(container, user); break;
  }
}

export function unmountScreen(adapter: ScreenLifecycleAdapter, screen: ScreenName): void {
  switch (screen) {
    case 'dashboard': adapter.unmountDashboard(); break;
    case 'containers': adapter.unmountContainers(); break;
    case 'files': adapter.unmountFiles(); break;
    case 'chat': adapter.unmountChat(); break;
    case 'members': adapter.unmountMembers(); break;
    case 'profile': adapter.unmountProfile(); break;
    case 'users': adapter.unmountAccess(); break;
    case 'activity': adapter.unmountActivity(); break;
    case 'settings': adapter.unmountSettings(); break;
    case 'security': adapter.unmountSecurity(); break;
  }
}

export async function refreshScreen(adapter: ScreenLifecycleAdapter, screen: ScreenName): Promise<void> {
  switch (screen) {
    case 'dashboard': await adapter.refreshDashboard(); break;
    case 'containers': await adapter.refreshContainers(); break;
    case 'files': await adapter.refreshFiles(); break;
    case 'chat': await adapter.refreshChat(); break;
    case 'members': await adapter.refreshMembers(); break;
    case 'profile': await adapter.refreshProfile(); break;
    case 'users': await adapter.refreshAccess(); break;
    case 'activity': await adapter.refreshActivity(); break;
    case 'settings': await adapter.refreshSettings(); break;
    case 'security': await adapter.refreshSecurity(); break;
  }
}
