import type { ChatConversation, ChatMessage } from './chat-api';

export function chatInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

export function chatClock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'vi', today
    ? { hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit' }).format(date);
}

export function chatTypingText(conversation?: ChatConversation | null): string {
  const names = (conversation?.typingUsers ?? []).map((user) => user.displayName.trim()).filter(Boolean);
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} đang nhập…`;
  if (names.length === 2) return `${names[0]} và ${names[1]} đang nhập…`;
  return `${names[0]} và ${names.length - 1} người khác đang nhập…`;
}

export function chatConversationPreview(conversation: ChatConversation): string {
  return chatTypingText(conversation)
    || conversation.lastMessage
    || (conversation.group ? `${conversation.memberCount} thành viên` : 'Chưa có tin nhắn');
}

export function filterChatConversations(conversations: ChatConversation[], query: string): ChatConversation[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return conversations;
  return conversations.filter((conversation) => `${conversation.name} ${conversation.memberNames} ${conversation.lastMessage}`.toLocaleLowerCase().includes(needle));
}

export function chatMessageSignature(messages: ChatMessage[]): string {
  return messages.map((message) => `${message.id}:${message.updatedAt}:${message.revoked}:${message.attachments.map((attachment) => attachment.id).join(',')}`).join('|');
}

export function isImageAttachment(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

export function isVideoAttachment(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('video/');
}

export function isAudioAttachment(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('audio/');
}

export function clampUnread(value: number): string {
  const count = Math.max(0, Number(value) || 0);
  return count > 99 ? '99+' : String(count);
}
