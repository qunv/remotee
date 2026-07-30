import { useMutation, useQueryClient } from '@tanstack/react-query';
import { chatApi, type SendChatMessageInput } from '../chat-api';
import { chatConversationsKey } from './useChatConversations';
import { chatMessagesKey } from './useChatMessages';

export function useChatMutations() {
  const queryClient = useQueryClient();
  const refreshConversation = async (conversationId?: number) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: chatConversationsKey }),
      conversationId ? queryClient.invalidateQueries({ queryKey: chatMessagesKey(conversationId) }) : Promise.resolve(),
    ]);
  };

  const createConversation = useMutation({
    mutationFn: ({ memberIds, name }: { memberIds: number[]; name: string }) => chatApi.createConversation(memberIds, name),
    onSuccess: async () => refreshConversation(),
  });
  const sendMessage = useMutation({
    mutationFn: (input: SendChatMessageInput) => chatApi.sendMessage(input),
    onSuccess: async (_, input) => refreshConversation(input.conversationId),
  });
  const editMessage = useMutation({
    mutationFn: ({ id, content, conversationId }: { id: number; content: string; conversationId: number }) => chatApi.editMessage(id, content),
    onSuccess: async (_, input) => refreshConversation(input.conversationId),
  });
  const hideMessage = useMutation({
    mutationFn: ({ id, conversationId }: { id: number; conversationId: number }) => chatApi.hideMessage(id),
    onSuccess: async (_, input) => refreshConversation(input.conversationId),
  });
  const revokeMessage = useMutation({
    mutationFn: ({ id, conversationId }: { id: number; conversationId: number }) => chatApi.revokeMessage(id),
    onSuccess: async (_, input) => refreshConversation(input.conversationId),
  });

  return {
    createConversation,
    sendMessage,
    editMessage,
    hideMessage,
    revokeMessage,
    refreshConversation,
  };
}
