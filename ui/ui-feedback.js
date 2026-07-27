(() => {
  'use strict';

  const translate = (key, params = {}, fallback = key) => window.RemoteeI18n?.t(key, params, { defaultValue: fallback }) ?? fallback;
  const toneMeta = {
    success: { titleKey: 'common.success', icon: 'check' },
    error: { titleKey: 'common.error', icon: 'error' },
    warning: { titleKey: 'common.warning', icon: 'warning' },
    info: { titleKey: 'common.information', icon: 'info' }
  };

  const iconSvg = (name) => {
    const paths = {
      check: '<path d="m7.5 12.5 3 3 6-7"/>',
      error: '<path d="M12 7.5v5"/><path d="M12 16.5h.01"/>',
      warning: '<path d="M10.3 4.4 3.4 16.3a2 2 0 0 0 1.7 3h13.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 16.5h.01"/>',
      info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
      question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.3a2.5 2.5 0 1 1 3.8 2.1c-.9.6-1.6 1.1-1.6 2.1"/><path d="M12 17h.01"/>'
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.info}</svg>`;
  };

  function ensureToastRegion() {
    let region = document.getElementById('toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'toast-region';
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'false');
      document.body.append(region);
    }
    return region;
  }

  function removeToast(item) {
    if (!item || item.dataset.closing === 'true') return;
    item.dataset.closing = 'true';
    item.classList.add('is-leaving');
    window.setTimeout(() => item.remove(), 190);
  }

  function showToast(message, tone = 'error', options = {}) {
    const normalizedTone = toneMeta[tone] ? tone : 'info';
    const meta = toneMeta[normalizedTone];
    const duration = Math.max(1800, Number(options.duration) || (normalizedTone === 'error' ? 6000 : 4300));
    const region = ensureToastRegion();

    while (region.children.length >= 4) region.firstElementChild?.remove();

    const item = document.createElement('article');
    item.className = `toast ${normalizedTone}`;
    item.dataset.tone = normalizedTone;
    item.setAttribute('role', normalizedTone === 'error' ? 'alert' : 'status');

    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = iconSvg(options.icon || meta.icon);

    const copy = document.createElement('div');
    copy.className = 'toast-copy';
    const title = document.createElement('strong');
    title.className = 'toast-title';
    title.textContent = options.title || translate(meta.titleKey);
    const body = document.createElement('p');
    body.className = 'toast-message';
    body.textContent = String(message || '');
    copy.append(title, body);

    const close = document.createElement('button');
    close.className = 'toast-close';
    close.type = 'button';
    close.setAttribute('aria-label', translate('feedback.closeNotification'));
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>';

    const progress = document.createElement('span');
    progress.className = 'toast-progress';
    progress.style.setProperty('--toast-duration', `${duration}ms`);

    item.append(icon, copy, close, progress);
    region.append(item);

    let timer = window.setTimeout(() => removeToast(item), duration);
    close.addEventListener('click', () => {
      window.clearTimeout(timer);
      removeToast(item);
    });
    item.addEventListener('mouseenter', () => {
      window.clearTimeout(timer);
      item.classList.add('is-paused');
    });
    item.addEventListener('mouseleave', () => {
      item.classList.remove('is-paused');
      timer = window.setTimeout(() => removeToast(item), 1800);
    });
    return item;
  }

  let dialogQueue = Promise.resolve();

  function ensureDialog() {
    let backdrop = document.getElementById('system-dialog-backdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'system-dialog-backdrop';
    backdrop.className = 'system-dialog-backdrop hidden';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.innerHTML = `
      <section id="system-dialog" class="system-dialog" role="dialog" aria-modal="true" aria-labelledby="system-dialog-title" aria-describedby="system-dialog-message">
        <header class="system-dialog-header">
          <span id="system-dialog-icon" class="system-dialog-icon" aria-hidden="true"></span>
          <div class="system-dialog-heading">
            <p id="system-dialog-kicker" class="eyebrow"></p>
            <h3 id="system-dialog-title"></h3>
          </div>
          <button id="system-dialog-close" class="system-dialog-close" type="button">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
          </button>
        </header>
        <div class="system-dialog-body">
          <p id="system-dialog-message" class="system-dialog-message"></p>
          <div id="system-dialog-detail" class="system-dialog-detail hidden"></div>
          <label id="system-dialog-field" class="system-dialog-field hidden">
            <span id="system-dialog-label"></span>
            <input id="system-dialog-input" autocomplete="off" />
            <textarea id="system-dialog-textarea" rows="4"></textarea>
            <small id="system-dialog-hint" class="hidden"></small>
          </label>
        </div>
        <footer class="system-dialog-actions">
          <button id="system-dialog-cancel" class="button button-secondary" type="button"></button>
          <button id="system-dialog-confirm" class="button button-primary" type="button"></button>
        </footer>
      </section>`;
    document.body.append(backdrop);
    return backdrop;
  }

  function showDialog(options = {}) {
    return new Promise((resolve) => {
      const backdrop = ensureDialog();
      const dialog = backdrop.querySelector('#system-dialog');
      const title = backdrop.querySelector('#system-dialog-title');
      const kicker = backdrop.querySelector('#system-dialog-kicker');
      const message = backdrop.querySelector('#system-dialog-message');
      const detail = backdrop.querySelector('#system-dialog-detail');
      const icon = backdrop.querySelector('#system-dialog-icon');
      const field = backdrop.querySelector('#system-dialog-field');
      const label = backdrop.querySelector('#system-dialog-label');
      const input = backdrop.querySelector('#system-dialog-input');
      const textarea = backdrop.querySelector('#system-dialog-textarea');
      const hint = backdrop.querySelector('#system-dialog-hint');
      const confirmButton = backdrop.querySelector('#system-dialog-confirm');
      const cancelButton = backdrop.querySelector('#system-dialog-cancel');
      const closeButton = backdrop.querySelector('#system-dialog-close');
      const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const mode = options.mode === 'prompt' ? 'prompt' : 'confirm';
      const tone = ['danger', 'warning', 'info', 'success'].includes(options.tone) ? options.tone : 'warning';
      const multiline = Boolean(options.multiline);
      const activeField = multiline ? textarea : input;

      dialog.dataset.tone = tone;
      dialog.dataset.mode = mode;
      kicker.textContent = options.kicker || translate(mode === 'prompt' ? 'feedback.promptKicker' : tone === 'danger' ? 'feedback.dangerKicker' : 'feedback.confirmKicker');
      title.textContent = options.title || translate(mode === 'prompt' ? 'common.information' : 'common.confirm');
      message.textContent = options.message || '';
      icon.innerHTML = iconSvg(options.icon || (tone === 'danger' ? 'warning' : mode === 'prompt' ? 'question' : tone === 'success' ? 'check' : 'warning'));
      confirmButton.textContent = options.confirmText || translate(mode === 'prompt' ? 'common.continue' : tone === 'danger' ? 'feedback.confirmDelete' : 'common.confirm');
      cancelButton.textContent = options.cancelText || translate('common.cancel');
      closeButton.setAttribute('aria-label', translate('common.close'));

      if (options.detail) {
        detail.textContent = options.detail;
        detail.classList.remove('hidden');
      } else {
        detail.textContent = '';
        detail.classList.add('hidden');
      }

      if (mode === 'prompt') {
        field.classList.remove('hidden');
        label.textContent = options.label || translate('common.value');
        input.classList.toggle('hidden', multiline);
        textarea.classList.toggle('hidden', !multiline);
        activeField.value = options.value == null ? '' : String(options.value);
        activeField.placeholder = options.placeholder || '';
        activeField.required = Boolean(options.required);
        if (!multiline) {
          input.type = options.inputType || 'text';
          input.min = options.min == null ? '' : String(options.min);
          input.max = options.max == null ? '' : String(options.max);
          input.step = options.step == null ? '' : String(options.step);
        }
        if (options.hint) {
          hint.textContent = options.hint;
          hint.classList.remove('hidden');
        } else {
          hint.textContent = '';
          hint.classList.add('hidden');
        }
      } else {
        field.classList.add('hidden');
        input.value = '';
        textarea.value = '';
      }

      backdrop.classList.remove('hidden');
      backdrop.setAttribute('aria-hidden', 'false');
      document.body.classList.add('system-dialog-open');

      const focusableSelector = 'button:not([disabled]), input:not([disabled]):not(.hidden), textarea:not([disabled]):not(.hidden)';

      const finish = (result) => {
        backdrop.classList.add('is-closing');
        const cleanup = () => {
          backdrop.classList.add('hidden');
          backdrop.classList.remove('is-closing');
          backdrop.setAttribute('aria-hidden', 'true');
          document.body.classList.remove('system-dialog-open');
          confirmButton.removeEventListener('click', onConfirm);
          cancelButton.removeEventListener('click', onCancel);
          closeButton.removeEventListener('click', onCancel);
          backdrop.removeEventListener('mousedown', onBackdrop);
          document.removeEventListener('keydown', onKeydown, true);
          if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
          resolve(result);
        };
        window.setTimeout(cleanup, 170);
      };

      const onConfirm = () => {
        if (mode === 'prompt') {
          if (!activeField.reportValidity()) return;
          finish(activeField.value);
        } else finish(true);
      };
      const onCancel = () => finish(mode === 'prompt' ? null : false);
      const onBackdrop = (event) => { if (event.target === backdrop) onCancel(); };
      const onKeydown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
          return;
        }
        if (event.key === 'Tab') {
          const focusable = [...dialog.querySelectorAll(focusableSelector)].filter((element) => element.offsetParent !== null);
          if (!focusable.length) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          return;
        }
        const shouldSubmit = event.key === 'Enter' && (!multiline || event.ctrlKey || event.metaKey);
        if (shouldSubmit && !event.isComposing) {
          event.preventDefault();
          onConfirm();
        }
      };

      confirmButton.addEventListener('click', onConfirm);
      cancelButton.addEventListener('click', onCancel);
      closeButton.addEventListener('click', onCancel);
      backdrop.addEventListener('mousedown', onBackdrop);
      document.addEventListener('keydown', onKeydown, true);
      window.requestAnimationFrame(() => {
        if (mode === 'prompt') {
          activeField.focus();
          if (options.select !== false) activeField.select();
        } else confirmButton.focus();
      });
    });
  }

  function enqueueDialog(options) {
    const next = dialogQueue.then(() => showDialog(options), () => showDialog(options));
    dialogQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  const modalHostState = new WeakMap();
  let modalHostSequence = 0;
  const modalFocusableSelector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  function resolveModalPanel(target) {
    if (target instanceof HTMLElement) return target;
    if (typeof target === 'string') return document.getElementById(target);
    return null;
  }

  function visibleModalHost() {
    const lockingHostSelector = '[data-modal-host]:not(.hidden):not([data-modal-unlocked="true"])';
    const focusedHost = document.activeElement?.closest?.(lockingHostSelector);
    if (focusedHost) return focusedHost;
    return [...document.querySelectorAll(lockingHostSelector)]
      .sort((left, right) => Number(left.dataset.modalOpenOrder || 0) - Number(right.dataset.modalOpenOrder || 0))
      .at(-1) || null;
  }

  function syncModalBodyLock() {
    const shouldLock = [...document.querySelectorAll('[data-modal-host]:not(.hidden)')]
      .some((host) => host.dataset.modalUnlocked !== 'true');
    document.body.classList.toggle('domain-modal-open', shouldLock);
  }

  function focusModalPanel(panel, preferredSelector = '') {
    window.requestAnimationFrame(() => {
      if (!panel?.isConnected || panel.classList.contains('hidden')) return;
      const preferred = preferredSelector ? panel.querySelector(preferredSelector) : null;
      const focusable = preferred || [...panel.querySelectorAll(modalFocusableSelector)]
        .find((element) => element.offsetParent !== null);
      (focusable || panel).focus?.({ preventScroll: true });
    });
  }

  function showModalPanel(target, options = {}) {
    const panel = resolveModalPanel(target);
    if (!panel) return null;
    const host = panel.closest('[data-modal-host]');
    if (!host) {
      panel.classList.remove('hidden');
      panel.setAttribute('aria-hidden', 'false');
      focusModalPanel(panel, options.focus);
      return panel;
    }

    const state = modalHostState.get(host) || { stack: [], previousFocus: null };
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

    host.querySelectorAll('[data-modal-panel]').forEach((candidate) => {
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
  }

  function hideModalPanel(target, options = {}) {
    const panel = resolveModalPanel(target);
    if (!panel) return false;
    const host = panel.closest('[data-modal-host]');
    if (!host) {
      panel.classList.add('hidden');
      panel.setAttribute('aria-hidden', 'true');
      return true;
    }

    const state = modalHostState.get(host) || { stack: [], previousFocus: null };
    panel.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
    const isActive = host.dataset.activeModalPanel === panel.id;
    if (!isActive) {
      state.stack = state.stack.filter((entry) => entry.id !== panel.id);
      modalHostState.set(host, state);
      return true;
    }

    let previous = options.clearStack ? null : state.stack.pop();
    while (previous && !document.getElementById(previous.id)?.isConnected) previous = state.stack.pop();
    if (previous) {
      const previousPanel = document.getElementById(previous.id);
      previousPanel.classList.remove('hidden');
      previousPanel.setAttribute('aria-hidden', 'false');
      host.dataset.activeModalPanel = previousPanel.id;
      modalHostState.set(host, state);
      syncModalBodyLock();
      focusModalPanel(previousPanel, options.returnFocusSelector);
      window.requestAnimationFrame(() => previous.focus?.isConnected && previous.focus.focus({ preventScroll: true }));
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
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        else document.getElementById('screen-root')?.focus?.({ preventScroll: true });
      });
    }
    return true;
  }

  function closeModalHost(hostTarget, options = {}) {
    const host = hostTarget instanceof HTMLElement ? hostTarget : document.getElementById(hostTarget);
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
  }

  function modalPanelIsOpen(target) {
    const panel = resolveModalPanel(target);
    const host = panel?.closest('[data-modal-host]');
    return Boolean(panel && !panel.classList.contains('hidden') && (!host || !host.classList.contains('hidden')));
  }

  function modalPanelIsPresent(target) {
    const panel = resolveModalPanel(target);
    if (!panel) return false;
    const host = panel.closest('[data-modal-host]');
    if (!host) return !panel.classList.contains('hidden');
    if (host.classList.contains('hidden')) return false;
    if (host.dataset.activeModalPanel === panel.id) return true;
    return Boolean(modalHostState.get(host)?.stack.some((entry) => entry.id === panel.id));
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const host = visibleModalHost();
    const activeId = host?.dataset.activeModalPanel;
    const panel = activeId ? document.getElementById(activeId) : null;
    if (!panel) return;
    const focusable = [...panel.querySelectorAll(modalFocusableSelector)]
      .filter((element) => element.offsetParent !== null);
    if (!focusable.length) {
      event.preventDefault();
      panel.focus?.();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, true);

  window.systemToast = showToast;
  window.systemConfirm = (options) => enqueueDialog({ ...options, mode: 'confirm' });
  window.systemPrompt = (options) => enqueueDialog({ ...options, mode: 'prompt' });
  window.RemoteeModalHost = Object.freeze({
    open: showModalPanel,
    close: hideModalPanel,
    closeHost: closeModalHost,
    isOpen: modalPanelIsOpen,
    contains: modalPanelIsPresent,
    syncBodyLock: syncModalBodyLock
  });
})();
