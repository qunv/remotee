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

export async function promptAction(options: ConfirmOptions & { label?: string; placeholder?: string; required?: boolean }): Promise<string | null> {
  if (window.RemoteeUIFeedback?.prompt) {
    return window.RemoteeUIFeedback.prompt({
      title: options.title,
      message: options.message,
      detail: options.detail,
      label: options.label,
      placeholder: options.placeholder,
      required: options.required,
      confirmText: options.confirmText,
      tone: options.tone,
    });
  }
  return window.prompt([options.message, options.detail].filter(Boolean).join('\n\n'));
}
