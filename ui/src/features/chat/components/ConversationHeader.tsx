import { ArrowLeft } from 'lucide-react';
import type { ChatConversation } from '../chat-api';
import { ChatAvatar } from './ChatAvatar';

export function ConversationHeader({ conversation, onBack }: { conversation: ChatConversation | null; onBack: () => void }) {
  return (
    <header className="chat-panel-heading">
      <button className="chat-mobile-back" type="button" onClick={onBack} aria-label="Quay lại danh sách cuộc trò chuyện"><ArrowLeft /></button>
      <ChatAvatar name={conversation?.name || '?'} group={conversation?.group} className="chat-header-avatar" />
      <div className="chat-panel-heading-copy">
        <h4 id="chat-header-name">{conversation?.name || 'Chọn một cuộc trò chuyện'}</h4>
        <p id="chat-header-members">{conversation ? conversation.group ? `${conversation.memberCount} thành viên · ${conversation.memberNames}` : conversation.memberNames : 'Tin nhắn được hiển thị tại đây'}</p>
      </div>
    </header>
  );
}
