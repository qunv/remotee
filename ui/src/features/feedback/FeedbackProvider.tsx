import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, CircleHelp, Info, TriangleAlert, X } from 'lucide-react';
import { createModalHost } from './modal-host';
import type {
  FeedbackConfirmOptions,
  FeedbackDialogTone,
  FeedbackIconName,
  FeedbackPromptOptions,
  FeedbackToastOptions,
  FeedbackToastTone,
  RemoteeFeedbackApi,
} from './feedback-types';
import './feedback.css';

const TOAST_LIMIT = 4;
const DIALOG_CLOSE_MS = 170;
let feedbackSequence = 0;

type DialogMode = 'confirm' | 'prompt';
type DialogResult = boolean | string | null;

interface ToastState {
  id: number;
  message: string;
  tone: FeedbackToastTone;
  title: string;
  icon: FeedbackIconName;
  duration: number;
  closing: boolean;
}

interface DialogRequest {
  id: number;
  mode: DialogMode;
  options: FeedbackConfirmOptions | FeedbackPromptOptions;
  previousFocus: HTMLElement | null;
  resolve: (result: DialogResult) => void;
}

interface ActiveDialogState {
  request: DialogRequest;
  closing: boolean;
}

const toastMeta: Record<FeedbackToastTone, { titleKey: string; titleVi: string; titleEn: string; icon: FeedbackIconName }> = {
  success: { titleKey: 'common.success', titleVi: 'Thành công', titleEn: 'Success', icon: 'check' },
  error: { titleKey: 'common.error', titleVi: 'Có lỗi xảy ra', titleEn: 'Something went wrong', icon: 'error' },
  warning: { titleKey: 'common.warning', titleVi: 'Cần xác nhận', titleEn: 'Attention required', icon: 'warning' },
  info: { titleKey: 'common.information', titleVi: 'Thông báo', titleEn: 'Information', icon: 'info' },
};

function language(): 'vi' | 'en' {
  return window.RemoteeI18n?.getLanguage?.() === 'en' || document.documentElement.lang === 'en' ? 'en' : 'vi';
}

function translate(key: string, vi: string, en: string): string {
  const value = window.RemoteeI18n?.t?.(key, {}, { defaultValue: language() === 'en' ? en : vi });
  return value && value !== key ? value : language() === 'en' ? en : vi;
}

function normalizedToastTone(tone: FeedbackToastTone | undefined): FeedbackToastTone {
  return tone && tone in toastMeta ? tone : 'info';
}

function dialogTone(options: FeedbackConfirmOptions, mode: DialogMode): FeedbackDialogTone {
  if (options.tone && ['danger', 'warning', 'info', 'success'].includes(options.tone)) return options.tone;
  return mode === 'prompt' ? 'info' : 'warning';
}

