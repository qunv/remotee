import { useQuery, type QueryClient } from '@tanstack/react-query';
import { chatApi, type ChatConversationsResponse } from '../chat-api';

export const chatConversationsKey = ['chat', 'conversations'] as const;

export function useChatConversations(enabled = true) {
  return useQuery({
    queryKey: chatConversationsKey,
    queryFn: chatApi.conversations,
    enabled,
    staleTime: 2_000,
    refetchInterval: enabled ? 5_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function markConversationRead(queryClient: QueryClient, conversationId: number): void {
  queryClient.setQueryData<ChatConversationsResponse>(chatConversationsKey, (current) => {
    if (!current) return current;
    const conversations = current.conversations.map((conversation) => conversation.id === conversationId
      ? { ...conversation, unreadCount: 0 }
      : conversation);
    return {
      conversations,
      unreadCount: conversations.reduce((total, conversation) => total + Math.max(0, Number(conversation.unreadCount) || 0), 0),
    };
  });
}
