const state = { user: null, screen: 'dashboard', mountedScreen: null };
let redirectingToLogin = false;
let pageOverscrollOffset = 0;
let pageOverscrollReleaseTimer = null;
let pageOverscrollTouchY = null;
let pageOverscrollTouchScrollable = false;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const tr = (key, params = {}, options = {}) => window.RemoteeI18n?.t(key, params, options) ?? options.defaultValue ?? key;

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
}

function toast(message, type = 'error', options = {}) {
  if (typeof window.systemToast === 'function') return window.systemToast(message, type, options);
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.textContent = message;
  $('#toast-region')?.append(item);
  setTimeout(() => item.remove(), 4200);
  return item;
}

function confirmAction(options = {}) {
  if (typeof window.systemConfirm === 'function') return window.systemConfirm(options);
  return Promise.resolve(window.confirm([options.message, options.detail].filter(Boolean).join('\n\n')));
}

async function requestSecurityReauthenticationBridge() {
  const requestReauthentication = window.RemoteeReactSecurity?.requestReauthentication;
  if (typeof requestReauthentication !== 'function') throw new Error('Không thể mở xác thực lại.');
  await requestReauthentication();
}

async function api(path, options = {}) {
  const { _reauthRetried = false, ...fetchOptions } = options;
  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const headers = new Headers(fetchOptions.headers || {});
  if (fetchOptions.body && !isFormData && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!headers.has('Accept-Language')) headers.set('Accept-Language', window.RemoteeI18n?.getLanguage?.() || document.documentElement.lang || 'vi');
  const request = { credentials: 'same-origin', ...fetchOptions, headers };
  let response;
  try {
    response = await fetch(path, request);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(tr('api.networkError'));
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 428 && payload.reauthRequired && !_reauthRetried) {
      await requestSecurityReauthenticationBridge();
      return api(path, { ...fetchOptions, _reauthRetried: true });
    }
    if (response.status === 401 && path !== '/api/auth/login') showLogin();
    const error = new Error(payload.error || tr('api.requestFailed'));
    error.status = response.status;
    error.code = payload.code || '';
    throw error;
  }
  return payload;
}

function roleLabel(role) { return ({ admin: 'Admin', operator: 'Operator', viewer: 'Viewer' })[role] || role; }
function rolePill(role) { return `<span class="role-pill role-${escapeHtml(role)}">${escapeHtml(roleLabel(role))}</span>`; }
function initials(value) { return String(value || '?').trim().slice(0, 1).toUpperCase(); }
function setAvatarElement(element, displayName, avatarUrl = '') {
  if (!element) return;
  element.replaceChildren();
  element.classList.toggle('has-image', Boolean(avatarUrl));
  if (!avatarUrl) {
    element.textContent = initials(displayName);
    return;
  }
  const image = document.createElement('img');
  image.alt = '';
  image.src = avatarUrl;
  image.addEventListener('error', () => {
    if (!image.isConnected) return;
    element.classList.remove('has-image');
    element.textContent = initials(displayName);
  }, { once: true });
  element.append(image);
}

function avatarMarkup(displayName, avatarUrl = '') {
  return avatarUrl
    ? `<img src="${escapeHtml(avatarUrl)}" alt="" loading="lazy" />`
    : escapeHtml(initials(displayName));
}

function syncCurrentUserAvatar() {
  if (!state.user) return;
  setAvatarElement($('#sidebar-avatar'), state.user.displayName, state.user.avatarUrl);
}

function dateTime(value) {
  return window.RemoteeI18n?.formatDate(value, { dateStyle: 'medium', timeStyle: 'short' }) || '–';
}
function dateOnly(value) {
  if (!value) return tr('common.notUpdated');
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? tr('common.notUpdated') : (window.RemoteeI18n?.formatDate(date, { dateStyle: 'long' }) || '–');
}
function friendPresenceLabel(friend) {
  if (friend.online) return tr('presence.online');
  const lastSeenAt = new Date(friend.lastSeenAt || '').getTime();
  if (!Number.isFinite(lastSeenAt)) return tr('presence.noRecent');
  return tr('presence.lastActive', { time: window.RemoteeI18n?.formatRelativeTime(lastSeenAt) || dateTime(lastSeenAt) });
}
const uiIconSpriteUrl = '/assets/symbol/ui-icons.svg?v=20260714-01';

