import { useEffect, useMemo, useState } from 'react';
import { MessageSquarePlus, RefreshCw } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { QueryNotice, WorkspaceHeader } from '../../components/ui';
import { markScreenReady } from '../shell/screen-ready';
import type { ChatAttachment, ChatConversation, ChatMessage, SendChatMessageInput } from './chat-api';
import { confirmChatAction, chatToast } from './chat-feedback';
import { useChatConversations } from './hooks/useChatConversations';
import { useChatMessages } from './hooks/useChatMessages';
import { useChatMutations } from './hooks/useChatMutations';
import { ConversationHeader } from './components/ConversationHeader';
import { ConversationList } from './components/ConversationList';
import { EditMessageDialog } from './components/EditMessageDialog';
import { ImageLightbox } from './components/ImageLightbox';
import { MessageComposer } from './components/MessageComposer';
import { MessageTimeline } from './components/MessageTimeline';
import { NewConversationDialog } from './components/NewConversationDialog';

export function ChatPage({ user }: { user: RemoteeUser }) {
  useStandaloneI18n();
  const conversationsQuery = useChatConversations();
  const conversations = conversationsQuery.data?.conversations ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [newConversationOpen, setNewConversationOpen] = useState(false);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [imageAttachment, setImageAttachment] = useState<ChatAttachment | null>(null);
  const mutations = useChatMutations();

  useEffect(() => {
    if (!conversations.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !conversations.some((conversation) => conversation.id === selectedId)) {
      setSelectedId(conversations[0].id);
    }
  }, [conversations, selectedId]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('remotee-react-chat-active-conversation', { detail: { id: selectedId } }));
    return () => window.dispatchEvent(new CustomEvent('remotee-react-chat-active-conversation', { detail: { id: null } }));
  }, [selectedId]);

  useEffect(() => {
    const openConversation = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
      if (!Number.isFinite(id) || id <= 0) return;
      setSelectedId(id);
      setMobileConversationOpen(true);
    };
    window.addEventListener('remotee-react-chat-open-conversation', openConversation);
    const clearReady = markScreenReady('chat');
    return () => {
      clearReady();
      window.removeEventListener('remotee-react-chat-open-conversation', openConversation);
    };
  }, []);

  const selected = useMemo<ChatConversation | null>(() => conversations.find((conversation) => conversation.id === selectedId) ?? null, [conversations, selectedId]);
  const messagesQuery = useChatMessages(selected?.id ?? null);
  const messages = messagesQuery.data?.messages ?? [];
  const busy = mutations.sendMessage.isPending || mutations.editMessage.isPending || mutations.hideMessage.isPending || mutations.revokeMessage.isPending;

  const selectConversation = (conversation: ChatConversation) => {
    setSelectedId(conversation.id);
    setMobileConversationOpen(true);
  };
  const sendMessage = async (input: SendChatMessageInput) => {
    await mutations.sendMessage.mutateAsync(input);
  };
  const createConversation = async (memberIds: number[], name: string) => {
    try {
      const result = await mutations.createConversation.mutateAsync({ memberIds, name });
      setNewConversationOpen(false);
      setSelectedId(result.id);
      setMobileConversationOpen(true);
      chatToast('Đã mở cuộc trò chuyện.', 'success');
    } catch (error) {
      chatToast(error instanceof Error ? error.message : 'Không thể tạo cuộc trò chuyện.');
    }
  };
  const saveEdit = async (content: string) => {
    if (!editingMessage || !selected) return;
    try {
      await mutations.editMessage.mutateAsync({ id: editingMessage.id, content, conversationId: selected.id });
      setEditingMessage(null);
      chatToast('Đã cập nhật tin nhắn.', 'success');
    } catch (error) {
      chatToast(error instanceof Error ? error.message : 'Không thể sửa tin nhắn.');
    }
  };
  const hideMessage = async (message: ChatMessage) => {
    if (!selected || !await confirmChatAction({ title: 'Xoá phía bạn', message: 'Ẩn tin nhắn này khỏi cuộc trò chuyện của bạn?', detail: 'Các thành viên khác vẫn nhìn thấy tin nhắn.', confirmText: 'Xoá phía tôi', tone: 'warning' })) return;
    try {
      await mutations.hideMessage.mutateAsync({ id: message.id, conversationId: selected.id });
    } catch (error) {
      chatToast(error instanceof Error ? error.message : 'Không thể xoá tin nhắn.');
    }
  };
  const revokeMessage = async (message: ChatMessage) => {
    if (!selected || !await confirmChatAction({ title: 'Thu hồi tin nhắn', message: 'Thu hồi tin nhắn này với tất cả thành viên?', detail: 'Nội dung và tệp đính kèm sẽ không còn được truy cập.', confirmText: 'Thu hồi', tone: 'danger' })) return;
    try {
      await mutations.revokeMessage.mutateAsync({ id: message.id, conversationId: selected.id });
    } catch (error) {
      chatToast(error instanceof Error ? error.message : 'Không thể thu hồi tin nhắn.');
    }
  };

  return (
    <section className="react-chat-page" data-react-chat="true">
      <WorkspaceHeader
        eyebrow="COLLABORATION"
        title="Trung tâm hội thoại"
        description="Nhắn tin, làm việc nhóm và chia sẻ tệp trong cùng một operations workspace."
        meta={<span className="mode-label">{conversationsQuery.data?.unreadCount ?? 0} chưa đọc</span>}
        actions={<><button className="button button-secondary button-small" type="button" onClick={() => void conversationsQuery.refetch()} disabled={conversationsQuery.isFetching}><RefreshCw className={conversationsQuery.isFetching ? 'is-spinning' : ''} /> Làm mới</button><button id="new-chat-button" className="button button-primary" type="button" onClick={() => setNewConversationOpen(true)}><MessageSquarePlus /> Cuộc trò chuyện mới</button></>}
      />
      {conversationsQuery.error ? <QueryNotice error={conversationsQuery.error} fallback="Không thể tải cuộc trò chuyện." /> : null}
      <section className={`chat-workspace${mobileConversationOpen && selected ? ' is-conversation-open' : ''}`} data-mobile-view={mobileConversationOpen && selected ? 'conversation' : 'list'}>
        <ConversationList
          conversations={conversations}
          selectedId={selectedId}
          unreadCount={conversationsQuery.data?.unreadCount ?? 0}
          query={search}
          loading={conversationsQuery.isPending}
          error={conversationsQuery.error}
          onQuery={setSearch}
          onSelect={selectConversation}
          onRetry={() => void conversationsQuery.refetch()}
        />
        <div className="chat-panel">
          <ConversationHeader conversation={selected} onBack={() => setMobileConversationOpen(false)} />
          <MessageTimeline
            conversation={selected}
            messages={messages}
            currentUserId={user.id}
            loading={messagesQuery.isPending || messagesQuery.isFetching && !messages.length}
            error={messagesQuery.error}
            onRetry={() => void messagesQuery.refetch()}
            onEdit={setEditingMessage}
            onHide={(message) => void hideMessage(message)}
            onRevoke={(message) => void revokeMessage(message)}
            onOpenImage={setImageAttachment}
          />
          {selected?.typingUsers.length ? <div id="chat-typing-indicator" className="chat-typing-indicator" role="status" aria-live="polite">{selected.typingUsers.map((typingUser) => typingUser.displayName).join(', ')} đang nhập…</div> : null}
          <MessageComposer conversationId={selected?.id ?? null} busy={busy} onSend={sendMessage} />
        </div>
      </section>
      <NewConversationDialog open={newConversationOpen} busy={mutations.createConversation.isPending} onClose={() => setNewConversationOpen(false)} onCreate={createConversation} />
      <EditMessageDialog message={editingMessage} busy={mutations.editMessage.isPending} onClose={() => setEditingMessage(null)} onSave={saveEdit} />
      <ImageLightbox attachment={imageAttachment} onClose={() => setImageAttachment(null)} />
    </section>
  );
}
