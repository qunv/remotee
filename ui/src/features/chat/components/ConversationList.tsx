import { Inbox, LoaderCircle } from 'lucide-react';
import { SearchField } from '../../../components/ui';
import type { ChatConversation } from '../chat-api';
import { chatClock, chatConversationPreview, clampUnread, filterChatConversations } from '../chat-model';
import { ChatAvatar } from './ChatAvatar';

export function ConversationList({ conversations, selectedId, unreadCount, query, loading, error, onQuery, onSelect, onRetry }: {
  conversations: ChatConversation[];
  selectedId: number | null;
  unreadCount: number;
  query: string;
  loading: boolean;
  error: unknown;
  onQuery: (value: string) => void;
  onSelect: (conversation: ChatConversation) => void;
  onRetry: () => void;
}) {
  const visible = filterChatConversations(conversations, query);
  return (
    <aside className="chat-sidebar" aria-label="Danh sách cuộc trò chuyện">
      <div className="chat-sidebar-heading">
        <div className="chat-sidebar-title"><span className="chat-sidebar-title-icon"><Inbox /></span><div><strong>Hộp thư</strong><small>Tất cả cuộc trò chuyện</small></div></div>
        {unreadCount > 0 ? <span id="chat-unread-total" className="chat-unread-total">{clampUnread(unreadCount)}</span> : null}
      </div>
      <SearchField id="chat-search" value={query} onChange={onQuery} placeholder="Tìm tên hoặc nội dung gần nhất" label="Tìm cuộc trò chuyện" className="chat-search" />
      <div id="chat-conversation-list" className="chat-conversation-list">
        {loading && !conversations.length ? <div className="chat-list-empty"><LoaderCircle className="is-spinning" /> Đang tải…</div> : null}
        {error ? <div className="chat-list-empty is-error"><strong>Không thể tải hội thoại.</strong><button className="button button-secondary button-small" type="button" onClick={onRetry}>Thử lại</button></div> : null}
        {!loading && !error && !visible.length ? <div className="chat-list-empty">{query ? 'Không có cuộc trò chuyện phù hợp.' : 'Chưa có cuộc trò chuyện nào.'}</div> : null}
        {visible.map((conversation) => {
          const typing = conversation.typingUsers.length > 0;
          return (
            <button className={`chat-conversation${selectedId === conversation.id ? ' active' : ''}`} type="button" data-chat-conversation={conversation.id} onClick={() => onSelect(conversation)} key={conversation.id}>
              <ChatAvatar name={conversation.name} group={conversation.group} />
              <span className="chat-conversation-copy">
                <span><strong>{conversation.name}</strong><time>{chatClock(conversation.lastMessageAt)}</time></span>
                <small className={typing ? 'is-typing' : ''}>{chatConversationPreview(conversation)}</small>
              </span>
              {conversation.unreadCount > 0 ? <b className="chat-unread-badge">{clampUnread(conversation.unreadCount)}</b> : null}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
