import type { ModalHostCloseOptions, ModalHostOpenOptions, RemoteeModalHostApi } from './feedback-types';

interface ModalStackEntry {
  id: string;
  focus: HTMLElement | null;
}

interface ModalHostState {
  stack: ModalStackEntry[];
  previousFocus: HTMLElement | null;
}

const modalFocusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function resolveModalPanel(target: HTMLElement | string): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  return document.getElementById(target);
}

function focusElement(element: HTMLElement | null): void {
  element?.focus({ preventScroll: true });
}

export function createModalHost(): { api: RemoteeModalHostApi; destroy: () => void } {
  const modalHostState = new WeakMap<HTMLElement, ModalHostState>();
  let modalHostSequence = 0;

  const visibleModalHost = (): HTMLElement | null => {
    const lockingHostSelector = '[data-modal-host]:not(.hidden):not([data-modal-unlocked="true"])';
    const focusedHost = document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>(lockingHostSelector)
      : null;
    if (focusedHost) return focusedHost;
    return [...document.querySelectorAll<HTMLElement>(lockingHostSelector)]
      .sort((left, right) => Number(left.dataset.modalOpenOrder || 0) - Number(right.dataset.modalOpenOrder || 0))
      .at(-1) ?? null;
  };

  const syncModalBodyLock = (): void => {
    const shouldLock = [...document.querySelectorAll<HTMLElement>('[data-modal-host]:not(.hidden)')]
      .some((host) => host.dataset.modalUnlocked !== 'true');
    document.body.classList.toggle('domain-modal-open', shouldLock);
  };

  const focusModalPanel = (panel: HTMLElement, preferredSelector = ''): void => {
    window.requestAnimationFrame(() => {
      if (!panel.isConnected || panel.classList.contains('hidden')) return;
      const preferred = preferredSelector ? panel.querySelector<HTMLElement>(preferredSelector) : null;
      const focusable = preferred ?? [...panel.querySelectorAll<HTMLElement>(modalFocusableSelector)]
        .find((element) => element.offsetParent !== null) ?? null;
      focusElement(focusable ?? panel);
    });
  };

  const showModalPanel = (target: HTMLElement | string, options: ModalHostOpenOptions = {}): HTMLElement | null => {
    const panel = resolveModalPanel(target);
    if (!panel) return null;
    const host = panel.closest<HTMLElement>('[data-modal-host]');
    if (!host) {
      panel.classList.remove('hidden');
      panel.setAttribute('aria-hidden', 'false');
      focusModalPanel(panel, options.focus);
      return panel;
    }

    const state = modalHostState.get(host) ?? { stack: [], previousFocus: null };
    const activeId = host.dataset.activeModalPanel || '';
    const activePanel = activeId ? document.getElementById(activeId) : null;
    if (host.classList.contains('hidden')) {
      state.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      state.stack = [];
    } else if (activePanel && activePanel !== panel) {
      if (options.replace) state.stack = [];
      else state.stack.push({ id: activePanel.id, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null });
      activePanel.classList.add('hidden');
      activePanel.setAttribute('aria-hidden', 'true');
    }

    host.querySelectorAll<HTMLElement>('[data-modal-panel]').forEach((candidate) => {
      if (candidate !== panel) {
        candidate.classList.add('hidden');
        candidate.setAttribute('aria-hidden', 'true');
      }
    });
    panel.classList.remove('hidden');
    panel.setAttribute('aria-hidden', 'false');
    host.classList.remove('hidden');
    host.setAttribute('aria-hidden', 'false');
    host.dataset.activeModalPanel = panel.id;
    host.dataset.modalOpenOrder = String(++modalHostSequence);
    host.style.zIndex = String(1000 + modalHostSequence);
    if (options.unlockBody === true) host.dataset.modalUnlocked = 'true';
    else delete host.dataset.modalUnlocked;
    modalHostState.set(host, state);
    syncModalBodyLock();
    focusModalPanel(panel, options.focus);
    return panel;
  };

  const hideModalPanel = (target: HTMLElement | string, options: ModalHostCloseOptions = {}): boolean => {
    const panel = resolveModalPanel(target);
    if (!panel) return false;
    const host = panel.closest<HTMLElement>('[data-modal-host]');
    if (!host) {
      panel.classList.add('hidden');
      panel.setAttribute('aria-hidden', 'true');
      return true;
    }

    const state = modalHostState.get(host) ?? { stack: [], previousFocus: null };
    panel.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
    const isActive = host.dataset.activeModalPanel === panel.id;
    if (!isActive) {
      state.stack = state.stack.filter((entry) => entry.id !== panel.id);
      modalHostState.set(host, state);
      return true;
    }

    let previous = options.clearStack ? undefined : state.stack.pop();
    while (previous && !document.getElementById(previous.id)?.isConnected) previous = state.stack.pop();
    if (previous) {
      const previousPanel = document.getElementById(previous.id);
      if (!previousPanel) return false;
      previousPanel.classList.remove('hidden');
      previousPanel.setAttribute('aria-hidden', 'false');
      host.dataset.activeModalPanel = previousPanel.id;
      modalHostState.set(host, state);
      syncModalBodyLock();
      focusModalPanel(previousPanel, options.returnFocusSelector);
      window.requestAnimationFrame(() => {
        if (previous.focus?.isConnected) focusElement(previous.focus);
      });
      return true;
    }

    host.classList.add('hidden');
    host.setAttribute('aria-hidden', 'true');
    delete host.dataset.activeModalPanel;
    delete host.dataset.modalUnlocked;
    delete host.dataset.modalOpenOrder;
    host.style.removeProperty('z-index');
    state.stack = [];
    modalHostState.set(host, state);
    syncModalBodyLock();
    if (options.restoreFocus !== false) {
      const previousFocus = state.previousFocus;
      state.previousFocus = null;
      window.requestAnimationFrame(() => {
        if (previousFocus?.isConnected) focusElement(previousFocus);
        else focusElement(document.getElementById('screen-root'));
      });
    }
    return true;
  };

  const closeModalHost = (hostTarget: HTMLElement | string, options: ModalHostCloseOptions = {}): boolean => {
    const host = resolveModalPanel(hostTarget);
    if (!host?.matches('[data-modal-host]')) return false;
    const activeId = host.dataset.activeModalPanel;
    const activePanel = activeId ? document.getElementById(activeId) : null;
    if (activePanel) return hideModalPanel(activePanel, { ...options, clearStack: true });
    host.classList.add('hidden');
    host.setAttribute('aria-hidden', 'true');
    delete host.dataset.activeModalPanel;
    delete host.dataset.modalUnlocked;
    delete host.dataset.modalOpenOrder;
    host.style.removeProperty('z-index');
    modalHostState.set(host, { stack: [], previousFocus: null });
    syncModalBodyLock();
    return true;
  };

  const modalPanelIsOpen = (target: HTMLElement | string): boolean => {
    const panel = resolveModalPanel(target);
    const host = panel?.closest<HTMLElement>('[data-modal-host]');
    return Boolean(panel && !panel.classList.contains('hidden') && (!host || !host.classList.contains('hidden')));
  };

  const modalPanelIsPresent = (target: HTMLElement | string): boolean => {
    const panel = resolveModalPanel(target);
    if (!panel) return false;
    const host = panel.closest<HTMLElement>('[data-modal-host]');
    if (!host) return !panel.classList.contains('hidden');
    if (host.classList.contains('hidden')) return false;
    if (host.dataset.activeModalPanel === panel.id) return true;
    return Boolean(modalHostState.get(host)?.stack.some((entry) => entry.id === panel.id));
  };

  const handleKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    const host = visibleModalHost();
    const activeId = host?.dataset.activeModalPanel;
    const panel = activeId ? document.getElementById(activeId) : null;
    if (!panel) return;
    const focusable = [...panel.querySelectorAll<HTMLElement>(modalFocusableSelector)]
      .filter((element) => element.offsetParent !== null);
    if (!focusable.length) {
      event.preventDefault();
      focusElement(panel);
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1)!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      focusElement(last);
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      focusElement(first);
    }
  };

  document.addEventListener('keydown', handleKeydown, true);

  const api: RemoteeModalHostApi = Object.freeze({
    open: showModalPanel,
    close: hideModalPanel,
    closeHost: closeModalHost,
    isOpen: modalPanelIsOpen,
    contains: modalPanelIsPresent,
    syncBodyLock: syncModalBodyLock,
  });

  return {
    api,
    destroy: () => {
      document.removeEventListener('keydown', handleKeydown, true);
      document.body.classList.remove('domain-modal-open');
    },
  };
}
