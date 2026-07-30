import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { RemoteeUser } from '../../lib/api';
import { useChatShell } from '../chat/ChatShellContext';
import type { FriendAcceptanceRecord, FriendRecord, FriendRequestRecord } from './friends-api';
import { friendsUnreadCount, onlineFriendCount, recentFriends, sortedFriends, visibleFriendAcceptances } from './friends-model';
import { useFriendMutations, type FriendRequestAction } from './hooks/useFriendMutations';
import { friendsQueryKey, useFriends } from './hooks/useFriends';
import { queryClient } from '../../lib/query-client';
import './friends.css';

export interface FriendsContextValue {
  friends: FriendRecord[];
  visibleFriends: FriendRecord[];
  recentFriends: FriendRecord[];
  incomingRequests: FriendRequestRecord[];
  acceptances: FriendAcceptanceRecord[];
  unreadCount: number;
  onlineCount: number;
  activityVisible: boolean;
  loading: boolean;
  error: unknown;
  quickOpen: boolean;
  sidebarOpen: boolean;
  search: string;
  busyRequestId: number | null;
  busyAcceptanceId: number | null;
  presenceSaving: boolean;
  setSearch: (value: string) => void;
  toggleQuick: () => void;
  closeQuick: () => void;
  openSidebar: () => void;
  closeSidebar: () => void;
  refresh: () => Promise<void>;
  requestAction: (action: FriendRequestAction, requestId: number) => Promise<void>;
  dismissAcceptance: (notificationId: number) => Promise<void>;
  setActivityVisible: (value: boolean) => Promise<void>;
  openProfile: (userId: number) => Promise<void>;
  messageUser: (userId: number) => Promise<void>;
}

const FriendsContext = createContext<FriendsContextValue | null>(null);

export function FriendsProvider({ user: _user, children }: { user: RemoteeUser; children: ReactNode }) {
  const chat = useChatShell();
  const query = useFriends();
  const mutations = useFriendMutations();
  const [quickOpen, setQuickOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const snapshot = query.data;
  const friends = snapshot?.friends ?? [];
  const incomingRequests = snapshot?.incomingRequests ?? [];
  const acceptances = visibleFriendAcceptances(snapshot?.acceptedNotifications ?? []);
  const unreadCount = friendsUnreadCount(snapshot);
  const activityVisible = snapshot?.activityVisible !== false;

  const markAcceptancesRead = useCallback(() => {
    if (acceptances.some((item) => !item.read) && !mutations.markReadMutation.isPending) mutations.markReadMutation.mutate();
  }, [acceptances, mutations.markReadMutation]);

  const closeQuick = useCallback(() => setQuickOpen(false), []);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const closePanels = useCallback(() => {
    setQuickOpen(false);
    setSidebarOpen(false);
  }, []);
  const openSidebar = useCallback(() => {
    chat.closeQuick();
    setQuickOpen(false);
    setSidebarOpen(true);
    markAcceptancesRead();
  }, [chat, markAcceptancesRead]);
  const toggleQuick = useCallback(() => {
    setQuickOpen((current) => {
      const next = !current;
      if (next) {
        chat.closeQuick();
        setSidebarOpen(false);
        markAcceptancesRead();
      }
      return next;
    });
  }, [chat, markAcceptancesRead]);
  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: friendsQueryKey });
    await queryClient.refetchQueries({ queryKey: friendsQueryKey, type: 'active' });
  }, []);
  const requestAction = useCallback(async (action: FriendRequestAction, requestId: number) => {
    await mutations.requestMutation.mutateAsync({ action, requestId });
  }, [mutations.requestMutation]);
  const dismissAcceptance = useCallback(async (notificationId: number) => {
    await mutations.dismissMutation.mutateAsync(notificationId);
  }, [mutations.dismissMutation]);
  const setActivityVisible = useCallback(async (value: boolean) => {
    await mutations.presenceMutation.mutateAsync(value);
  }, [mutations.presenceMutation]);
  const openProfile = useCallback(async (userId: number) => {
    closePanels();
    await window.RemoteeCommandBridge?.openProfile?.(userId);
  }, [closePanels]);
  const messageUser = useCallback(async (userId: number) => {
    closePanels();
    try {
      await window.RemoteeReactScreens?.startDirectChat?.(userId);
    } catch (error) {
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể mở cuộc trò chuyện.', 'error');
    }
  }, [closePanels]);

  useLayoutEffect(() => {
    window.RemoteeFriends = { refresh, openSidebar, closeSidebar, closePanels };
    return () => { delete window.RemoteeFriends; };
  }, [closePanels, closeSidebar, openSidebar, refresh]);

  useEffect(() => {
    document.body.classList.toggle('friends-sidebar-open', sidebarOpen);
    return () => document.body.classList.remove('friends-sidebar-open');
  }, [sidebarOpen]);

  useEffect(() => {
    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (quickOpen && !target.closest?.('#friends-quick-center')) setQuickOpen(false);
      if (sidebarOpen && !target.closest?.('#friends-sidebar') && !target.closest?.('[data-open-friends-sidebar]')) setSidebarOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!quickOpen && !sidebarOpen)) return;
      event.preventDefault();
      closePanels();
      document.querySelector<HTMLElement>('#friends-sidebar-button')?.focus();
    };
    document.addEventListener('click', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('click', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [closePanels, quickOpen, sidebarOpen]);

  useEffect(() => {
    if (!snapshot || !window.matchMedia('(min-width: 1181px)').matches) return;
    markAcceptancesRead();
  }, [markAcceptancesRead, snapshot]);

  const value = useMemo<FriendsContextValue>(() => ({
    friends,
    visibleFriends: sortedFriends(friends, search),
    recentFriends: recentFriends(friends),
    incomingRequests,
    acceptances,
    unreadCount,
    onlineCount: onlineFriendCount(friends),
    activityVisible,
    loading: query.isPending,
    error: query.error,
    quickOpen,
    sidebarOpen,
    search,
    busyRequestId: mutations.requestMutation.isPending ? mutations.requestMutation.variables?.requestId ?? null : null,
    busyAcceptanceId: mutations.dismissMutation.isPending ? mutations.dismissMutation.variables ?? null : null,
    presenceSaving: mutations.presenceMutation.isPending,
    setSearch,
    toggleQuick,
    closeQuick,
    openSidebar,
    closeSidebar,
    refresh,
    requestAction,
    dismissAcceptance,
    setActivityVisible,
    openProfile,
    messageUser,
  }), [acceptances, activityVisible, dismissAcceptance, friends, incomingRequests, messageUser, mutations.dismissMutation.isPending, mutations.dismissMutation.variables, mutations.presenceMutation.isPending, mutations.requestMutation.isPending, mutations.requestMutation.variables?.requestId, openProfile, openSidebar, query.error, query.isPending, quickOpen, refresh, requestAction, search, setActivityVisible, sidebarOpen, toggleQuick, unreadCount, closeQuick, closeSidebar]);

  return <FriendsContext.Provider value={value}>{children}</FriendsContext.Provider>;
}

export function useFriendsShell(): FriendsContextValue {
  const value = useContext(FriendsContext);
  if (!value) throw new Error('useFriendsShell must be used inside FriendsProvider.');
  return value;
}
