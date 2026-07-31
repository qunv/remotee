(() => {
  'use strict';

  const rememberLoginStorageKey = 'remotee-remember-login';
  const rememberedUsernameStorageKey = 'remotee-remembered-username';
  const preferenceMaxAgeSeconds = 365 * 24 * 60 * 60;
  let submitting = false;

  const $ = (selector) => document.querySelector(selector);
  const tr = (key, params = {}, options = {}) => window.RemoteeI18n?.t(key, params, options) ?? options.defaultValue ?? key;

  function readCookie(name) {
    const prefix = `${encodeURIComponent(name)}=`;
    return document.cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(prefix))?.slice(prefix.length) || '';
  }

  function decodeCookie(value) {
    try { return decodeURIComponent(value || ''); } catch (_) { return ''; }
  }

  function writeCookie(name, value) {
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Path=/; Max-Age=${preferenceMaxAgeSeconds}; SameSite=Lax`;
  }

  function deleteCookie(name) {
    document.cookie = `${encodeURIComponent(name)}=; Path=/; Max-Age=0; SameSite=Lax`;
  }

  function restoreLoginPreference() {
    let rememberUsername = false;
    let username = '';
    try {
      rememberUsername = (window.localStorage.getItem(rememberLoginStorageKey) || decodeCookie(readCookie(rememberLoginStorageKey))) === 'true';
      username = window.localStorage.getItem(rememberedUsernameStorageKey) || decodeCookie(readCookie(rememberedUsernameStorageKey));
    } catch (_) {
      rememberUsername = decodeCookie(readCookie(rememberLoginStorageKey)) === 'true';
      username = decodeCookie(readCookie(rememberedUsernameStorageKey));
    }
    $('#login-remember').checked = rememberUsername;
    if (rememberUsername) $('#login-username').value = username;
  }

  function saveLoginPreference() {
    const remember = $('#login-remember').checked;
    const username = $('#login-username').value.trim();
    try {
      if (remember) {
        window.localStorage.setItem(rememberLoginStorageKey, 'true');
        window.localStorage.setItem(rememberedUsernameStorageKey, username);
      } else {
        window.localStorage.removeItem(rememberLoginStorageKey);
        window.localStorage.removeItem(rememberedUsernameStorageKey);
      }
    } catch (_) { /* Preference persistence is optional. */ }
    if (remember) {
      writeCookie(rememberLoginStorageKey, 'true');
      writeCookie(rememberedUsernameStorageKey, username);
    } else {
      deleteCookie(rememberLoginStorageKey);
      deleteCookie(rememberedUsernameStorageKey);
    }
  }

  function safeNextPath() {
    const raw = new URLSearchParams(window.location.search).get('next') || '/dashboard';
    let target;
    try {
      target = new URL(raw, window.location.origin);
    } catch (_) {
      return '/dashboard';
    }
    if (target.origin !== window.location.origin) return '/dashboard';
    const path = `${target.pathname}${target.search}${target.hash}`;
    const appRoute = /^\/(?:dashboard|containers|files|chat|members|users|activity|profile|settings|security)(?:[/?#]|$)/;
    const shareRoute = /^\/share\/(?:[A-Za-z0-9-]{36}|[A-Fa-f0-9]{64})(?:\/download)?(?:[?#].*)?$/;
    return appRoute.test(path) || shareRoute.test(path) ? path : '/dashboard';
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (!headers.has('Accept-Language')) headers.set('Accept-Language', window.RemoteeI18n?.getLanguage?.() || document.documentElement.lang || 'vi');
    let response;
    try {
      response = await fetch(path, { credentials: 'same-origin', ...options, headers });
    } catch (_) {
      throw new Error(tr('api.networkError'));
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || tr('api.requestFailed'));
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function showError(message = '') {
    const error = $('#login-error');
    error.textContent = message;
    error.classList.toggle('hidden', !message);
  }

  function setSubmitting(value) {
    submitting = value;
    $('#login-submit').disabled = value;
    $('#login-submit-label').textContent = tr(value ? 'auth.signingIn' : 'auth.signIn');
    $('#login-form').setAttribute('aria-busy', String(value));
  }

  function revealLogin() {
    $('#boot-screen').classList.add('hidden');
    $('#login-screen').classList.remove('hidden');
    const username = $('#login-username');
    const password = $('#login-password');
    window.setTimeout(() => (username.value ? password : username).focus(), 0);
  }

  async function submitLogin(event) {
    event.preventDefault();
    if (submitting) return;
    const username = $('#login-username');
    const password = $('#login-password');
    if (!username.reportValidity() || !password.reportValidity()) return;
    showError();
    setSubmitting(true);
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.value.trim(), password: password.value })
      });
      saveLoginPreference();
      window.location.replace(safeNextPath());
    } catch (error) {
      showError(error.message || tr('auth.loginFailed'));
      password.select();
      setSubmitting(false);
    }
  }

  $('#login-form').addEventListener('submit', submitLogin);
  $('#login-remember').addEventListener('change', () => {
    if (!$('#login-remember').checked) saveLoginPreference();
  });
  const languageSelect = $('[data-language-select]');
  const translateLogin = () => {
    window.RemoteeI18n?.translate?.(document);
    if (!submitting) $('#login-submit-label').textContent = tr('auth.signIn');
  };
  languageSelect?.addEventListener('change', () => {
    window.RemoteeI18n?.setLanguage?.(languageSelect.value);
    translateLogin();
  });
  document.addEventListener('remotee-language-change', translateLogin);

  restoreLoginPreference();
  translateLogin();

  (async function bootstrapLogin() {
    try {
      await api('/api/auth/me');
      window.location.replace(safeNextPath());
    } catch (error) {
      if (error.status !== 401 && error.message) showError(error.message);
      revealLogin();
    }
  })();
})();
