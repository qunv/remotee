import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RemoteeUser } from '../../lib/api';
import { queryClient } from '../../lib/query-client';
import { ScreenChunkFallback } from '../shell/ScreenChunkFallback';
import { dispatchWhenScreenReady, markScreenNotReady } from '../shell/screen-ready';
import { chatApi } from './chat-api';
import { chatConversationsKey } from './hooks/useChatConversations';

const ChatPage = lazy(() => import('./ChatPage').then((module) => ({ default: module.ChatPage })));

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
      <Suspense fallback={<ScreenChunkFallback />}><ChatPage user={user} /></Suspense>
    </QueryClientProvider>,
  );
}

export function unmountChat(): void {
  markScreenNotReady('chat');
  chatRoot?.unmount();
  chatRoot = null;
  chatContainer = null;
}

export async function refreshChat(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['chat'] });
}

export function openChatConversation(id: number): void {
  dispatchWhenScreenReady('chat', 'remotee-react-chat-open-conversation', { id });
}

export function openChatPip(id: number): void {
  window.dispatchEvent(new CustomEvent('remotee-react-chat-open-pip', { detail: { id } }));
}

export async function startDirectChat(userId: number): Promise<number> {
  const result = await chatApi.createConversation([userId], '');
  await queryClient.invalidateQueries({ queryKey: chatConversationsKey });
  openChatPip(result.id);
  return result.id;
}