function uiIcon(name, attributes = 'aria-hidden="true"') {
  const iconName = String(name || '').replace(/[^a-z0-9-]/gi, '');
  return `<svg viewBox="0 0 24 24" ${attributes}><use href="${uiIconSpriteUrl}#icon-${iconName}"></use></svg>`;
}

function profileFriendIcon(kind) {
  const iconNames = { friend: 'friend-check', cancel: 'friend-remove', accept: 'friend-check', add: 'friend-add' };
  return uiIcon(iconNames[kind] || 'friend-add');
}
function bytes(value) { if (!value) return tr('common.notAvailable'); const units = ['B', 'KB', 'MB', 'GB', 'TB']; let amount = Number(value); let unit = 0; while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; } return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]} RAM`; }
function formatBytes(value) { const units = ['B', 'KB', 'MB', 'GB', 'TB']; let amount = Number(value) || 0; let unit = 0; while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; } return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`; }
function formatRate(value) { return `${formatBytes(value)}/s`; }
function percent(value) { return Math.max(0, Math.min(100, Number(value) || 0)); }
function formatUptime(value) { const totalMinutes = Math.max(0, Math.floor((Number(value) || 0) / 60)); const days = Math.floor(totalMinutes / 1440); const hours = Math.floor((totalMinutes % 1440) / 60); const minutes = totalMinutes % 60; return [days ? tr('time.days', { count: days }) : '', hours ? tr('time.hours', { count: hours }) : '', tr('time.minutes', { count: minutes })].filter(Boolean).join(' '); }

function pageOverscrollContent() {
  return document.querySelector('.main-content');
}

