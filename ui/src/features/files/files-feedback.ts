export function fileToast(message: string, type: 'success' | 'warning' | 'error' = 'error'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export async function confirmFileAction(options: {
  title: string;
  message: string;
  detail?: string;
  confirmText?: string;
  tone?: 'info' | 'warning' | 'danger';
}): Promise<boolean> {
  if (window.RemoteeCommandBridge?.confirmAction) return window.RemoteeCommandBridge.confirmAction(options);
  return window.confirm([options.message, options.detail].filter(Boolean).join('\n\n'));
}
