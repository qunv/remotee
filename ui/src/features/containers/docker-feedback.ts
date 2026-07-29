export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  confirmText?: string;
  tone?: 'info' | 'warning' | 'danger';
}

export function toast(message: string, type: 'success' | 'warning' | 'error' = 'error'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (window.RemoteeCommandBridge?.confirmAction) return window.RemoteeCommandBridge.confirmAction(options);
  return window.confirm([options.message, options.detail].filter(Boolean).join('\n\n'));
}