function pageOverscrollReduced() {
  return Boolean(document.documentElement.dataset.reduceMotion === 'true' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function pageOverscrollBlocked() {
  if (!state.user || pageOverscrollReduced()) return true;
  if (document.fullscreenElement || document.webkitFullscreenElement) return true;
  return Boolean(document.querySelector('.modal-backdrop:not(.hidden), .file-viewer-backdrop:not(.hidden):not(.is-inline-pip)'));
}

function nearestVerticalScroller(target) {
  let element = target instanceof Element ? target : target?.parentElement;
  while (element && element !== document.body && element !== document.documentElement) {
    const style = window.getComputedStyle(element);
    const overflowY = style.overflowY;
    if (/(auto|scroll|overlay)/.test(overflowY) && element.scrollHeight > element.clientHeight + 1) return element;
    element = element.parentElement;
  }
  return null;
}

function pageScrollBounds() {
  const root = document.scrollingElement || document.documentElement;
  const max = Math.max(0, root.scrollHeight - window.innerHeight);
  return { top: root.scrollTop <= 0.5, bottom: root.scrollTop >= max - 0.5, max };
}

function applyPageOverscroll(offset, immediate = true) {
  const content = pageOverscrollContent();
  if (!content) return;
  pageOverscrollOffset = Math.max(-30, Math.min(30, Number(offset) || 0));
  content.classList.toggle('is-page-overscrolling', immediate && pageOverscrollOffset !== 0);
  content.classList.toggle('is-page-rebounding', !immediate);
  content.style.setProperty('--page-overscroll-y', `${pageOverscrollOffset.toFixed(2)}px`);
}

function releasePageOverscroll(delay = 75) {
  if (pageOverscrollReleaseTimer) window.clearTimeout(pageOverscrollReleaseTimer);
  pageOverscrollReleaseTimer = window.setTimeout(() => {
    pageOverscrollReleaseTimer = null;
    const content = pageOverscrollContent();
    if (!content || pageOverscrollOffset === 0) return;
    applyPageOverscroll(0, false);
    window.setTimeout(() => {
      content.classList.remove('is-page-rebounding', 'is-page-overscrolling');
      content.style.removeProperty('--page-overscroll-y');
    }, 460);
  }, delay);
}

function stretchPageOverscroll(delta) {
  const direction = Math.sign(delta);
  const existing = Math.abs(pageOverscrollOffset);
  const resistance = Math.max(0.12, 1 - existing / 34);
  const movement = Math.min(11, Math.abs(delta) * 0.12 + 1.4) * resistance;
  const next = direction === Math.sign(pageOverscrollOffset) || pageOverscrollOffset === 0
    ? pageOverscrollOffset + direction * movement
    : direction * movement;
  applyPageOverscroll(next, true);
  releasePageOverscroll();
}

function handlePageOverscrollWheel(event) {
  if (event.defaultPrevented || event.target.closest?.('.history-chart-stage')) return;
  if (pageOverscrollBlocked() || event.ctrlKey || Math.abs(event.deltaY) < 0.5) return;
  if (nearestVerticalScroller(event.target)) return;
  const bounds = pageScrollBounds();
  const pullDownAtTop = event.deltaY < 0 && bounds.top;
  const pushUpAtBottom = event.deltaY > 0 && bounds.bottom;
  if (!pullDownAtTop && !pushUpAtBottom) {
    if (pageOverscrollOffset) releasePageOverscroll(0);
    return;
  }
  event.preventDefault();
  stretchPageOverscroll(pullDownAtTop ? Math.abs(event.deltaY) : -Math.abs(event.deltaY));
}

function handlePageOverscrollTouchStart(event) {
  if (event.touches.length !== 1 || pageOverscrollBlocked()) {
    pageOverscrollTouchY = null;
    return;
  }
  pageOverscrollTouchY = event.touches[0].clientY;
  pageOverscrollTouchScrollable = Boolean(nearestVerticalScroller(event.target));
}

function handlePageOverscrollTouchMove(event) {
  if (pageOverscrollTouchY === null || event.touches.length !== 1 || pageOverscrollTouchScrollable || pageOverscrollBlocked()) return;
  const currentY = event.touches[0].clientY;
  const movement = currentY - pageOverscrollTouchY;
  pageOverscrollTouchY = currentY;
  const bounds = pageScrollBounds();
  const pullDownAtTop = movement > 0 && bounds.top;
  const pushUpAtBottom = movement < 0 && bounds.bottom;
  if (!pullDownAtTop && !pushUpAtBottom) return;
  event.preventDefault();
  stretchPageOverscroll(movement * 0.82);
}

function handlePageOverscrollTouchEnd() {
  pageOverscrollTouchY = null;
  pageOverscrollTouchScrollable = false;
  releasePageOverscroll(0);
}

function showLogin() {
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  state.user = null;
  state.mountedScreen = null;
  const currentPath = `${window.location.pathname}${window.location.search}`;
  const next = /^\/(?:dashboard|containers|files|chat|members|users|activity|profile|settings|security)(?:\?|$)/.test(currentPath)
    ? `?next=${encodeURIComponent(currentPath)}`
    : '';
  window.location.replace(`/login${next}`);
}

function applyRoleVisibility() {
  const isAdmin = state.user?.role === 'admin';
  $$('.admin-only').forEach((item) => item.classList.toggle('hidden', !isAdmin));
}

function syncLegacyRoute(route) {
  if (!route) return;
  state.screen = route.screen || 'dashboard';
  state.mountedScreen = state.screen;
}

async function beforeUnmountLegacyScreen() {
  document.querySelectorAll('#screen-root [data-modal-host]').forEach((host) => {
    window.RemoteeModalHost?.closeHost?.(host, { restoreFocus: false });
  });
  state.mountedScreen = null;
}

function handleLegacyLocationChange(route) {
  syncLegacyRoute(route);
}

async function showApp(user) {
  state.user = user;

  $('#boot-screen')?.classList.add('hidden');
  $('#app-shell')?.classList.remove('hidden');
  syncWorkspaceContext();
  window.RemoteeFriends?.closePanels?.();
  if ($('#sidebar-name')) $('#sidebar-name').textContent = user.displayName;
  if ($('#sidebar-role')) $('#sidebar-role').textContent = roleLabel(user.role);
  syncCurrentUserAvatar();
  applyRoleVisibility();
  const returnPath = new URLSearchParams(window.location.search).get('next') || '';
  if (/^\/share\/(?:[A-Za-z0-9-]{36}|[A-Fa-f0-9]{64})(?:\/download)?(?:\?path=.*)?$/.test(returnPath)) {
    window.location.replace(returnPath);
    return;
  }
  syncLegacyRoute(window.RemoteeNavigation?.getRoute?.());
}

function normalizeFilePath(path = '') {
  return String(path || '').replace(/^\/+|\/+$/g, '');
}

function canOpenScreen(screen) {
  return Boolean(window.RemoteeNavigation?.canOpenScreen?.(screen));
}

function isMounted(screen) {
  return state.screen === screen && state.mountedScreen === screen;
}

async function navigate(screen, options = {}) {
  return window.RemoteeNavigation?.navigate?.(screen, options) ?? false;
}

async function refreshScreen() {
  try {
    await window.RemoteeNavigation?.refresh?.();
  } catch (error) {
    toast(error.message);
  }
}

function syncWorkspaceContext() {
  const hostname = window.location.hostname || 'remotee-server';
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname) || hostname.endsWith('.local');
  const environment = $('#workspace-environment');
  const server = $('#workspace-server');
  if (environment) environment.textContent = tr(local ? 'shell.localEnvironment' : 'shell.productionEnvironment');
  if (server) {
    server.textContent = hostname;
    server.title = hostname;
  }
  $('#app-shell')?.setAttribute('data-role', state.user?.role || 'viewer');
}

function parentDirectory(path = '') {
  const normalized = normalizeFilePath(path);
  const index = normalized.lastIndexOf('/');
  return index > -1 ? normalized.slice(0, index) : '';
}

function openFilePreview(path) {
  const normalized = normalizeFilePath(path || '');
  if (!normalized) return;
  const route = window.RemoteeNavigation?.getRoute?.();
  window.RemoteeReactScreens?.previewFile?.(route?.fileVolumeId || 'samba', normalized);
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* Local logout is still safe. */ }
  window.location.replace('/login');
}

