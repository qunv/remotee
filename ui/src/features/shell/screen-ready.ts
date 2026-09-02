export type ScreenReadyKey = 'containers' | 'files' | 'chat';

const readyScreens = new Set<ScreenReadyKey>();

function readyEventName(screen: ScreenReadyKey): string {
  return `remotee-react-${screen}-ready`;
}

export function markScreenReady(screen: ScreenReadyKey): () => void {
  readyScreens.add(screen);
  window.dispatchEvent(new CustomEvent(readyEventName(screen)));
  return () => readyScreens.delete(screen);
}

export function markScreenNotReady(screen: ScreenReadyKey): void {
  readyScreens.delete(screen);
}

export function dispatchWhenScreenReady(
  screen: ScreenReadyKey,
  eventName: string,
  detail: Record<string, unknown>,
  timeoutMs = 5_000,
): void {
  const dispatch = () => window.dispatchEvent(new CustomEvent(eventName, { detail }));
  if (readyScreens.has(screen)) {
    queueMicrotask(dispatch);
    return;
  }

  let timer = 0;
  const onReady = () => {
    window.clearTimeout(timer);
    window.removeEventListener(readyEventName(screen), onReady);
    dispatch();
  };
  window.addEventListener(readyEventName(screen), onReady, { once: true });
  timer = window.setTimeout(() => window.removeEventListener(readyEventName(screen), onReady), timeoutMs);
}
