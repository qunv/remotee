import type { ChatAttachment, ChatConversation, ChatMessage } from '../chat-api';
import { chatClock } from '../chat-model';
import { AttachmentList } from './AttachmentList';
import { ChatAvatar } from './ChatAvatar';

export function MessageItem({ message, conversation, currentUserId, onEdit, onHide, onRevoke, onOpenImage, compact = false }: {
  message: ChatMessage;
  conversation: ChatConversation;
  currentUserId: number;
  onEdit: (message: ChatMessage) => void;
  onHide: (message: ChatMessage) => void;
  onRevoke: (message: ChatMessage) => void;
  onOpenImage: (attachment: ChatAttachment) => void;
  compact?: boolean;
}) {
  const own = message.senderId === currentUserId;
  const hasAttachments = !message.revoked && message.attachments.length > 0;
  return (
    <article className={`chat-message${own ? ' is-own' : ''}${message.revoked ? ' is-revoked' : ''}${hasAttachments ? ' has-attachments' : ''}${compact ? ' is-compact' : ''}`} data-chat-message-id={message.id}>
      {!own && !compact ? <ChatAvatar name={message.senderName} className="chat-message-avatar" /> : null}
      <div className="chat-bubble">
        {conversation.group && !own ? <strong className="chat-message-sender">{message.senderName}</strong> : null}
        {message.revoked ? <p className="chat-revoked-text">Tin nhắn đã được thu hồi</p> : null}
        {!message.revoked && message.content ? <p>{message.content}</p> : null}
        {!message.revoked ? <AttachmentList attachments={message.attachments} onOpenImage={onOpenImage} compact={compact} /> : null}
        <footer>
          <time dateTime={message.createdAt}>{chatClock(message.createdAt)}</time>
          {message.edited && !message.revoked ? <span>Đã sửa</span> : null}
          {!compact ? (
            <span className="chat-message-actions">
              {own && !message.revoked && message.content ? <button type="button" onClick={() => onEdit(message)}>Sửa</button> : null}
              <button type="button" onClick={() => onHide(message)}>Xoá phía tôi</button>
              {own && !message.revoked ? <button type="button" onClick={() => onRevoke(message)}>Thu hồi</button> : null}
            </span>
          ) : null}
        </footer>
      </div>
    </article>
  );
}