document.addEventListener('click', (event) => {
  const preview = event.target instanceof Element ? event.target.closest('[data-file-preview]') : null;
  if (!preview || !isMounted('files')) return;
  event.preventDefault();
  openFilePreview(preview.dataset.filePreviewPath);
});

$('#logout-button').addEventListener('click', logout);
$('#refresh-button')?.addEventListener('click', refreshScreen);


document.addEventListener('remotee-language-change', () => {
  if (state.user) syncWorkspaceContext();
});

window.RemoteeLegacyScreenAdapter = Object.freeze({
  beforeUnmount: beforeUnmountLegacyScreen,
  syncRoute: syncLegacyRoute,
  handleLocationChange: handleLegacyLocationChange
});

window.RemoteeCommandBridge = {
  api,
  toast,
  confirmAction,
  requestSecurityReauthentication: requestSecurityReauthenticationBridge,
  isAuthenticated: () => Boolean(state.user),
  canOpenScreen: (screen) => canOpenScreen(screen),
  navigate: async (screen) => navigate(screen),
  refresh: async () => refreshScreen(),
  toggleTheme: () => window.RemoteePreferences?.toggleTheme(),
  openContainer: async (name) => {
    await navigate('containers');
    window.RemoteeReactScreens?.focusContainer?.(name || '');
    return true;
  },
  containerAction: async (id, action, name = '') => {
    const completed = await window.RemoteeReactScreens?.runContainerAction?.(id, action, name);
    window.RemoteeCommandPalette?.clearCache?.();
    return completed !== false;
  },
  openStack: async (id) => {
    await navigate('containers');
    window.RemoteeReactScreens?.openStack?.(Number(id));
    return true;
  },
  openFile: async (item) => {
    const path = normalizeFilePath(item?.path || '');
    const target = item?.directory ? path : parentDirectory(path);
    await navigate('files', { filePath: target, fileVolumeId: 'samba' });
    window.RemoteeReactScreens?.navigateFiles?.('samba', target, path);
    return true;
  },
  previewFile: async (path, volume = 'samba') => {
    const normalized = normalizeFilePath(path);
    await navigate('files', { filePath: parentDirectory(normalized), fileVolumeId: volume });
    window.RemoteeReactScreens?.navigateFiles?.(volume, parentDirectory(normalized), normalized);
    window.RemoteeReactScreens?.previewFile?.(volume, normalized);
    return true;
  },
  shareFile: async (item) => {
    const path = normalizeFilePath(item?.path || '');
    if (!path) throw new Error('Không xác định được tệp hoặc thư mục cần chia sẻ.');
    const shareItem = {
      name: item?.name || path.split('/').pop() || path,
      path,
      directory: Boolean(item?.directory),
      size: Number(item?.size) || 0,
      modifiedAt: item?.modifiedAt || ''
    };
    const route = window.RemoteeNavigation?.getRoute?.();
    if (route?.screen !== 'files' || route.fileVolumeId !== 'samba') {
      await navigate('files', { filePath: parentDirectory(path), fileVolumeId: 'samba' });
      window.RemoteeReactScreens?.navigateFiles?.('samba', parentDirectory(path), path);
    }
    window.RemoteeReactScreens?.shareFile?.(shareItem);
    return true;
  },
  openProfile: async (id) => {
    await navigate('profile', { profileId: Number(id) || Number(state.user?.id) });
    return true;
  },
  openConversation: async (id) => {
    await navigate('chat');
    window.RemoteeReactScreens?.openChatConversation?.(Number(id));
    return true;
  },
  refreshFriends: async () => window.RemoteeFriends?.refresh?.(),
  getUiSettings: () => window.RemoteePreferences?.get(),
  previewUiSettings: (preferences = {}, restartPolling = false) => window.RemoteePreferences?.preview(preferences, Boolean(restartPolling), 'legacy-adapter'),
  syncCurrentUser: (patch = {}) => {
    if (!state.user) return;
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) state.user.displayName = patch.displayName.trim();
    if (typeof patch.avatarUrl === 'string') state.user.avatarUrl = patch.avatarUrl;
    if (typeof patch.coverUrl === 'string') state.user.coverUrl = patch.coverUrl;
    const sidebarName = $('#sidebar-name');
    if (sidebarName) sidebarName.textContent = state.user.displayName;
    syncCurrentUserAvatar();
  },
  notifyChat: (notification = {}) => window.RemoteeNotifications?.notifyChat?.(notification),
  openAudit: async () => navigate('activity'),
  reportDashboardDocker: (docker) => window.RemoteeNotifications?.reportDocker?.(docker),
  reportDashboardMetrics: (metrics) => window.RemoteeNotifications?.reportMetrics?.(metrics),
  reportDashboardMetricsError: (message) => window.RemoteeNotifications?.reportMetricsError?.(message),

};


async function bootstrapRemoteeLegacy(initialUser = null) {
  if (window.RemoteeLegacyBootstrapped) return;
  window.RemoteeLegacyBootstrapped = true;
  try {
    const user = initialUser || (await api('/api/auth/me')).user;
    await showApp(user);
  } catch (_) {
    window.RemoteeLegacyBootstrapped = false;
    showLogin();
  }
}

window.RemoteeLegacyBootstrap = bootstrapRemoteeLegacy;
if (!document.getElementById('root')) {
  if (window.RemoteeLegacyDependenciesReady) {
    void bootstrapRemoteeLegacy();
  } else {
    window.addEventListener('remotee-legacy-dependencies-ready', () => void bootstrapRemoteeLegacy(), { once: true });
  }
}
