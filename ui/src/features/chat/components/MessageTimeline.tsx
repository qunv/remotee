import { useEffect, useRef } from 'react';
import { LoaderCircle, MessageSquare } from 'lucide-react';
import type { ChatAttachment, ChatConversation, ChatMessage } from '../chat-api';
import { chatMessageSignature } from '../chat-model';
import { MessageItem } from './MessageItem';

export function MessageTimeline({ conversation, messages, currentUserId, loading, error, onRetry, onEdit, onHide, onRevoke, onOpenImage, compact = false }: {
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  currentUserId: number;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onEdit: (message: ChatMessage) => void;
  onHide: (message: ChatMessage) => void;
  onRevoke: (message: ChatMessage) => void;
  onOpenImage: (attachment: ChatAttachment) => void;
  compact?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const signature = chatMessageSignature(messages);
  useEffect(() => {
    const element = list.current;
    if (!element || !conversation) return;
    const scroll = () => { if (element.isConnected) element.scrollTop = element.scrollHeight; };
    window.requestAnimationFrame(() => window.requestAnimationFrame(scroll));
  }, [conversation?.id, signature, conversation]);

  return (
    <div ref={list} className={compact ? 'chat-pip-messages' : 'chat-message-list'} aria-live="polite" aria-busy={loading}>
      {!conversation ? <EmptyTimeline icon={<MessageSquare />} title="Bắt đầu trao đổi" detail="Chọn một cuộc trò chuyện hoặc tạo hội thoại mới để bắt đầu." /> : null}
      {conversation && loading && !messages.length ? <div className="chat-list-empty"><LoaderCircle className="is-spinning" /> Đang tải tin nhắn…</div> : null}
      {conversation && error ? <div className="chat-list-empty is-error"><strong>Không thể tải tin nhắn.</strong><button className="button button-secondary button-small" type="button" onClick={onRetry}>Thử lại</button></div> : null}
      {conversation && !loading && !error && !messages.length ? <EmptyTimeline icon={<MessageSquare />} title="Chưa có tin nhắn" detail="Gửi lời chào để bắt đầu cuộc trò chuyện." /> : null}
      {conversation ? messages.map((message) => (
        <MessageItem
          message={message}
          conversation={conversation}
          currentUserId={currentUserId}
          onEdit={onEdit}
          onHide={onHide}
          onRevoke={onRevoke}
          onOpenImage={onOpenImage}
          compact={compact}
          key={message.id}
        />
      )) : null}
    </div>
  );
}

function EmptyTimeline({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) {
  return <div className="chat-welcome"><span>{icon}</span><strong>{title}</strong><p>{detail}</p></div>;
}
