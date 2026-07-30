import { Expand, Minus, X } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import type { ChatShellValue } from '../ChatShellContext';
import { useChatMessages } from '../hooks/useChatMessages';
import { useChatMutations } from '../hooks/useChatMutations';
import { ChatAvatar } from './ChatAvatar';
import { MessageComposer } from './MessageComposer';
import { MessageTimeline } from './MessageTimeline';

export function FloatingChat({ user, chat }: { user: RemoteeUser; chat: ChatShellValue }) {
  const conversation = chat.conversations.find((item) => item.id === chat.pipId) ?? null;
  const messagesQuery = useChatMessages(chat.pipId, Boolean(chat.pipId));
  const mutations = useChatMutations();
  const expand = async () => {
    const id = chat.pipId;
    if (!id) return;
    chat.closePip();
    await window.RemoteeCommandBridge?.navigate?.('chat');
    window.RemoteeReactScreens?.openChatConversation?.(id);
  };
  const send = async (input: Parameters<typeof mutations.sendMessage.mutateAsync>[0]) => {
    await mutations.sendMessage.mutateAsync(input);
  };
  return (
    <>
      {chat.pipId ? (
        <aside id="chat-pip" className="chat-pip" data-conversation-id={chat.pipId} aria-label="Cửa sổ trò chuyện thu nhỏ">
          <header className="chat-pip-heading">
            <ChatAvatar name={conversation?.name || '?'} group={conversation?.group} />
            <div><strong id="chat-pip-name">{conversation?.name || 'Cuộc trò chuyện'}</strong><small id="chat-pip-members">{conversation ? conversation.group ? `${conversation.memberCount} thành viên` : conversation.memberNames : 'Đang tải…'}</small></div>
            <button id="chat-pip-expand" type="button" onClick={() => void expand()} title="Mở toàn màn hình" aria-label="Mở cuộc trò chuyện đầy đủ"><Expand /></button>
            <button id="chat-pip-minimize" type="button" onClick={chat.minimizePip} title="Thu nhỏ thành bong bóng" aria-label="Thu nhỏ cuộc trò chuyện thành bong bóng"><Minus /></button>
            <button id="chat-pip-close" type="button" onClick={chat.closePip} title="Đóng" aria-label="Đóng trò chuyện"><X /></button>
          </header>
          <MessageTimeline
            conversation={conversation}
            messages={messagesQuery.data?.messages ?? []}
            currentUserId={user.id}
            loading={messagesQuery.isPending}
            error={messagesQuery.error}
            onRetry={() => void messagesQuery.refetch()}
            onEdit={() => undefined}
            onHide={() => undefined}
            onRevoke={() => undefined}
            onOpenImage={chat.openImage}
            compact
          />
          {conversation?.typingUsers.length ? <div id="chat-pip-typing-indicator" className="chat-typing-indicator chat-pip-typing-indicator" role="status" aria-live="polite">{conversation.typingUsers.map((typingUser) => typingUser.displayName).join(', ')} đang nhập…</div> : null}
          <MessageComposer conversationId={chat.pipId} busy={mutations.sendMessage.isPending} onSend={send} compact />
        </aside>
      ) : null}
      {chat.minimizedIds.length ? (
        <div id="chat-bubbles" className={`chat-bubbles${chat.pipId ? ' has-open-pip' : ''}`} aria-label="Các cuộc trò chuyện đã thu nhỏ">
          {chat.minimizedIds.map((id) => {
            const item = chat.conversations.find((conversationItem) => conversationItem.id === id);
            if (!item) return null;
            return <button className="chat-bubble-button" type="button" data-chat-bubble={item.id} onClick={() => chat.restoreBubble(item.id)} title={`Mở ${item.name}`} aria-label={`Mở ${item.name}`} key={item.id}><ChatAvatar name={item.name} group={item.group} />{item.unreadCount > 0 ? <b>{item.unreadCount > 99 ? '99+' : item.unreadCount}</b> : null}</button>;
          })}
        </div>
      ) : null}
    </>
  );
}
