export type FeedbackToastTone = 'success' | 'error' | 'warning' | 'info';
export type FeedbackDialogTone = 'danger' | 'warning' | 'info' | 'success';
export type FeedbackIconName = 'check' | 'error' | 'warning' | 'info' | 'question';

export interface FeedbackToastOptions {
  duration?: number;
  title?: string;
  icon?: FeedbackIconName;
}

export interface FeedbackConfirmOptions {
  title?: string;
  message?: string;
  detail?: string;
  kicker?: string;
  confirmText?: string;
  cancelText?: string;
  tone?: FeedbackDialogTone;
  icon?: FeedbackIconName;
}

export interface FeedbackPromptOptions extends FeedbackConfirmOptions {
  label?: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
  inputType?: string;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  hint?: string;
  select?: boolean;
}

export interface RemoteeFeedbackApi {
  toast: (message: string, tone?: FeedbackToastTone, options?: FeedbackToastOptions) => void;
  confirm: (options?: FeedbackConfirmOptions) => Promise<boolean>;
  prompt: (options?: FeedbackPromptOptions) => Promise<string | null>;
}

export interface ModalHostOpenOptions {
  focus?: string;
  replace?: boolean;
  unlockBody?: boolean;
}

export interface ModalHostCloseOptions {
  clearStack?: boolean;
  returnFocusSelector?: string;
  restoreFocus?: boolean;
}

export interface RemoteeModalHostApi {
  open: (target: HTMLElement | string, options?: ModalHostOpenOptions) => HTMLElement | null;
  close: (target: HTMLElement | string, options?: ModalHostCloseOptions) => boolean;
  closeHost: (target: HTMLElement | string, options?: ModalHostCloseOptions) => boolean;
  isOpen: (target: HTMLElement | string) => boolean;
  contains: (target: HTMLElement | string) => boolean;
  syncBodyLock: () => void;
}