function dialogIcon(options: FeedbackConfirmOptions, mode: DialogMode, tone: FeedbackDialogTone): FeedbackIconName {
  if (options.icon) return options.icon;
  if (tone === 'danger') return 'warning';
  if (mode === 'prompt') return 'question';
  if (tone === 'success') return 'check';
  return tone === 'info' ? 'info' : 'warning';
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const [activeDialog, setActiveDialog] = useState<ActiveDialogState | null>(null);
  const activeRequestRef = useRef<DialogRequest | null>(null);
  const dialogQueueRef = useRef<DialogRequest[]>([]);
  const closeTimerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const showToast = useCallback((message: string, tone?: FeedbackToastTone, options: FeedbackToastOptions = {}) => {
    const normalizedTone = normalizedToastTone(tone);
    const meta = toastMeta[normalizedTone];
    const duration = Math.max(1800, Number(options.duration) || (normalizedTone === 'error' ? 6000 : 4300));
    const toast: ToastState = {
      id: ++feedbackSequence,
      message: String(message || ''),
      tone: normalizedTone,
      title: options.title || translate(meta.titleKey, meta.titleVi, meta.titleEn),
      icon: options.icon || meta.icon,
      duration,
      closing: false,
    };
    setToasts((current) => [...current.slice(-(TOAST_LIMIT - 1)), toast]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.map((toast) => toast.id === id && !toast.closing ? { ...toast, closing: true } : toast));
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 190);
  }, []);

  const activateNextDialog = useCallback(() => {
    if (activeRequestRef.current) return;
    const next = dialogQueueRef.current.shift();
    if (!next) return;
    next.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    activeRequestRef.current = next;
    setActiveDialog({ request: next, closing: false });
  }, []);

  const enqueueDialog = useCallback((mode: DialogMode, options: FeedbackConfirmOptions | FeedbackPromptOptions = {}) => new Promise<DialogResult>((resolve) => {
    dialogQueueRef.current.push({ id: ++feedbackSequence, mode, options, previousFocus: null, resolve });
    activateNextDialog();
  }), [activateNextDialog]);

  const finishDialog = useCallback((result: DialogResult) => {
    const request = activeRequestRef.current;
    if (!request || activeDialog?.closing) return;
    setActiveDialog((current) => current ? { ...current, closing: true } : current);
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      const completed = activeRequestRef.current;
      activeRequestRef.current = null;
      setActiveDialog(null);
      document.body.classList.remove('system-dialog-open');
      if (completed?.previousFocus?.isConnected) completed.previousFocus.focus({ preventScroll: true });
      completed?.resolve(result);
      activateNextDialog();
    }, DIALOG_CLOSE_MS);
  }, [activeDialog?.closing, activateNextDialog]);

  const confirmDialog = useCallback(() => {
    const request = activeRequestRef.current;
    if (!request) return;
    if (request.mode === 'confirm') {
      finishDialog(true);
      return;
    }
    const options = request.options as FeedbackPromptOptions;
    const field = options.multiline ? textareaRef.current : inputRef.current;
    if (!field?.reportValidity()) return;
    finishDialog(field.value);
  }, [finishDialog]);

  const cancelDialog = useCallback(() => {
    const request = activeRequestRef.current;
    if (!request) return;
    finishDialog(request.mode === 'prompt' ? null : false);
  }, [finishDialog]);

  const confirm = useCallback((options: FeedbackConfirmOptions = {}) => enqueueDialog('confirm', options) as Promise<boolean>, [enqueueDialog]);
  const prompt = useCallback((options: FeedbackPromptOptions = {}) => enqueueDialog('prompt', options) as Promise<string | null>, [enqueueDialog]);

  useLayoutEffect(() => {
    const modalHost = createModalHost();
    const feedbackApi: RemoteeFeedbackApi = Object.freeze({ toast: showToast, confirm, prompt });
    window.RemoteeUIFeedback = feedbackApi;
    window.systemToast = showToast;
    window.systemConfirm = confirm;
    window.systemPrompt = prompt;
    window.RemoteeModalHost = modalHost.api;
    window.dispatchEvent(new CustomEvent('remotee-feedback-ready'));
    return () => {
      if (window.RemoteeUIFeedback === feedbackApi) delete window.RemoteeUIFeedback;
      if (window.systemToast === showToast) delete window.systemToast;
      if (window.systemConfirm === confirm) delete window.systemConfirm;
      if (window.systemPrompt === prompt) delete window.systemPrompt;
      if (window.RemoteeModalHost === modalHost.api) delete window.RemoteeModalHost;
      modalHost.destroy();
    };
  }, [confirm, prompt, showToast]);

  useEffect(() => {
    if (!activeDialog) return;
    document.body.classList.add('system-dialog-open');
    const request = activeDialog.request;
    const options = request.options as FeedbackPromptOptions;
    const frame = window.requestAnimationFrame(() => {
      if (request.mode === 'prompt') {
        const field = options.multiline ? textareaRef.current : inputRef.current;
        field?.focus();
        if (options.select !== false) field?.select();
      } else {
        confirmRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeDialog?.request.id]);

  useEffect(() => {
    if (!activeDialog || activeDialog.closing) return;
    const request = activeDialog.request;
    const options = request.options as FeedbackPromptOptions;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelDialog();
        return;
      }
      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not(.hidden), textarea:not([disabled]):not(.hidden)')]
          .filter((element) => element.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1)!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      const shouldSubmit = event.key === 'Enter' && (!options.multiline || event.ctrlKey || event.metaKey);
      if (shouldSubmit && !event.isComposing) {
        event.preventDefault();
        confirmDialog();
      }
    };
    document.addEventListener('keydown', handleKeydown, true);
    return () => document.removeEventListener('keydown', handleKeydown, true);
  }, [activeDialog, cancelDialog, confirmDialog]);

  useEffect(() => () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    const active = activeRequestRef.current;
    activeRequestRef.current = null;
    active?.resolve(active.mode === 'prompt' ? null : false);
    dialogQueueRef.current.splice(0).forEach((request) => request.resolve(request.mode === 'prompt' ? null : false));
    document.body.classList.remove('system-dialog-open');
  }, []);

  const request = activeDialog?.request ?? null;
  const mode = request?.mode ?? 'confirm';
  const options = (request?.options ?? {}) as FeedbackPromptOptions;
  const tone = dialogTone(options, mode);
  const icon = dialogIcon(options, mode, tone);
  const multiline = Boolean(options.multiline);
  const title = options.title || translate(mode === 'prompt' ? 'common.information' : 'common.confirm', mode === 'prompt' ? 'Thông báo' : 'Xác nhận', mode === 'prompt' ? 'Information' : 'Confirm');
  const kicker = options.kicker || translate(
    mode === 'prompt' ? 'feedback.promptKicker' : tone === 'danger' ? 'feedback.dangerKicker' : 'feedback.confirmKicker',
    mode === 'prompt' ? 'NHẬP THÔNG TIN' : tone === 'danger' ? 'HÀNH ĐỘNG NGUY HIỂM' : 'CẦN XÁC NHẬN',
    mode === 'prompt' ? 'INPUT REQUIRED' : tone === 'danger' ? 'DANGEROUS ACTION' : 'CONFIRMATION',
  );
  const confirmText = options.confirmText || translate(
    mode === 'prompt' ? 'common.continue' : tone === 'danger' ? 'feedback.confirmDelete' : 'common.confirm',
    mode === 'prompt' ? 'Tiếp tục' : tone === 'danger' ? 'Xác nhận xoá' : 'Xác nhận',
    mode === 'prompt' ? 'Continue' : tone === 'danger' ? 'Confirm deletion' : 'Confirm',
  );
  const cancelText = options.cancelText || translate('common.cancel', 'Huỷ', 'Cancel');

  return <>
    {children}
    <div id="toast-region" className="toast-region" aria-live="polite" aria-atomic="false" data-react-feedback="true">
      {toasts.map((toast) => <FeedbackToast toast={toast} onDismiss={dismissToast} key={toast.id} />)}
    </div>
    <div
      id="system-dialog-backdrop"
      className={`system-dialog-backdrop${request ? '' : ' hidden'}${activeDialog?.closing ? ' is-closing' : ''}`}
      aria-hidden={request ? 'false' : 'true'}
      data-react-feedback-dialog="true"
      onMouseDown={(event) => { if (event.target === event.currentTarget && request) cancelDialog(); }}
    >
      <section
        id="system-dialog"
        ref={dialogRef}
        className="system-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-dialog-title"
        aria-describedby="system-dialog-message"
        data-tone={tone}
        data-mode={mode}
        key={request?.id ?? 0}
      >
        <header className="system-dialog-header">
          <span id="system-dialog-icon" className="system-dialog-icon" aria-hidden="true"><FeedbackIcon name={icon} /></span>
          <div className="system-dialog-heading"><p id="system-dialog-kicker" className="eyebrow">{kicker}</p><h3 id="system-dialog-title">{title}</h3></div>
          <button id="system-dialog-close" className="system-dialog-close" type="button" aria-label={translate('common.close', 'Đóng', 'Close')} onClick={cancelDialog}><X /></button>
        </header>
        <div className="system-dialog-body">
          <p id="system-dialog-message" className="system-dialog-message">{options.message || ''}</p>
          <div id="system-dialog-detail" className={`system-dialog-detail${options.detail ? '' : ' hidden'}`}>{options.detail || ''}</div>
          <label id="system-dialog-field" className={`system-dialog-field${mode === 'prompt' ? '' : ' hidden'}`}>
            <span id="system-dialog-label">{options.label || translate('common.value', 'Giá trị', 'Value')}</span>
            <input
              id="system-dialog-input"
              ref={inputRef}
              className={multiline ? 'hidden' : ''}
              autoComplete="off"
              type={options.inputType || 'text'}
              defaultValue={options.value == null ? '' : String(options.value)}
              placeholder={options.placeholder || ''}
              required={Boolean(options.required)}
              min={options.min}
              max={options.max}
              step={options.step}
            />
            <textarea
              id="system-dialog-textarea"
              ref={textareaRef}
              className={multiline ? '' : 'hidden'}
              rows={4}
              defaultValue={options.value == null ? '' : String(options.value)}
              placeholder={options.placeholder || ''}
              required={Boolean(options.required)}
            />
            <small id="system-dialog-hint" className={options.hint ? '' : 'hidden'}>{options.hint || ''}</small>
          </label>
        </div>
        <footer className="system-dialog-actions">
          <button id="system-dialog-cancel" className="button button-secondary" type="button" onClick={cancelDialog}>{cancelText}</button>
          <button id="system-dialog-confirm" ref={confirmRef} className="button button-primary" type="button" onClick={confirmDialog}>{confirmText}</button>
        </footer>
      </section>
    </div>
  </>;
}

