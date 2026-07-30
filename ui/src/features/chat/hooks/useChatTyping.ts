import { useCallback, useEffect, useRef } from 'react';
import { chatApi } from '../chat-api';

export function useChatTyping(conversationId: number | null) {
  const activeConversation = useRef<number | null>(null);
  const heartbeat = useRef<number | null>(null);
  const idle = useRef<number | null>(null);
  const requestChain = useRef<Promise<unknown>>(Promise.resolve());

  const queue = useCallback((id: number, typing: boolean) => {
    requestChain.current = requestChain.current
      .catch(() => undefined)
      .then(() => chatApi.typing(id, typing))
      .catch(() => undefined);
  }, []);

  const stop = useCallback((expectedId?: number | null) => {
    if (expectedId && activeConversation.current !== expectedId) return;
    if (heartbeat.current) window.clearInterval(heartbeat.current);
    if (idle.current) window.clearTimeout(idle.current);
    heartbeat.current = null;
    idle.current = null;
    const active = activeConversation.current;
    activeConversation.current = null;
    if (active) queue(active, false);
  }, [queue]);

  const update = useCallback((hasContent: boolean) => {
    const id = conversationId;
    if (!id || !hasContent) {
      stop(id);
      return;
    }
    if (activeConversation.current && activeConversation.current !== id) stop();
    if (!activeConversation.current) {
      activeConversation.current = id;
      queue(id, true);
      heartbeat.current = window.setInterval(() => {
        if (activeConversation.current === id) queue(id, true);
      }, 2_000);
    }
    if (idle.current) window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => stop(id), 2_500);
  }, [conversationId, queue, stop]);

  useEffect(() => () => stop(), [stop]);
  useEffect(() => {
    const handleVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [stop]);
  useEffect(() => {
    if (activeConversation.current && activeConversation.current !== conversationId) stop();
  }, [conversationId, stop]);

  return { update, stop };
}
