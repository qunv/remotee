import { apiRequest } from '../../lib/api';

export interface ChatTypingUser {
  id: number;
  displayName: string;
}

export interface ChatConversation {
  id: number;
  name: string;
  group: boolean;
  owner: boolean;
  memberCount: number;
  memberNames: string;
  lastMessage: string;
  lastMessageAt: string;
  lastMessageId: number;
  lastSenderId: number;
  lastSenderName: string;
  unreadCount: number;
  typingUsers: ChatTypingUser[];
}

export interface ChatConversationsResponse {
  conversations: ChatConversation[];
  unreadCount: number;
}

export interface ChatUser {
  id: number;
  username: string;
  displayName: string;
}

export interface ChatAttachment {
  id: number;
  source: 'upload' | 'samba' | string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  downloadUrl: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  content: string;
  edited: boolean;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
  attachments: ChatAttachment[];
}

export interface ChatMessagesResponse {
  messages: ChatMessage[];
}

export interface ChatStorageAttachment {
  path: string;
  name: string;
  size: number;
}

export interface SendChatMessageInput {
  conversationId: number;
  content: string;
  files: File[];
  storageFiles: ChatStorageAttachment[];
}

export const chatApi = {
  users: () => apiRequest<{ users: ChatUser[] }>('/api/chat/users'),
  conversations: () => apiRequest<ChatConversationsResponse>('/api/chat/conversations'),
  messages: (conversationId: number) => apiRequest<ChatMessagesResponse>(`/api/chat/conversations/${conversationId}/messages`),
  createConversation: (memberIds: number[], name: string) => apiRequest<{ id: number }>('/api/chat/conversations', {
    method: 'POST',
    body: JSON.stringify({ memberIds, name }),
  }),
  typing: (conversationId: number, typing: boolean) => apiRequest<{ typing: boolean }>(`/api/chat/conversations/${conversationId}/typing`, {
    method: 'PUT',
    body: JSON.stringify({ typing }),
  }),
  sendMessage: ({ conversationId, content, files, storageFiles }: SendChatMessageInput) => {
    const sambaPaths = storageFiles.map((file) => file.path);
    if (files.length) {
      const form = new FormData();
      form.append('content', content);
      form.append('sambaPaths', JSON.stringify(sambaPaths));
      files.forEach((file) => form.append('files', file, file.name));
      return apiRequest<{ id: number }>(`/api/chat/conversations/${conversationId}/uploads`, {
        method: 'POST',
        body: form,
      });
    }
    return apiRequest<{ id: number }>(`/api/chat/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content, sambaPaths }),
    });
  },
  editMessage: (id: number, content: string) => apiRequest<{ ok: boolean }>(`/api/chat/messages/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  }),
  hideMessage: (id: number) => apiRequest<{ ok: boolean }>(`/api/chat/messages/${id}`, { method: 'DELETE' }),
  revokeMessage: (id: number) => apiRequest<{ ok: boolean }>(`/api/chat/messages/${id}/revoke`, { method: 'POST' }),
};
