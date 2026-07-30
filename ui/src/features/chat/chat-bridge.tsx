import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ChatPage } from './ChatPage';
import { chatApi } from './chat-api';
import { chatConversationsKey } from './hooks/useChatConversations';

let chatRoot: Root | null = null;
let chatContainer: HTMLElement | null = null;

export function mountChat(container: HTMLElement, user: RemoteeUser): void {
  if (chatContainer !== container) {
    chatRoot?.unmount();
    chatContainer = container;
    chatRoot = createRoot(container);
  }
  chatRoot?.render(
    <QueryClientProvider client={queryClient}>
      <ChatPage user={user} />
    </QueryClientProvider>,
  );
}

export function unmountChat(): void {
  chatRoot?.unmount();
  chatRoot = null;
  chatContainer = null;
}

export async function refreshChat(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['chat'] });
}

function dispatchAfterCommit(name: string, detail: Record<string, unknown>): void {
  const dispatch = () => window.dispatchEvent(new CustomEvent(name, { detail }));
  dispatch();
  window.requestAnimationFrame(() => window.requestAnimationFrame(dispatch));
}

export function openChatConversation(id: number): void {
  dispatchAfterCommit('remotee-react-chat-open-conversation', { id });
}

export function openChatPip(id: number): void {
  dispatchAfterCommit('remotee-react-chat-open-pip', { id });
}

export async function startDirectChat(userId: number): Promise<number> {
  const result = await chatApi.createConversation([userId], '');
  await queryClient.invalidateQueries({ queryKey: chatConversationsKey });
  openChatPip(result.id);
  return result.id;
}
