import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chatApi } from '../chat-api';
import { markConversationRead } from './useChatConversations';

export function chatMessagesKey(conversationId: number | null) {
  return ['chat', 'messages', conversationId] as const;
}

export function useChatMessages(conversationId: number | null, enabled = true) {
  const queryClient = useQueryClient();
  const lastMarked = useRef<number | null>(null);
  const query = useQuery({
    queryKey: chatMessagesKey(conversationId),
    queryFn: () => chatApi.messages(conversationId!),
    enabled: Boolean(enabled && conversationId),
    staleTime: 1_000,
    refetchInterval: enabled && conversationId ? 3_000 : false,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (!conversationId || !query.data) return;
    if (lastMarked.current !== conversationId) lastMarked.current = conversationId;
    markConversationRead(queryClient, conversationId);
  }, [conversationId, query.data, queryClient]);

  return query;
}
