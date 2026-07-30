import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RemoteeUser } from '../../lib/api';
import type { ChatAttachment, ChatConversation } from './chat-api';
import { useChatConversations } from './hooks/useChatConversations';
import { FloatingChat } from './components/FloatingChat';
import { ImageLightbox } from './components/ImageLightbox';
import './chat.css';

export interface ChatShellValue {
  conversations: ChatConversation[];
  unreadCount: number;
  loading: boolean;
  error: unknown;
  quickOpen: boolean;
  pipId: number | null;
  minimizedIds: number[];
  toggleQuick: () => void;
  closeQuick: () => void;
  openPip: (id: number) => void;
  closePip: () => void;
  minimizePip: () => void;
  restoreBubble: (id: number) => void;
  refresh: () => void;
  openImage: (attachment: ChatAttachment) => void;
}

const ChatShellContext = createContext<ChatShellValue | null>(null);

export function ChatShellProvider({ user, children }: { user: RemoteeUser; children: ReactNode }) {
  const conversationsQuery = useChatConversations();
  const conversations = conversationsQuery.data?.conversations ?? [];
  const [quickOpen, setQuickOpen] = useState(false);
  const [pipId, setPipId] = useState<number | null>(null);
  const [minimizedIds, setMinimizedIds] = useState<number[]>([]);
  const [activePageConversation, setActivePageConversation] = useState<number | null>(null);
  const [imageAttachment, setImageAttachment] = useState<ChatAttachment | null>(null);
  const previousMessages = useRef<Map<number, number> | null>(null);

  const openPip = useCallback((id: number) => {
    setQuickOpen(false);
    setMinimizedIds((current) => current.filter((item) => item !== id).concat(pipId && pipId !== id ? [pipId] : []).filter((item, index, all) => all.indexOf(item) === index));
    setPipId(id);
  }, [pipId]);
  const closePip = useCallback(() => setPipId(null), []);
  const minimizePip = useCallback(() => {
    if (!pipId) return;
    setMinimizedIds((current) => [...current.filter((id) => id !== pipId), pipId]);
    setPipId(null);
  }, [pipId]);
  const restoreBubble = useCallback((id: number) => {
    setMinimizedIds((current) => current.filter((item) => item !== id));
    openPip(id);
  }, [openPip]);
  const refresh = useCallback(() => { void conversationsQuery.refetch(); }, [conversationsQuery]);

  useEffect(() => {
    const open = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
      if (Number.isFinite(id) && id > 0) openPip(id);
    };
    const active = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number | null }>).detail?.id);
      setActivePageConversation(Number.isFinite(id) && id > 0 ? id : null);
    };
    window.addEventListener('remotee-react-chat-open-pip', open);
    window.addEventListener('remotee-react-chat-active-conversation', active);
    return () => {
      window.removeEventListener('remotee-react-chat-open-pip', open);
      window.removeEventListener('remotee-react-chat-active-conversation', active);
    };
  }, [openPip]);

  useEffect(() => {
    setMinimizedIds((current) => current.filter((id) => conversations.some((conversation) => conversation.id === id)));
    if (pipId && !conversations.some((conversation) => conversation.id === pipId)) setPipId(null);
    const previous = previousMessages.current;
    if (previous) {
      conversations.forEach((conversation) => {
        const oldMessageId = previous.get(conversation.id) ?? 0;
        const incoming = conversation.lastMessageId > oldMessageId
          && conversation.lastSenderId !== user.id
          && conversation.unreadCount > 0
          && conversation.id !== pipId
          && conversation.id !== activePageConversation;
        if (incoming) {
          window.RemoteeCommandBridge?.notifyChat?.({
            conversationId: conversation.id,
            lastMessageId: conversation.lastMessageId,
            title: `${conversation.lastSenderName || conversation.name} gửi tin nhắn`,
            message: conversation.lastMessage || 'Đã gửi tệp đính kèm',
            createdAt: conversation.lastMessageAt,
          });
        }
      });
    }
    previousMessages.current = new Map(conversations.map((conversation) => [conversation.id, conversation.lastMessageId]));
  }, [activePageConversation, conversations, pipId, user.id]);

  useEffect(() => {
    const closeOnOutside = (event: MouseEvent) => {
      if (quickOpen && !(event.target as Element).closest?.('#chat-quick-center')) setQuickOpen(false);
    };
    document.addEventListener('click', closeOnOutside);
    return () => document.removeEventListener('click', closeOnOutside);
  }, [quickOpen]);

  const value = useMemo<ChatShellValue>(() => ({
    conversations,
    unreadCount: conversationsQuery.data?.unreadCount ?? 0,
    loading: conversationsQuery.isPending,
    error: conversationsQuery.error,
    quickOpen,
    pipId,
    minimizedIds,
    toggleQuick: () => setQuickOpen((current) => !current),
    closeQuick: () => setQuickOpen(false),
    openPip,
    closePip,
    minimizePip,
    restoreBubble,
    refresh,
    openImage: setImageAttachment,
  }), [closePip, conversations, conversationsQuery.data?.unreadCount, conversationsQuery.error, conversationsQuery.isPending, minimizedIds, minimizePip, openPip, pipId, quickOpen, refresh, restoreBubble]);

  return (
    <ChatShellContext.Provider value={value}>
      {children}
      <FloatingChat user={user} chat={value} />
      <ImageLightbox attachment={imageAttachment} onClose={() => setImageAttachment(null)} />
    </ChatShellContext.Provider>
  );
}

export function useChatShell(): ChatShellValue {
  const value = useContext(ChatShellContext);
  if (!value) throw new Error('useChatShell must be used inside ChatShellProvider.');
  return value;
}