function FeedbackToast({ toast, onDismiss }: { toast: ToastState; onDismiss: (id: number) => void }) {
  const timerRef = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);
  const schedule = useCallback((delay: number) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => onDismiss(toast.id), delay);
  }, [onDismiss, toast.id]);
  useEffect(() => {
    schedule(toast.duration);
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [schedule, toast.duration]);
  return <article
    className={`toast ${toast.tone}${paused ? ' is-paused' : ''}${toast.closing ? ' is-leaving' : ''}`}
    data-tone={toast.tone}
    role={toast.tone === 'error' ? 'alert' : 'status'}
    onMouseEnter={() => { if (timerRef.current) window.clearTimeout(timerRef.current); setPaused(true); }}
    onMouseLeave={() => { setPaused(false); schedule(1800); }}
  >
    <span className="toast-icon" aria-hidden="true"><FeedbackIcon name={toast.icon} /></span>
    <div className="toast-copy"><strong className="toast-title">{toast.title}</strong><p className="toast-message">{toast.message}</p></div>
    <button className="toast-close" type="button" aria-label={translate('feedback.closeNotification', 'Đóng thông báo', 'Close notification')} onClick={() => onDismiss(toast.id)}><X /></button>
    <span className="toast-progress" style={{ '--toast-duration': `${toast.duration}ms` } as React.CSSProperties} />
  </article>;
}

function FeedbackIcon({ name }: { name: FeedbackIconName }) {
  if (name === 'check') return <Check />;
  if (name === 'error') return <AlertCircle />;
  if (name === 'warning') return <TriangleAlert />;
  if (name === 'question') return <CircleHelp />;
  return <Info />;
}
