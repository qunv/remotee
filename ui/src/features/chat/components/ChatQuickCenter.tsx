import { MessageSquare } from 'lucide-react';
import { chatClock, chatConversationPreview, clampUnread } from '../chat-model';
import { useChatShell } from '../ChatShellContext';
import { ChatAvatar } from './ChatAvatar';

export function ChatQuickCenter() {
  const chat = useChatShell();
  const openFullChat = async () => {
    chat.closeQuick();
    await window.RemoteeCommandBridge?.navigate?.('chat');
  };
  return (
    <div id="chat-quick-center" className="notification-center chat-quick-center">
      <button id="chat-quick-button" className={`notification-button${chat.unreadCount ? ' has-unread' : ''}`} type="button" aria-label="Tin nhắn" aria-controls="chat-quick-panel" aria-expanded={chat.quickOpen} onClick={(event) => { event.stopPropagation(); window.RemoteeFriends?.closePanels?.(); chat.toggleQuick(); }}>
        <MessageSquare aria-hidden="true" />
        {chat.unreadCount > 0 ? <span id="chat-topbar-badge" className="topbar-message-badge">{clampUnread(chat.unreadCount)}</span> : null}
      </button>
      <section id="chat-quick-panel" className={`notification-panel chat-quick-panel${chat.quickOpen ? '' : ' hidden'}`} aria-labelledby="chat-quick-title">
        <div className="notification-heading"><div><p className="eyebrow">MESSAGES</p><h3 id="chat-quick-title">Tin nhắn</h3></div><span id="chat-quick-unread" className="notification-unread-label">{chat.unreadCount} mới</span></div>
        <div id="chat-quick-list" className="chat-quick-list">
          {chat.loading ? <div className="notification-empty"><strong>Đang tải hội thoại…</strong></div> : null}
          {chat.error ? <div className="notification-empty"><strong>Không thể tải tin nhắn.</strong><button className="button button-secondary button-small" type="button" onClick={chat.refresh}>Thử lại</button></div> : null}
          {!chat.loading && !chat.error && !chat.conversations.length ? <div className="notification-empty"><MessageSquare /><strong>Chưa có cuộc trò chuyện</strong><p>Nhắn trực tiếp từ danh sách người dùng để bắt đầu.</p></div> : null}
          {chat.conversations.slice(0, 8).map((conversation) => (
            <button className="chat-quick-item" type="button" data-open-chat-pip={conversation.id} onClick={() => chat.openPip(conversation.id)} key={conversation.id}>
              <ChatAvatar name={conversation.name} group={conversation.group} />
              <span><strong>{conversation.name}</strong><small className={conversation.typingUsers.length ? 'is-typing' : ''}>{chatConversationPreview(conversation)}</small></span>
              <span className="chat-quick-meta"><time>{chatClock(conversation.lastMessageAt)}</time>{conversation.unreadCount > 0 ? <b>{clampUnread(conversation.unreadCount)}</b> : null}</span>
            </button>
          ))}
        </div>
        <div className="notification-footer"><button className="notification-show-all" type="button" data-open-full-chat onClick={() => void openFullChat()}>Xem tất cả tin nhắn</button></div>
      </section>
    </div>
  );
}
