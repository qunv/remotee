export function chatToast(message: string, type: 'success' | 'warning' | 'error' = 'error'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export async function confirmChatAction(options: {
  title: string;
  message: string;
  detail?: string;
  confirmText: string;
  tone: 'warning' | 'danger';
}): Promise<boolean> {
  const confirmAction = window.RemoteeCommandBridge?.confirmAction;
  if (confirmAction) return confirmAction(options);
  return window.confirm([options.message, options.detail].filter(Boolean).join('\n\n'));
}
