const state = { user: null, screen: 'dashboard', mountedScreen: null, screenVersion: 0, containers: [], images: [], stacks: [], discoveredStacks: [], stackPermissions: null, stackDetail: null, dockerView: 'stacks', users: [], sites: [], members: [], profile: null, profileId: null, files: [], filePath: '', fileHighlightPath: '', filePermissions: null, fileViewMode: 'list', fileHasMore: false, fileNextOffset: 0, filePageSize: 1000, fileVolumes: [], fileVolumeId: 'samba', fileVolumeKind: 'samba', chatConversations: [], chatUsers: [], chatConversationId: null, chatMessages: [], chatMessageSignature: '', chatPendingFiles: [], chatPendingSamba: [], chatSelectedUserIds: [], chatSambaPath: '', chatSambaItems: [], friends: [], incomingFriendRequests: [], friendAcceptances: [], activityVisible: true, friendsSidebarOpen: false, dashboard: null, dashboardStacks: [], dashboardAudit: [], auditEvents: [], systemMetrics: null, systemMetricHistory: [], notifications: [], notificationConditions: {}, notificationOpen: false, notificationShowAll: false };
let dashboardMetricsTimer = null;
let healthNotificationTimer = null;
let systemMetricsRequestInFlight = false;
let systemMetricHistoryRequestInFlight = false;
let metricChartViewport = { startAt: 0, endAt: 0, followLive: true };
let friendsRequest = null;
let friendsLoaded = false;
let friendsQuickOpen = false;
let presenceUpdateInFlight = false;
let presenceRevision = 0;
let fileInfoState = null;
let shareUsers = [];
let shareRecipientSelection = new Set();
let fileShareHistory = [];
let fileShareHistoryRequestVersion = 0;
let securityReauthResolve = null;
let securityReauthReject = null;
let securitySessions = [];
let securityTokens = [];
let securityNotifications = [];
let securityAllowlist = [];
let securityVault = [];
let securityAuditIntegrity = null;
let fileInfoRequestVersion = 0;
let fileDirectoryRequestVersion = 0;
let fileVolumePollingTimer = null;
let fileVolumeRefreshInFlight = false;
let fileClipboard = null;
let fileMovePickerState = { source: null, path: '', requestVersion: 0, moving: false };
let activeTextDocument = null;
let clientDriveRootHandle = null;
let clientDriveStoredHandle = null;
let clientDriveLabel = '';
let clientDriveRestoreOwner = '';
let clientDriveDatabasePromise = null;
const clientDriveHandles = new Map();
let clientTextObjectUrl = '';
let clientImageObjectUrl = '';
let clientVideoObjectUrl = '';
let imageViewerState = { scale: 1, x: 0, y: 0, dragging: false, pointerId: null, startX: 0, startY: 0, originX: 0, originY: 0 };
let videoViewerPipMinimized = false;
let videoViewerInlinePip = false;
let videoViewerClosing = false;
let videoProgressState = null;
let videoProgressSaveTimer = null;
let pageOverscrollOffset = 0;
let pageOverscrollReleaseTimer = null;
let pageOverscrollTouchY = null;
let pageOverscrollTouchScrollable = false;
let profileMediaBusy = false;
let userSettingsSaveTimer = null;
let userSettingsSaveGeneration = 0;
const friendActionsInFlight = new Set();

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const screenDefinitions = {
  dashboard: { kicker: 'OVERVIEW', title: 'Tổng quan', template: '/assets/screens/dashboard.html', path: '/dashboard' },
  containers: { kicker: 'DOCKER', title: 'Docker workspace', template: '/assets/screens/containers.html', path: '/containers' },
  files: { kicker: 'SAMBA WORKSPACE', title: 'Quản lý tệp', template: '/assets/screens/files.html', path: '/files' },
  chat: { kicker: 'TEAM MESSAGING', title: 'Nhắn tin', template: '/assets/screens/chat.html', path: '/chat' },
  members: { kicker: 'TEAM DIRECTORY', title: 'Thành viên', template: '/assets/screens/members.html', path: '/members' },
  users: { kicker: 'ACCESS CONTROL', title: 'Người dùng', template: '/assets/screens/users.html', path: '/users' },
  activity: { kicker: 'AUDIT TRAIL', title: 'Nhật ký hoạt động', template: '/assets/screens/activity.html', path: '/activity' },
  profile: { kicker: 'ACCOUNT', title: 'Hồ sơ của tôi', template: '/assets/screens/profile.html', path: '/profile' },
  settings: { kicker: 'PREFERENCES', title: 'Cài đặt', template: '/assets/screens/settings.html', path: '/settings' },
  security: { kicker: 'SECURITY POSTURE', title: 'Security Center', template: '/assets/screens/security.html', path: '/security' }
};
const screenTemplates = new Map();
const themeStorageKey = 'remotee-theme';
const rememberLoginStorageKey = 'remotee-remember-login';
const rememberedUsernameStorageKey = 'remotee-remembered-username';
const transferStateStorageKey = 'remotee-transfer-state';
const fileViewStorageKey = 'remotee-file-view';
const clientDriveDatabaseName = 'remotee-client-drives';
const clientDriveStoreName = 'handles';
const notificationStorageKeyPrefix = 'remotee-notifications';
const preferenceMaxAgeSeconds = 365 * 24 * 60 * 60;
const transferStateMaxAgeMs = 30 * 60 * 1000;
const notificationPreviewSize = 4;
const notificationMaxItems = 50;
const friendAcceptanceLifetimeMs = 2 * 60 * 60 * 1000;
const systemMetricHistoryWindowMs = 3 * 60 * 60 * 1000;
const systemMetricChartMinWindowMs = 60 * 1000;
const systemMetricSampleBucketMs = 5 * 1000;
const metricChartPlot = Object.freeze({ left: 45, top: 14, width: 660, height: 184 });
const uiSettingsStorageKey = 'remotee-ui-settings';
const uiSettingsOwnerStorageKey = 'remotee-ui-settings-owner';
const accentPalettes = {
  blue: { primary: '#3d6df2', dark: '#2f59cf', soft: '#eaf0ff', softDark: '#1b315b' },
  indigo: { primary: '#5965d8', dark: '#4651bd', soft: '#eef0ff', softDark: '#292e58' },
  violet: { primary: '#8155d9', dark: '#6941bd', soft: '#f2ebff', softDark: '#342650' },
  emerald: { primary: '#0c9b78', dark: '#087b60', soft: '#e5f8f2', softDark: '#153d36' },
  amber: { primary: '#c77b16', dark: '#a5610d', soft: '#fff3df', softDark: '#44351d' },
  rose: { primary: '#cf526c', dark: '#b33e57', soft: '#ffedf1', softDark: '#482631' }
};
const defaultUiSettings = Object.freeze({
  language: window.RemoteeI18n?.getLanguage?.() || 'vi',
  themeMode: 'system', accent: 'blue', density: 'comfortable', fontSize: 'standard', reduceMotion: false,
  showContacts: true, dashboardRefreshSeconds: 5,
  healthRefreshSeconds: 10, warningThreshold: 75, criticalThreshold: 90
});

function normalizeUiSettings(value = {}) {
  const defaults = { ...defaultUiSettings, language: window.RemoteeI18n?.getLanguage?.() || defaultUiSettings.language };
  const normalized = { ...defaults, ...(value && typeof value === 'object' ? value : {}) };
  if (!['vi', 'en'].includes(normalized.language)) normalized.language = window.RemoteeI18n?.getLanguage?.() || 'vi';
  if (!['light', 'dark', 'system'].includes(normalized.themeMode)) normalized.themeMode = 'system';
  if (!accentPalettes[normalized.accent]) normalized.accent = 'blue';
  if (!['comfortable', 'compact'].includes(normalized.density)) normalized.density = 'comfortable';
  if (!['standard', 'large', 'extra-large'].includes(normalized.fontSize)) normalized.fontSize = 'standard';
  normalized.reduceMotion = Boolean(normalized.reduceMotion);
  normalized.showContacts = normalized.showContacts !== false;
  normalized.dashboardRefreshSeconds = [3, 5, 10, 30].includes(Number(normalized.dashboardRefreshSeconds)) ? Number(normalized.dashboardRefreshSeconds) : 5;
  normalized.healthRefreshSeconds = [5, 10, 30, 60].includes(Number(normalized.healthRefreshSeconds)) ? Number(normalized.healthRefreshSeconds) : 10;
  normalized.warningThreshold = Math.max(50, Math.min(89, Number(normalized.warningThreshold) || 75));
  normalized.criticalThreshold = Math.max(normalized.warningThreshold + 1, Math.min(99, Number(normalized.criticalThreshold) || 90));
  return normalized;
}

function loadUiSettings() {
  try {
    const saved = window.localStorage.getItem(uiSettingsStorageKey);
    if (saved) return normalizeUiSettings(JSON.parse(saved));
    const legacyTheme = window.localStorage.getItem(themeStorageKey) || readCookie(themeStorageKey);
    return normalizeUiSettings({ themeMode: ['light', 'dark'].includes(legacyTheme) ? legacyTheme : 'system' });
  } catch (_) { return normalizeUiSettings(); }
}

function persistUiSettings() {
  // localStorage is only a startup cache. PostgreSQL is the source of truth
  // after the user has authenticated.
  try {
    const serialized = JSON.stringify(uiSettings);
    window.localStorage.setItem(uiSettingsStorageKey, serialized);
    if (state.user?.username) {
      window.localStorage.setItem(`${uiSettingsStorageKey}:${state.user.username}`, serialized);
      window.localStorage.setItem(uiSettingsOwnerStorageKey, state.user.username);
    }
  } catch (_) { /* Optional cache. */ }
}

function cachedUiSettingsForUser(username) {
  try {
    const accountValue = window.localStorage.getItem(`${uiSettingsStorageKey}:${username}`);
    if (accountValue) return normalizeUiSettings(JSON.parse(accountValue));
    const legacyOwner = window.localStorage.getItem(uiSettingsOwnerStorageKey);
    if (!legacyOwner) {
      window.localStorage.setItem(uiSettingsOwnerStorageKey, username);
      return normalizeUiSettings(uiSettings);
    }
  } catch (_) { /* Use defaults when the cache is unavailable or invalid. */ }
  return normalizeUiSettings();
}

function userPreferencesPayload(value = uiSettings) {
  const normalized = normalizeUiSettings(value);
  return { version: 1, ...normalized };
}

async function persistUserPreferencesNow(message = 'Đã lưu cài đặt cá nhân vào database', value = uiSettings) {
  if (!state.user) return null;
  const generation = ++userSettingsSaveGeneration;
  if (userSettingsSaveTimer) window.clearTimeout(userSettingsSaveTimer);
  userSettingsSaveTimer = null;
  settingsSaveState('Đang lưu cài đặt vào database…');
  try {
    const data = await api('/api/settings/preferences', {
      method: 'PUT',
      body: JSON.stringify(userPreferencesPayload(value))
    });
    if (generation !== userSettingsSaveGeneration) return data;
    uiSettings = normalizeUiSettings(data.preferences || value);
    persistUiSettings();
    applyUiSettings();
    syncSettingsControls();
    settingsSaveState(message);
    return data;
  } catch (error) {
    if (generation === userSettingsSaveGeneration) {
      settingsSaveState('Không thể lưu cài đặt vào database');
      toast(error.message);
    }
    throw error;
  }
}

function scheduleUserPreferencesSave(message = 'Đã lưu cài đặt cá nhân vào database') {
  if (!state.user) return;
  const generation = ++userSettingsSaveGeneration;
  if (userSettingsSaveTimer) window.clearTimeout(userSettingsSaveTimer);
  settingsSaveState('Đang lưu cài đặt vào database…');
  userSettingsSaveTimer = window.setTimeout(async () => {
    userSettingsSaveTimer = null;
    try {
      const data = await api('/api/settings/preferences', {
        method: 'PUT',
        body: JSON.stringify(userPreferencesPayload())
      });
      if (generation !== userSettingsSaveGeneration) return;
      uiSettings = normalizeUiSettings(data.preferences || uiSettings);
      persistUiSettings();
      applyUiSettings();
      syncSettingsControls();
      settingsSaveState(message);
    } catch (error) {
      if (generation !== userSettingsSaveGeneration) return;
      settingsSaveState('Không thể lưu cài đặt vào database');
      toast(error.message);
    }
  }, 350);
}

let uiSettings = loadUiSettings();

function readCookie(name) {
  const prefix = `${encodeURIComponent(name)}=`;
  const item = document.cookie.split('; ').find((cookie) => cookie.startsWith(prefix));
  return item ? decodeURIComponent(item.slice(prefix.length)) : '';
}

function writeCookie(name, value) {
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Path=/; Max-Age=${preferenceMaxAgeSeconds}; SameSite=Lax`;
}

function deleteCookie(name) {
  document.cookie = `${encodeURIComponent(name)}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function preferredTheme() {
  if (uiSettings.themeMode === 'light' || uiSettings.themeMode === 'dark') return uiSettings.themeMode;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyAccentPalette(theme = preferredTheme()) {
  const palette = accentPalettes[uiSettings.accent] || accentPalettes.blue;
  document.documentElement.style.setProperty('--primary', palette.primary);
  document.documentElement.style.setProperty('--primary-dark', palette.dark);
  document.documentElement.style.setProperty('--primary-soft', theme === 'dark' ? palette.softDark : palette.soft);
  document.documentElement.dataset.accent = uiSettings.accent;
}

function applyTheme(theme, persist = true) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  applyAccentPalette(isDark ? 'dark' : 'light');
  $('#theme-color').content = isDark ? '#101827' : '#f4f7fb';
  $('#theme-toggle').setAttribute('aria-pressed', String(isDark));
  $('#theme-toggle').setAttribute('aria-label', isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối');
  $('#theme-toggle-icon').textContent = isDark ? '☀' : '◐';
  $('#theme-toggle-label').textContent = isDark ? 'Giao diện sáng' : 'Giao diện tối';
  if (!persist) return;
  uiSettings.themeMode = isDark ? 'dark' : 'light';
  persistUiSettings();
  try { window.localStorage.setItem(themeStorageKey, isDark ? 'dark' : 'light'); } catch (_) { /* Theme cache is optional. */ }
  writeCookie(themeStorageKey, isDark ? 'dark' : 'light');
  scheduleUserPreferencesSave('Đã lưu chế độ hiển thị vào database');
}

function applyUiSettings(restartPolling = false) {
  uiSettings = normalizeUiSettings(uiSettings);
  document.documentElement.dataset.density = uiSettings.density;
  document.documentElement.dataset.fontSize = uiSettings.fontSize;
  document.documentElement.dataset.reduceMotion = String(uiSettings.reduceMotion);
  document.documentElement.dataset.contacts = uiSettings.showContacts ? 'shown' : 'hidden';
  applyTheme(preferredTheme(), false);
  window.RemoteeI18n?.setLanguage(uiSettings.language, { dispatch: false });
  if (!uiSettings.showContacts) closeFriendsSidebar();
  if (restartPolling && state.user) {
    startHealthNotificationPolling();
    if (isMounted('dashboard')) startDashboardMetricsPolling();
  }
}

function updateUiSetting(name, value, restartPolling = false, savedMessage = 'Đã lưu cài đặt cá nhân vào database') {
  uiSettings = normalizeUiSettings({ ...uiSettings, [name]: value });
  persistUiSettings();
  applyUiSettings(restartPolling);
  if (isMounted('settings')) syncSettingsControls();
  scheduleUserPreferencesSave(savedMessage);
}

function restoreLoginPreference() {
  try {
    const rememberUsername = (window.localStorage.getItem(rememberLoginStorageKey) || readCookie(rememberLoginStorageKey)) === 'true';
    $('#login-remember').checked = rememberUsername;
    if (rememberUsername) $('#login-username').value = window.localStorage.getItem(rememberedUsernameStorageKey) || readCookie(rememberedUsernameStorageKey);
  } catch (_) {
    const rememberUsername = readCookie(rememberLoginStorageKey) === 'true';
    $('#login-remember').checked = rememberUsername;
    if (rememberUsername) $('#login-username').value = readCookie(rememberedUsernameStorageKey);
  }
}

function saveLoginPreference() {
  const username = $('#login-username').value.trim();
  try {
    if ($('#login-remember').checked) {
      window.localStorage.setItem(rememberLoginStorageKey, 'true');
      window.localStorage.setItem(rememberedUsernameStorageKey, username);
    } else {
      window.localStorage.removeItem(rememberLoginStorageKey);
      window.localStorage.removeItem(rememberedUsernameStorageKey);
    }
  } catch (_) { /* Login preference persistence is optional. */ }
  if ($('#login-remember').checked) {
    writeCookie(rememberLoginStorageKey, 'true');
    writeCookie(rememberedUsernameStorageKey, username);
  } else {
    deleteCookie(rememberLoginStorageKey);
    deleteCookie(rememberedUsernameStorageKey);
  }
}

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

function promptAction(options = {}) {
  if (typeof window.systemPrompt === 'function') return window.systemPrompt(options);
  return Promise.resolve(window.prompt(options.message || options.title || '', options.value == null ? '' : String(options.value)));
}

async function api(path, options = {}) {
  const { _reauthRetried = false, ...fetchOptions } = options;
  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const request = { credentials: 'same-origin', ...fetchOptions, headers: { ...(fetchOptions.body && !isFormData ? { 'Content-Type': 'application/json' } : {}), ...(fetchOptions.headers || {}) } };
  let response;
  try {
    response = await fetch(path, request);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('Không thể kết nối tới Remotee.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 428 && payload.reauthRequired && !_reauthRetried) {
      await requestSecurityReauthentication();
      return api(path, { ...fetchOptions, _reauthRetried: true });
    }
    if (response.status === 401 && path !== '/api/auth/login') showLogin();
    const error = new Error(payload.error || 'Yêu cầu không thành công.');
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

function dateTime(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '–' : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
function dateOnly(value) { const date = new Date(`${value || ''}T00:00:00`); return !value || Number.isNaN(date.getTime()) ? 'Chưa cập nhật' : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long' }).format(date); }
function friendPresenceLabel(friend) {
  if (friend.online) return 'Đang hoạt động';
  const lastSeenAt = new Date(friend.lastSeenAt || '').getTime();
  if (!Number.isFinite(lastSeenAt)) return 'Chưa có hoạt động gần đây';
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 1000));
  if (elapsedSeconds < 60) return 'Hoạt động vừa xong';
  if (elapsedSeconds < 3600) return `Hoạt động ${Math.floor(elapsedSeconds / 60)} phút trước`;
  if (elapsedSeconds < 86400) return `Hoạt động ${Math.floor(elapsedSeconds / 3600)} giờ trước`;
  if (elapsedSeconds < 604800) return `Hoạt động ${Math.floor(elapsedSeconds / 86400)} ngày trước`;
  const date = new Date(lastSeenAt);
  return `Hoạt động ${new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(date)}`;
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
function bytes(value) { if (!value) return 'Không có dữ liệu RAM'; const units = ['B', 'KB', 'MB', 'GB', 'TB']; let amount = Number(value); let unit = 0; while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; } return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]} RAM`; }
function formatBytes(value) { const units = ['B', 'KB', 'MB', 'GB', 'TB']; let amount = Number(value) || 0; let unit = 0; while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; } return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`; }
function formatRate(value) { return `${formatBytes(value)}/s`; }
function percent(value) { return Math.max(0, Math.min(100, Number(value) || 0)); }
function formatUptime(value) { const totalMinutes = Math.max(0, Math.floor((Number(value) || 0) / 60)); const days = Math.floor(totalMinutes / 1440); const hours = Math.floor((totalMinutes % 1440) / 60); const minutes = totalMinutes % 60; return [days ? `${days} ngày` : '', hours ? `${hours} giờ` : '', `${minutes} phút`].filter(Boolean).join(' '); }

function notificationStorageKey() {
  return `${notificationStorageKeyPrefix}:${state.user?.username || 'guest'}`;
}

function persistNotifications() {
  if (!state.user) return;
  try {
    window.localStorage.setItem(notificationStorageKey(), JSON.stringify({ items: state.notifications, conditions: state.notificationConditions }));
  } catch (_) { /* Notification persistence is optional. */ }
}

function restoreNotifications() {
  state.notifications = [];
  state.notificationConditions = {};
  state.notificationOpen = false;
  state.notificationShowAll = false;
  try {
    const saved = JSON.parse(window.localStorage.getItem(notificationStorageKey()) || '{}');
    if (Array.isArray(saved.items)) {
      state.notifications = saved.items.filter((item) => item && item.id && item.title && Number.isFinite(Number(item.createdAt)) && !Number.isNaN(new Date(Number(item.createdAt)).getTime())).slice(0, notificationMaxItems).map((item) => ({
        id: String(item.id),
        condition: String(item.condition || ''),
        type: item.type === 'chat' ? 'chat' : 'system',
        conversationId: Number(item.conversationId) || 0,
        title: String(item.title).slice(0, 160),
        message: String(item.message || '').slice(0, 500),
        severity: ['critical', 'warning', 'resolved', 'message'].includes(item.severity) ? item.severity : 'warning',
        createdAt: Number(item.createdAt),
        read: Boolean(item.read),
        pinned: Boolean(item.pinned)
      }));
    }
    if (saved.conditions && typeof saved.conditions === 'object' && !Array.isArray(saved.conditions)) {
      state.notificationConditions = Object.fromEntries(Object.entries(saved.conditions).filter(([, level]) => ['normal', 'warning', 'critical'].includes(level)));
    }
  } catch (_) { /* Invalid saved notifications are ignored. */ }
  renderNotifications();
}

function notificationTime(value) {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Number(value)) / 1000));
  if (elapsedSeconds < 60) return 'Vừa xong';
  if (elapsedSeconds < 3600) return `${Math.floor(elapsedSeconds / 60)} phút trước`;
  if (elapsedSeconds < 86400) return `${Math.floor(elapsedSeconds / 3600)} giờ trước`;
  return dateTime(value);
}

function updateNotificationBell() {
  const button = $('#notification-button');
  const dot = $('#notification-dot');
  const unreadLabel = $('#notification-unread-label');
  if (!button || !dot || !unreadLabel) return;
  const unreadCount = state.notifications.filter((item) => !item.read).length;
  dot.classList.toggle('hidden', unreadCount === 0);
  button.classList.toggle('has-unread', unreadCount > 0);
  button.setAttribute('aria-label', unreadCount ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo, không có tin mới');
  unreadLabel.textContent = `${unreadCount} mới`;
}

function renderNotifications() {
  const list = $('#notification-list');
  const showAllButton = $('#notification-show-all');
  if (!list || !showAllButton) return;
  const visibleItems = state.notificationShowAll ? state.notifications : state.notifications.slice(0, notificationPreviewSize);
  list.innerHTML = visibleItems.length ? visibleItems.map((item) => {
    if (item.type === 'chat' && item.conversationId) {
      return `<button class="notification-item notification-chat ${item.read ? '' : 'is-unread'}" type="button" data-chat-notification="${item.conversationId}">
        <span class="notification-severity" aria-hidden="true">✉</span>
        <span class="notification-content"><span class="notification-item-heading"><strong>${escapeHtml(item.title)}</strong></span><p>${escapeHtml(item.message)}</p><time datetime="${new Date(item.createdAt).toISOString()}">${escapeHtml(notificationTime(item.createdAt))} · Mở trò chuyện</time></span>
      </button>`;
    }
    const severityLabel = item.severity === 'critical' ? 'Nguy cấp' : item.severity === 'warning' ? 'Cảnh báo' : 'Đã phục hồi';
    const severityIcon = item.severity === 'resolved' ? '✓' : '!';
    return `<article class="notification-item severity-${item.severity} ${item.read ? '' : 'is-unread'} ${item.pinned ? 'is-pinned' : ''}" role="listitem">
      <span class="notification-severity" aria-label="${severityLabel}">${severityIcon}</span>
      <div class="notification-content"><div class="notification-item-heading"><strong>${escapeHtml(item.title)}</strong><button class="notification-pin" type="button" data-notification-pin="${escapeHtml(item.id)}" aria-label="${item.pinned ? 'Bỏ đánh dấu' : 'Đánh dấu'} ${escapeHtml(item.title)}" aria-pressed="${item.pinned}"><span aria-hidden="true">${item.pinned ? '★' : '☆'}</span></button></div><p>${escapeHtml(item.message)}</p><time datetime="${new Date(item.createdAt).toISOString()}">${escapeHtml(notificationTime(item.createdAt))}</time></div>
    </article>`;
  }).join('') : '<div class="notification-empty"><span aria-hidden="true">✓</span><strong>Server đang ổn định</strong><p>Chưa ghi nhận trạng thái bất thường.</p></div>';
  const hasMore = state.notifications.length > notificationPreviewSize;
  showAllButton.classList.toggle('hidden', !hasMore);
  showAllButton.closest('.notification-footer')?.classList.toggle('hidden', !hasMore);
  showAllButton.textContent = state.notificationShowAll ? 'Thu gọn' : `Xem toàn bộ (${state.notifications.length})`;
  updateNotificationBell();
}

function closeNotificationPanel() {
  state.notificationOpen = false;
  state.notificationShowAll = false;
  $('#notification-panel')?.classList.add('hidden');
  $('#notification-button')?.setAttribute('aria-expanded', 'false');
}

function markNotificationsRead() {
  let changed = false;
  state.notifications.forEach((item) => {
    if (!item.read) { item.read = true; changed = true; }
  });
  if (changed) persistNotifications();
  updateNotificationBell();
}

function toggleNotificationPanel() {
  if (state.notificationOpen) {
    closeNotificationPanel();
    return;
  }
  state.notificationOpen = true;
  $('#notification-panel')?.classList.remove('hidden');
  $('#notification-button')?.setAttribute('aria-expanded', 'true');
  renderNotifications();
  markNotificationsRead();
}

function togglePinnedNotification(id) {
  const item = state.notifications.find((notification) => notification.id === id);
  if (!item) return;
  item.pinned = !item.pinned;
  persistNotifications();
  renderNotifications();
}

function addNotification({ condition, title, message, severity, createdAt = Date.now(), type = 'system', conversationId = 0, id = '' }) {
  const notification = {
    id: id || `${condition}-${createdAt}-${Math.random().toString(36).slice(2, 7)}`,
    condition,
    type,
    conversationId,
    title,
    message,
    severity,
    createdAt,
    read: state.notificationOpen,
    pinned: false
  };
  state.notifications.unshift(notification);
  const pinned = state.notifications.filter((item) => item.pinned);
  const recent = state.notifications.filter((item) => !item.pinned).slice(0, Math.max(0, notificationMaxItems - pinned.length));
  state.notifications = [...pinned, ...recent].sort((left, right) => right.createdAt - left.createdAt).slice(0, notificationMaxItems);
  persistNotifications();
  renderNotifications();
}

function notificationSeverityRank(level) {
  return level === 'critical' ? 2 : level === 'warning' ? 1 : 0;
}

function updateNotificationCondition(condition, nextLevel, createNotification) {
  const previousLevel = state.notificationConditions[condition];
  if (previousLevel === nextLevel) return;
  state.notificationConditions[condition] = nextLevel;
  if (nextLevel === 'normal' && previousLevel === undefined) {
    persistNotifications();
    return;
  }
  const isEscalation = notificationSeverityRank(nextLevel) > notificationSeverityRank(previousLevel);
  const isRecovery = nextLevel === 'normal' && previousLevel && previousLevel !== 'normal';
  if (isEscalation || isRecovery) addNotification({ condition, ...createNotification(nextLevel, previousLevel) });
  else persistNotifications();
}

function metricConditionLevel(value, previousLevel) {
  const warning = uiSettings.warningThreshold;
  const critical = uiSettings.criticalThreshold;
  if (value >= critical) return 'critical';
  if (value >= warning) return 'warning';
  if (previousLevel === 'critical' && value >= critical - 5) return 'critical';
  if (previousLevel === 'warning' && value >= warning - 5) return 'warning';
  return 'normal';
}

function monitorDockerNotifications(docker) {
  const isAvailable = Boolean(docker?.available);
  updateNotificationCondition('docker-engine', isAvailable ? 'normal' : 'critical', (level) => level === 'normal' ? {
    title: 'Docker Engine đã kết nối lại',
    message: 'Kết nối tới Docker daemon đã hoạt động bình thường.',
    severity: 'resolved'
  } : {
    title: 'Không thể kết nối Docker Engine',
    message: docker?.message || 'Docker daemon không phản hồi.',
    severity: 'critical'
  });
}

function monitorSystemNotifications(data) {
  const observedAt = Number(data.sampledAt) || Date.now();
  const definitions = [
    { key: 'cpu', label: 'CPU', value: percent(data.cpu?.usagePercent) },
    { key: 'memory', label: 'RAM', value: percent(data.memory?.usagePercent) },
    { key: 'disk-load', label: 'I/O đĩa', value: percent(data.disk?.loadPercent) },
    { key: 'disk-usage', label: 'Dung lượng đĩa', value: percent(data.disk?.usagePercent) }
  ];
  definitions.forEach(({ key, label, value }) => {
    const nextLevel = metricConditionLevel(value, state.notificationConditions[key]);
    updateNotificationCondition(key, nextLevel, (level) => {
      if (level === 'normal') return { title: `${label} đã trở lại bình thường`, message: `${label} hiện ở mức ${value.toFixed(1)}%.`, severity: 'resolved', createdAt: observedAt };
      const threshold = level === 'critical' ? 90 : 75;
      return { title: `${label} ${level === 'critical' ? 'ở mức nguy cấp' : 'đang tải cao'}`, message: `${label} đang ở mức ${value.toFixed(1)}%, vượt ngưỡng ${threshold}%.`, severity: level, createdAt: observedAt };
    });
  });

  const interfaces = Array.isArray(data.network?.interfaces) ? data.network.interfaces : [];
  const primaryInterfaces = interfaces.filter((item) => item.primary);
  const failedNetworkStates = new Set(['down', 'lowerlayerdown', 'notpresent']);
  const primaryNetworkDown = primaryInterfaces.length > 0 && primaryInterfaces.every((item) => failedNetworkStates.has(String(item.state).toLowerCase()));
  updateNotificationCondition('primary-network', primaryNetworkDown ? 'critical' : 'normal', (level) => level === 'normal' ? {
    title: 'Kết nối mạng chính đã phục hồi',
    message: 'Ít nhất một interface mạng chính đã hoạt động trở lại.',
    severity: 'resolved',
    createdAt: observedAt
  } : {
    title: 'Kết nối mạng chính bị gián đoạn',
    message: `Interface ${primaryInterfaces.map((item) => item.name).join(', ')} không ở trạng thái hoạt động.`,
    severity: 'critical',
    createdAt: observedAt
  });

  updateNotificationCondition('metrics-connection', 'normal', () => ({
    title: 'Dữ liệu giám sát đã phục hồi',
    message: 'Remotee đã nhận lại dữ liệu tài nguyên hệ thống.',
    severity: 'resolved',
    createdAt: observedAt
  }));
}

function monitorMetricsConnectionFailure(message) {
  updateNotificationCondition('metrics-connection', 'critical', () => ({
    title: 'Mất kết nối dữ liệu giám sát',
    message: message || 'Không thể nhận dữ liệu tài nguyên hệ thống.',
    severity: 'critical'
  }));
}

function setFriendsSidebarOpen(open) {
  state.friendsSidebarOpen = Boolean(open);
  $('#friends-sidebar')?.classList.toggle('is-open', state.friendsSidebarOpen);
  $('#friends-sidebar-backdrop')?.classList.toggle('is-open', state.friendsSidebarOpen);
  document.body.classList.toggle('friends-sidebar-open', state.friendsSidebarOpen);
}

function closeFriendsSidebar() {
  setFriendsSidebarOpen(false);
}

function closeFriendsQuickPanel() {
  friendsQuickOpen = false;
  $('#friends-quick-panel')?.classList.add('hidden');
  $('#friends-sidebar-button')?.setAttribute('aria-expanded', 'false');
}

function visibleFriendAcceptances() {
  const cutoff = Date.now() - friendAcceptanceLifetimeMs;
  return state.friendAcceptances.filter((notification) => {
    const acceptedAt = new Date(notification.acceptedAt || '').getTime();
    return Number.isFinite(acceptedAt) && acceptedAt >= cutoff;
  });
}

function friendAcceptanceMarkup(notification, detail = '') {
  const notificationId = Number(notification.id);
  const actionKey = `acceptance:${notificationId}`;
  return `<article class="friend-acceptance-item ${notification.read ? '' : 'is-unread'}">
    <button class="friend-acceptance-main" type="button" data-view-profile="${notification.userId}" aria-label="Xem hồ sơ ${escapeHtml(notification.displayName)}">
      <span class="friend-update-icon" aria-hidden="true">✓</span><span><strong>${escapeHtml(notification.displayName)} đã chấp nhận lời mời</strong><small>${escapeHtml(detail || dateTime(notification.acceptedAt))}</small></span>
    </button>
    <button class="friend-acceptance-dismiss" type="button" data-dismiss-friend-acceptance="${notificationId}" aria-label="Xoá thông báo của ${escapeHtml(notification.displayName)}" title="Xoá thông báo" ${friendActionsInFlight.has(actionKey) ? 'disabled' : ''}>×</button>
  </article>`;
}

function renderFriendsQuickPanel() {
  const list = $('#friends-quick-list');
  if (!list) return;
  const onlineFriends = [...state.friends]
    .filter((friend) => friend.online)
    .sort((left, right) => left.displayName.localeCompare(right.displayName, 'vi'));
  const recentFriends = [...state.friends]
    .sort((left, right) => Number(right.online) - Number(left.online) ||
      (new Date(right.lastSeenAt || 0).getTime() || 0) - (new Date(left.lastSeenAt || 0).getTime() || 0))
    .slice(0, 6);
  const acceptancesVisible = visibleFriendAcceptances();
  const unreadAcceptances = acceptancesVisible.filter((notification) => !notification.read).length;
  const unreadCount = state.incomingFriendRequests.length + unreadAcceptances;
  $('#friends-quick-unread').textContent = `${unreadCount} mới`;

  const requests = state.incomingFriendRequests.slice(0, 4).map((request) => `<article class="friends-quick-request">
    <button class="friend-update-profile" type="button" data-view-profile="${request.userId}" aria-label="Xem hồ sơ ${escapeHtml(request.displayName)}">
      <span class="friend-avatar">${escapeHtml(initials(request.displayName))}</span><span><strong>${escapeHtml(request.displayName)}</strong><small>@${escapeHtml(request.username)}</small></span>
    </button>
    <span class="friend-request-actions"><button type="button" class="friend-accept-button" data-accept-friend-request="${request.id}" ${friendActionsInFlight.has(Number(request.id)) ? 'disabled' : ''}>Chấp nhận</button><button type="button" class="friend-delete-button" data-delete-friend-request="${request.id}" ${friendActionsInFlight.has(Number(request.id)) ? 'disabled' : ''}>Xoá</button></span>
  </article>`).join('');
  const acceptances = acceptancesVisible.slice(0, 3).map((notification) => friendAcceptanceMarkup(notification)).join('');
  const friends = recentFriends.map((friend) => `<article class="friend-item friends-quick-person ${friend.online ? 'is-online' : ''}">
    <button class="friend-profile-button" type="button" data-view-profile="${friend.id}" aria-label="Xem hồ sơ ${escapeHtml(friend.displayName)}">
      <span class="friend-avatar-wrap"><span class="friend-avatar">${escapeHtml(initials(friend.displayName))}</span>${friend.online ? '<i class="presence-dot is-online" aria-hidden="true"></i>' : ''}</span>
      <span class="friend-copy"><strong>${escapeHtml(friend.displayName)}</strong><small>${escapeHtml(friendPresenceLabel(friend))}</small></span>
    </button>
    <button class="friend-message-icon" type="button" data-message-user="${friend.id}" aria-label="Nhắn tin với ${escapeHtml(friend.displayName)}">✉</button>
  </article>`).join('');

  list.innerHTML = `<div class="friends-quick-summary"><span><strong>${state.friends.length} bạn bè</strong><small>${onlineFriends.length} đang hoạt động</small></span><i class="presence-dot ${state.activityVisible ? 'is-online' : 'is-hidden'}" aria-hidden="true"></i></div>
    ${requests ? `<div class="friends-quick-section"><div class="friends-list-heading"><strong>Lời mời kết bạn</strong><span>${state.incomingFriendRequests.length} lời mời</span></div>${requests}</div>` : ''}
    ${acceptances ? `<div class="friends-quick-section"><div class="friends-list-heading"><strong>Hoạt động mới</strong><span>2 giờ</span></div>${acceptances}</div>` : ''}
    <div class="friends-quick-section"><div class="friends-list-heading"><strong>Bạn bè</strong><span>${onlineFriends.length} online</span></div>${friends || '<div class="notification-empty"><span aria-hidden="true">♙</span><strong>Chưa có bạn bè</strong><p>Bảng này vẫn luôn hiển thị để bạn có thể kiểm tra nhanh.</p></div>'}</div>`;
}

function toggleFriendsQuickPanel() {
  friendsQuickOpen = !friendsQuickOpen;
  $('#friends-quick-panel')?.classList.toggle('hidden', !friendsQuickOpen);
  $('#friends-sidebar-button')?.setAttribute('aria-expanded', String(friendsQuickOpen));
  if (friendsQuickOpen) {
    closeFriendsSidebar();
    closeNotificationPanel();
    if (typeof closeChatQuickPanel === 'function') closeChatQuickPanel();
    renderFriendsQuickPanel();
    markFriendAcceptancesRead();
  }
}

function toggleFriendsSidebar() {
  setFriendsSidebarOpen(!state.friendsSidebarOpen);
  if (state.friendsSidebarOpen) {
    closeFriendsQuickPanel();
    closeNotificationPanel();
    if (typeof closeChatQuickPanel === 'function') closeChatQuickPanel();
    markFriendAcceptancesRead();
  }
}

function renderFriends() {
  const list = $('#friends-list');
  const toggle = $('#activity-visibility-toggle');
  if (!list || !toggle) return;
  const query = ($('#friends-search')?.value || '').trim().toLocaleLowerCase('vi');
  const visibleFriends = [...state.friends]
    .sort((left, right) => Number(right.online) - Number(left.online) ||
      (new Date(right.lastSeenAt || 0).getTime() || 0) - (new Date(left.lastSeenAt || 0).getTime() || 0) ||
      left.displayName.localeCompare(right.displayName, 'vi'))
    .filter((friend) => `${friend.displayName} ${friend.username}`.toLocaleLowerCase('vi').includes(query));
  const onlineCount = state.friends.filter((friend) => friend.online).length;
  const acceptancesVisible = visibleFriendAcceptances();
  const unreadAcceptances = acceptancesVisible.filter((notification) => !notification.read).length;
  const unreadCount = state.incomingFriendRequests.length + unreadAcceptances;
  $('#friends-count').textContent = String(state.friends.length);
  $('#friends-online-count').textContent = `${onlineCount} đang hoạt động`;
  $('#friends-button-badge').textContent = unreadCount > 99 ? '99+' : String(unreadCount);
  $('#friends-button-badge').classList.toggle('hidden', unreadCount === 0);
  $('#friends-sidebar-button').classList.toggle('has-unread', unreadCount > 0);
  $('#friends-sidebar-button').setAttribute('aria-label', unreadCount ? `Bạn bè, ${unreadCount} cập nhật mới` : 'Mở bảng bạn bè');
  toggle.checked = state.activityVisible;
  toggle.disabled = presenceUpdateInFlight;
  $('#self-presence-dot').classList.toggle('is-online', state.activityVisible);
  $('#self-presence-dot').classList.toggle('is-hidden', !state.activityVisible);
  $('#self-presence-label').textContent = state.activityVisible ? 'Bạn bè có thể thấy bạn online' : 'Đã ẩn trạng thái với bạn bè';
  const requestsSection = $('#friend-requests-section');
  requestsSection.classList.remove('hidden');
  $('#friend-requests-count').textContent = `${state.incomingFriendRequests.length} lời mời`;
  $('#friend-requests-list').innerHTML = state.incomingFriendRequests.length
    ? state.incomingFriendRequests.map((request) => `<article class="friend-request-item">
      <button class="friend-update-profile" type="button" data-view-profile="${request.userId}" aria-label="Xem hồ sơ ${escapeHtml(request.displayName)}">
        <span class="friend-avatar">${escapeHtml(initials(request.displayName))}</span><span><strong>${escapeHtml(request.displayName)}</strong><small>@${escapeHtml(request.username)} · ${escapeHtml(dateTime(request.createdAt))}</small></span>
      </button>
      <span class="friend-request-actions"><button type="button" class="friend-accept-button" data-accept-friend-request="${request.id}" ${friendActionsInFlight.has(Number(request.id)) ? 'disabled' : ''}>Chấp nhận</button><button type="button" class="friend-delete-button" data-delete-friend-request="${request.id}" ${friendActionsInFlight.has(Number(request.id)) ? 'disabled' : ''}>Xoá</button></span>
    </article>`).join('')
    : '<div class="friend-requests-empty" role="status">Không có lời mời kết bạn nào.</div>';
  const acceptancesSection = $('#friend-acceptances-section');
  acceptancesSection.classList.toggle('hidden', acceptancesVisible.length === 0);
  $('#friend-acceptances-list').innerHTML = acceptancesVisible.slice(0, 6).map((notification) => friendAcceptanceMarkup(notification, `${dateTime(notification.acceptedAt)} · Xem trang cá nhân`)).join('');
  list.innerHTML = visibleFriends.length ? visibleFriends.map((friend) => `<article class="friend-item ${friend.online ? 'is-online' : ''}">
    <button class="friend-profile-button" type="button" data-view-profile="${friend.id}" aria-label="Xem hồ sơ ${escapeHtml(friend.displayName)}">
      <span class="friend-avatar-wrap"><span class="friend-avatar">${escapeHtml(initials(friend.displayName))}</span>${friend.online ? '<i class="presence-dot is-online" aria-hidden="true"></i>' : ''}</span>
      <span class="friend-copy"><strong>${escapeHtml(friend.displayName)}</strong><small>${escapeHtml(friendPresenceLabel(friend))}</small></span>
    </button>
    <button class="friend-message-icon" type="button" data-message-user="${friend.id}" aria-label="Nhắn tin với ${escapeHtml(friend.displayName)}">✉</button>
  </article>`).join('') : query
    ? '<div class="friends-empty"><span>⌕</span><strong>Không tìm thấy người liên hệ</strong><p>Thử tìm bằng tên hiển thị hoặc tài khoản.</p></div>'
    : '<div class="friends-empty"><span>♙</span><strong>Chưa có bạn bè</strong><p>Gửi lời mời từ trang cá nhân của một thành viên.</p></div>';
  renderFriendsQuickPanel();
}

async function loadFriends(quiet = false, force = false) {
  if (!state.user) return;
  if (friendsLoaded && !force) {
    renderFriends();
    return;
  }
  if (friendsRequest) return friendsRequest;

  const userId = Number(state.user.id);
  const presenceRevisionAtStart = presenceRevision;
  const request = (async () => {
    try {
      const data = await api('/api/chat/friends');
      if (!state.user || Number(state.user.id) !== userId) return;
      state.friends = data.friends || [];
      state.incomingFriendRequests = data.incomingRequests || [];
      state.friendAcceptances = (data.acceptedNotifications || []).filter((notification) => {
        const acceptedAt = new Date(notification.acceptedAt || '').getTime();
        return Number.isFinite(acceptedAt) && acceptedAt >= Date.now() - friendAcceptanceLifetimeMs;
      });
      if (presenceRevision === presenceRevisionAtStart) state.activityVisible = data.activityVisible !== false;
      friendsLoaded = true;
      renderFriends();
      if (window.matchMedia('(min-width: 1181px)').matches && state.friendAcceptances.some((notification) => !notification.read)) {
        markFriendAcceptancesRead();
      }
    } catch (error) {
      if (!quiet && state.user) toast(error.message);
    }
  })();

  friendsRequest = request;
  try {
    return await request;
  } finally {
    if (friendsRequest === request) friendsRequest = null;
  }
}

async function markFriendAcceptancesRead() {
  const unread = visibleFriendAcceptances().filter((notification) => !notification.read);
  if (!state.user || !unread.length) return;
  unread.forEach((notification) => { notification.read = true; });
  renderFriends();
  try {
    await api('/api/friends/notifications/read', { method: 'POST' });
  } catch (_) {
    unread.forEach((notification) => { notification.read = false; });
    renderFriends();
  }
}

async function dismissFriendAcceptance(notificationId, button = null) {
  notificationId = Number(notificationId);
  const actionKey = `acceptance:${notificationId}`;
  if (!notificationId || friendActionsInFlight.has(actionKey)) return;
  const index = state.friendAcceptances.findIndex((notification) => Number(notification.id) === notificationId);
  if (index < 0) return;
  const [removed] = state.friendAcceptances.splice(index, 1);
  friendActionsInFlight.add(actionKey);
  if (button) button.disabled = true;
  renderFriends();
  try {
    await api(`/api/friends/notifications/${notificationId}`, { method: 'DELETE' });
  } catch (error) {
    state.friendAcceptances.splice(Math.min(index, state.friendAcceptances.length), 0, removed);
    toast(error.message);
  } finally {
    friendActionsInFlight.delete(actionKey);
    renderFriends();
  }
}

async function refreshFriendshipViews() {
  await loadFriends(true, true);
  if (isMounted('profile')) await loadProfile();
  if (isMounted('members')) await loadMembers();
}

async function sendFriendRequest(userId, button = null) {
  if (!userId || friendActionsInFlight.has(`user:${userId}`)) return;
  friendActionsInFlight.add(`user:${userId}`);
  if (button) button.disabled = true;
  try {
    await api('/api/friends/requests', { method: 'POST', body: JSON.stringify({ userId: Number(userId) }) });
    toast('Đã gửi lời mời kết bạn.', 'success');
    await refreshFriendshipViews();
  } catch (error) { toast(error.message); }
  finally { friendActionsInFlight.delete(`user:${userId}`); if (button?.isConnected) button.disabled = false; }
}

async function acceptFriendRequest(requestId, button = null) {
  requestId = Number(requestId);
  if (!requestId || friendActionsInFlight.has(requestId)) return;
  friendActionsInFlight.add(requestId);
  renderFriends();
  if (button) button.disabled = true;
  try {
    await api(`/api/friends/requests/${requestId}/accept`, { method: 'POST' });
    toast('Đã chấp nhận lời mời kết bạn.', 'success');
    await refreshFriendshipViews();
  } catch (error) { toast(error.message); }
  finally { friendActionsInFlight.delete(requestId); renderFriends(); }
}

async function deleteFriendRequest(requestId, button = null, confirmDelete = false) {
  requestId = Number(requestId);
  if (!requestId || friendActionsInFlight.has(requestId)) return;
  if (confirmDelete && !await confirmAction({ title: 'Huỷ lời mời kết bạn', message: 'Bạn có chắc muốn huỷ lời mời kết bạn đã gửi?', confirmText: 'Huỷ lời mời', tone: 'warning' })) return;
  friendActionsInFlight.add(requestId);
  renderFriends();
  if (button) button.disabled = true;
  try {
    await api(`/api/friends/requests/${requestId}`, { method: 'DELETE' });
    toast(confirmDelete ? 'Đã huỷ lời mời kết bạn.' : 'Đã xoá lời mời kết bạn.', 'success');
    await refreshFriendshipViews();
  } catch (error) { toast(error.message); }
  finally { friendActionsInFlight.delete(requestId); renderFriends(); }
}

function resetFriendsLoading() {
  friendsRequest = null;
  friendsLoaded = false;
}

function loadInitialFriends() {
  void loadFriends(true);
}

async function updateActivityVisibility(activityVisible) {
  if (!state.user || presenceUpdateInFlight) return;
  presenceRevision += 1;
  const previousValue = state.activityVisible;
  state.activityVisible = activityVisible;
  presenceUpdateInFlight = true;
  renderFriends();
  try {
    const data = await api('/api/chat/presence', { method: 'PUT', body: JSON.stringify({ activityVisible }) });
    state.activityVisible = data.activityVisible !== false;
  } catch (error) {
    state.activityVisible = previousValue;
    toast(error.message);
  } finally {
    presenceUpdateInFlight = false;
    renderFriends();
  }
}

function pageOverscrollContent() {
  return document.querySelector('.main-content');
}

function pageOverscrollReduced() {
  return Boolean(uiSettings?.reduceMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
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
  stopArchiveStatusPolling();
  activeArchiveJob = null;
  clearTransferState();
  if (userSettingsSaveTimer) window.clearTimeout(userSettingsSaveTimer);
  userSettingsSaveTimer = null;
  userSettingsSaveGeneration += 1;
  stopDashboardMetricsPolling();
  stopFileVolumePolling();
  stopChatPolling();
  resetFriendsLoading();
  presenceRevision += 1;
  stopHealthNotificationPolling();
  closeNotificationPanel();
  closeFriendsQuickPanel();
  closeFriendsSidebar();
  state.user = null;
  state.friends = [];
  state.incomingFriendRequests = [];
  state.friendAcceptances = [];
  friendActionsInFlight.clear();
  state.activityVisible = true;
  state.stacks = [];
  state.discoveredStacks = [];
  state.stackPermissions = null;
  state.stackDetail = null;
  state.systemMetrics = null;
  state.systemMetricHistory = [];
  systemMetricHistoryRequestInFlight = false;
  metricChartViewport = { startAt: 0, endAt: 0, followLive: true };
  state.notifications = [];
  state.notificationConditions = {};
  state.mountedScreen = null;
  state.screenVersion += 1;
  $('#boot-screen')?.classList.add('hidden');
  $('#app-shell').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  $('#screen-root').replaceChildren();
  const currentPath = `${window.location.pathname}${window.location.search}`;
  if (window.location.pathname !== '/login') {
    const next = /^\/(?:dashboard|containers|files|chat|members|users|activity|profile|settings|security)(?:\?|$)/.test(currentPath)
      ? `?next=${encodeURIComponent(currentPath)}`
      : '';
    window.history.replaceState({}, '', `/login${next}`);
  }
  renderNotifications();
  renderFriends();
}

async function loadAccountSettingsFromDatabase() {
  const localCache = cachedUiSettingsForUser(state.user.username);
  const data = await api('/api/settings');

  if (data.hasUserPreferences) {
    uiSettings = normalizeUiSettings(data.preferences);
  } else {
    const migrated = await api('/api/settings/preferences', {
      method: 'PUT',
      body: JSON.stringify(userPreferencesPayload(localCache))
    });
    uiSettings = normalizeUiSettings(migrated.preferences || localCache);
  }

  persistUiSettings();
  applyUiSettings();
}

function applyRoleVisibility() {
  const isAdmin = state.user?.role === 'admin';
  $$('.admin-only').forEach((item) => item.classList.toggle('hidden', !isAdmin));
}

async function showApp(user) {
  state.user = user;
  let settingsLoadError = null;
  try {
    await loadAccountSettingsFromDatabase();
  } catch (error) {
    settingsLoadError = error;
    applyUiSettings();
  }

  restoreNotifications();
  $('#boot-screen')?.classList.add('hidden');
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  syncWorkspaceContext();
  closeFriendsSidebar();
  $('#sidebar-name').textContent = user.displayName;
  $('#sidebar-role').textContent = roleLabel(user.role);
  syncCurrentUserAvatar();
  applyRoleVisibility();
  const returnPath = new URLSearchParams(window.location.search).get('next') || '';
  if (/^\/share\/(?:[A-Za-z0-9-]{36}|[A-Fa-f0-9]{64})(?:\/download)?(?:\?path=.*)?$/.test(returnPath)) {
    window.location.replace(returnPath);
    return;
  }
  const requestedScreen = screenFromPath(window.location.pathname);
  const screen = requestedScreen && canOpenScreen(requestedScreen) ? requestedScreen : 'dashboard';
  const isCanonicalPath = window.location.pathname === screenDefinitions[screen].path;
  const navigationOptions = { history: requestedScreen === screen && isCanonicalPath ? 'none' : 'replace' };
  if (screen === 'profile') navigationOptions.profileId = profileIdFromLocation() || user.id;
  if (screen === 'files') {
    navigationOptions.filePath = filePathFromLocation();
    navigationOptions.fileVolumeId = fileVolumeFromLocation();
  }
  await navigate(screen, navigationOptions);
  startHealthNotificationPolling();
  startChatPolling();
  loadInitialFriends();
  if (settingsLoadError) toast(`Không thể đồng bộ cài đặt từ database: ${settingsLoadError.message}`);
}

function screenFromPath(pathname) {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (normalizedPath === '/') return 'dashboard';
  return Object.keys(screenDefinitions).find((screen) => screenDefinitions[screen].path === normalizedPath) || null;
}

function profileIdFromLocation() {
  const value = Number(new URLSearchParams(window.location.search).get('id'));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function normalizeFilePath(path = '') {
  return String(path || '').replace(/^\/+|\/+$/g, '');
}

function filePathFromLocation() {
  const value = new URLSearchParams(window.location.search).get('path');
  return normalizeFilePath(value || '');
}

function fileVolumeFromLocation() {
  const value = new URLSearchParams(window.location.search).get('volume') || 'samba';
  return /^[A-Za-z0-9-]{1,80}$/.test(value) ? value : 'samba';
}

function fileLocation(path = '', volumeId = state.fileVolumeId) {
  const normalized = normalizeFilePath(path);
  const parameters = new URLSearchParams();
  if (volumeId && volumeId !== 'samba') parameters.set('volume', volumeId);
  if (normalized) parameters.set('path', normalized);
  const query = parameters.toString();
  return query ? `/files?${query}` : '/files';
}

function fileHistoryState(path = '', volumeId = state.fileVolumeId) {
  return { screen: 'files', profileId: null, filePath: normalizeFilePath(path), fileVolumeId: volumeId || 'samba' };
}

function updateFileLocation(path, historyMode = 'push') {
  const normalized = normalizeFilePath(path);
  const target = fileLocation(normalized, state.fileVolumeId);
  const current = `${window.location.pathname}${window.location.search}`;
  if (historyMode === 'replace') window.history.replaceState(fileHistoryState(normalized), '', target);
  if (historyMode === 'push' && current !== target) window.history.pushState(fileHistoryState(normalized), '', target);
}

function canOpenScreen(screen) {
  return Boolean(state.user && screenDefinitions[screen] && (!['users', 'activity'].includes(screen) || state.user.role === 'admin'));
}

function isMounted(screen) {
  return state.screen === screen && state.mountedScreen === screen;
}

function hydrateScreen(screen) {
  if (!state.user) return;
  if (screen === 'dashboard') {
    $('#role-summary').innerHTML = `<span>${rolePill(state.user.role)}</span><span>${state.user.role === 'admin' ? 'Quản trị đầy đủ' : state.user.role === 'operator' ? 'Vận hành Docker' : 'Chỉ xem'}</span>`;
    setupMetricChartInteractions();
  }
  if (screen === 'settings') initSettingsSectionNavigation();
  if (screen === 'profile' && Number(state.profileId) === Number(state.user.id)) {
    setAvatarElement($('#profile-avatar'), state.user.displayName, state.user.avatarUrl);
    $('#profile-name').textContent = state.user.displayName;
    $('#profile-username').textContent = `@${state.user.username}`;
    $('#profile-role').className = `role-pill role-${state.user.role}`;
    $('#profile-role').textContent = roleLabel(state.user.role);
  }
}

async function getScreenTemplate(screen) {
  if (screenTemplates.has(screen)) return screenTemplates.get(screen);
  const response = await fetch(screenDefinitions[screen].template, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('Không thể tải màn hình được chọn.');
  const template = await response.text();
  screenTemplates.set(screen, template);
  return template;
}

async function navigate(screen, options = {}) {
  if (!canOpenScreen(screen)) return;
  stopSettingsSectionNavigation();
  stopDashboardMetricsPolling();
  stopFileVolumePolling();
  const historyMode = options.history || 'push';
  const requestedProfileId = screen === 'profile' ? Number(options.profileId) || Number(state.user.id) : null;
  const requestedFilePath = screen === 'files' ? normalizeFilePath(options.filePath || '') : null;
  const requestedFileVolumeId = screen === 'files' ? String(options.fileVolumeId || state.fileVolumeId || 'samba') : null;
  const targetPath = screen === 'profile' && requestedProfileId !== Number(state.user.id)
    ? `${screenDefinitions[screen].path}?id=${encodeURIComponent(requestedProfileId)}`
    : screen === 'files' ? fileLocation(requestedFilePath, requestedFileVolumeId) : screenDefinitions[screen].path;
  const historyState = { screen, profileId: requestedProfileId, filePath: requestedFilePath, fileVolumeId: requestedFileVolumeId };
  const currentPath = `${window.location.pathname}${window.location.search}`;
  if (historyMode === 'replace') window.history.replaceState(historyState, '', targetPath);
  if (historyMode === 'push' && currentPath !== targetPath) window.history.pushState(historyState, '', targetPath);
  state.screen = screen;
  state.profileId = requestedProfileId;
  if (screen === 'files') {
    state.filePath = requestedFilePath;
    state.fileVolumeId = requestedFileVolumeId;
  }
  state.profile = null;
  state.mountedScreen = null;
  const version = ++state.screenVersion;
  $('#page-kicker').textContent = screenDefinitions[screen].kicker;
  $('#page-title').textContent = screenDefinitions[screen].title;
  $$('.nav-item[data-screen]').forEach((item) => {
    const isActive = item.dataset.screen === screen;
    item.classList.toggle('active', isActive);
    if (isActive) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  $('#screen-root').setAttribute('aria-busy', 'true');
  $('#screen-root').innerHTML = '<div class="screen-loading">Đang tải màn hình…</div>';
  try {
    const template = await getScreenTemplate(screen);
    if (version !== state.screenVersion || state.screen !== screen) return;
    $('#screen-root').innerHTML = template;
    state.mountedScreen = screen;
    $('#screen-root').setAttribute('aria-busy', 'false');
    applyRoleVisibility();
    hydrateScreen(screen);
    await refreshScreen();
  } catch (error) {
    if (version !== state.screenVersion) return;
    $('#screen-root').setAttribute('aria-busy', 'false');
    $('#screen-root').innerHTML = `<div class="notice">${escapeHtml(error.message)}</div>`;
  }
}

async function refreshScreen() {
  if (!state.user || !state.mountedScreen) return;
  const screen = state.screen;
  try {
    if (screen === 'dashboard') {
      await Promise.all([loadDashboard(), loadDashboardOperations(), loadSystemMetricHistory()]);
      if (isMounted('dashboard')) await loadSystemMetrics();
      if (isMounted('dashboard')) startDashboardMetricsPolling();
    }
    if (screen === 'containers') await Promise.all([loadStacks(), loadContainers(), loadImages()]);
    if (screen === 'files') await loadFileWorkspace();
    if (screen === 'chat') {
      await loadChat();
    }
    if (screen === 'users') await loadAccessControl();
    if (screen === 'members') await loadMembers();
    if (screen === 'profile') await loadProfile();
    if (screen === 'activity') await loadAudit();
    if (screen === 'settings') await loadSettingsWorkspace();
    if (screen === 'security') await loadSecurityCenter();
  } catch (error) { toast(error.message); }
}

function selectionIntersectsElement(element) {
  const selection = window.getSelection?.();
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  try {
    return range.intersectsNode(element);
  } catch (_) {
    return element.contains(range.commonAncestorContainer);
  }
}

async function writeClipboardText(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  document.body.append(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('Trình duyệt không cho phép sao chép vào clipboard.');
}

function settingsSaveState(message = 'Cài đặt cá nhân được đồng bộ với database') {
  const element = $('#settings-save-state span');
  if (element) element.textContent = message;
}

function syncSettingsControls() {
  if (!isMounted('settings')) return;
  $$('[data-setting-theme]').forEach((input) => { input.checked = input.value === uiSettings.themeMode; });
  $$('[data-setting-accent]').forEach((button) => {
    const selected = button.dataset.settingAccent === uiSettings.accent;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-checked', String(selected));
  });
  $$('[data-language-select]').forEach((select) => { select.value = uiSettings.language; });
  if ($('#settings-density')) $('#settings-density').value = uiSettings.density;
  if ($('#settings-font-size')) $('#settings-font-size').value = uiSettings.fontSize;
  if ($('#settings-reduce-motion')) $('#settings-reduce-motion').checked = uiSettings.reduceMotion;
  if ($('#settings-show-contacts')) $('#settings-show-contacts').checked = uiSettings.showContacts;
  if ($('#settings-dashboard-refresh')) $('#settings-dashboard-refresh').value = String(uiSettings.dashboardRefreshSeconds);
  if ($('#settings-health-refresh')) $('#settings-health-refresh').value = String(uiSettings.healthRefreshSeconds);
  if ($('#settings-warning-threshold')) $('#settings-warning-threshold').value = String(uiSettings.warningThreshold);
  if ($('#settings-critical-threshold')) $('#settings-critical-threshold').value = String(uiSettings.criticalThreshold);
  if ($('#settings-warning-value')) $('#settings-warning-value').textContent = `${uiSettings.warningThreshold}%`;
  if ($('#settings-critical-value')) $('#settings-critical-value').textContent = `${uiSettings.criticalThreshold}%`;
  if ($('#settings-account-name')) $('#settings-account-name').textContent = state.user?.displayName || 'Tài khoản';
  if ($('#settings-account-role')) $('#settings-account-role').textContent = `${roleLabel(state.user?.role)} · @${state.user?.username || ''}`;
}

function requestSecurityReauthentication() {
  if (securityReauthResolve) return new Promise((resolve, reject) => {
    const previousResolve = securityReauthResolve;
    const previousReject = securityReauthReject;
    securityReauthResolve = () => { previousResolve(); resolve(); };
    securityReauthReject = (error) => { previousReject?.(error); reject(error); };
  });
  $('#security-reauth-password').value = '';
  $('#security-reauth-modal').classList.remove('hidden');
  setTimeout(() => $('#security-reauth-password')?.focus(), 20);
  return new Promise((resolve, reject) => {
    securityReauthResolve = resolve;
    securityReauthReject = reject;
  });
}

function closeSecurityReauth(cancelled = true) {
  $('#security-reauth-modal')?.classList.add('hidden');
  if (cancelled && securityReauthReject) securityReauthReject(new Error('Đã huỷ xác minh mật khẩu.'));
  securityReauthResolve = null;
  securityReauthReject = null;
}

async function submitSecurityReauth(event) {
  event.preventDefault();
  const button = $('#security-reauth-submit');
  button.disabled = true;
  try {
    await api('/api/security/reauth', { method: 'POST', body: JSON.stringify({ password: $('#security-reauth-password').value }), _reauthRetried: true });
    const resolve = securityReauthResolve;
    closeSecurityReauth(false);
    resolve?.();
    toast('Đã xác minh danh tính.', 'success');
  } catch (error) {
    toast(error.message);
    $('#security-reauth-password').select();
  } finally { button.disabled = false; }
}

function securityDeviceIcon(name = '') {
  const value = String(name).toLowerCase();
  return value.includes('mobile') || value.includes('android') || value.includes('iphone') ? '▯' : value.includes('tablet') ? '▭' : '▰';
}

function renderSecuritySessions() {
  const list = $('#security-session-list'); if (!list) return;
  const active = securitySessions.filter((item) => item.active);
  $('#security-active-session-count').textContent = String(active.length);
  list.innerHTML = securitySessions.length ? securitySessions.map((item) => `<article class="security-list-item ${item.current ? 'is-current' : ''}">
    <span class="security-list-icon">${securityDeviceIcon(item.deviceName)}</span><div class="security-list-copy"><div><strong>${escapeHtml(item.deviceName || 'Thiết bị không xác định')}</strong>${item.current ? '<span class="state-pill active-pill">Phiên hiện tại</span>' : item.active ? '<span class="state-pill active-pill">Đang hoạt động</span>' : '<span class="state-pill inactive-pill">Đã thu hồi</span>'}</div><small>${escapeHtml(item.ipAddress)} · Hoạt động ${escapeHtml(dateTime(item.lastSeenAt))}</small><small>Đăng nhập ${escapeHtml(dateTime(item.createdAt))} · Hết hạn ${escapeHtml(dateTime(item.expiresAt))}</small></div>${item.active && !item.current ? `<button class="button button-danger button-small" type="button" data-security-revoke-session="${escapeHtml(item.sessionId)}">Thu hồi</button>` : ''}
  </article>`).join('') : '<div class="security-empty">Không có phiên đăng nhập.</div>';
}

function renderSecurityNotifications() {
  const list=$('#security-notification-list'); if(!list) return;
  list.innerHTML=securityNotifications.length ? securityNotifications.map(item=>`<article class="security-list-item ${item.read?'':'is-unread'}"><span class="security-list-icon">!</span><div class="security-list-copy"><div><strong>${escapeHtml(item.title)}</strong>${item.read?'':'<span class="state-pill active-pill">Mới</span>'}</div><small>${escapeHtml(item.message)}</small><small>${escapeHtml(dateTime(item.createdAt))}</small></div></article>`).join('') : '<div class="security-empty">Chưa có cảnh báo đăng nhập mới.</div>';
}

function renderSecurityTokens() {
  const list=$('#security-token-list'); if(!list) return;
  const active=securityTokens.filter(item=>item.active); $('#security-active-token-count').textContent=String(active.length);
  list.innerHTML=securityTokens.length ? securityTokens.map(item=>`<article class="security-list-item"><span class="security-list-icon">⚿</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong>${item.active?'<span class="state-pill active-pill">Hoạt động</span>':'<span class="state-pill inactive-pill">Đã thu hồi</span>'}</div><small>${escapeHtml(item.tokenPrefix)}… · ${escapeHtml((item.scopes||[]).join(', '))}</small><small>Hết hạn ${escapeHtml(dateTime(item.expiresAt))}${item.lastUsedAt?` · Dùng gần nhất ${escapeHtml(dateTime(item.lastUsedAt))}`:''}</small></div>${item.active?`<button class="button button-danger button-small" type="button" data-security-revoke-token="${item.id}">Thu hồi</button>`:''}</article>`).join('') : '<div class="security-empty">Chưa có API token.</div>';
}

function renderSecurityAllowlist(currentIp='') {
  const list=$('#security-allowlist-list'); if(!list) return;
  $('#security-current-ip').textContent=`IP hiện tại: ${currentIp || 'không xác định'}`;
  if ($('#security-allowlist-count')) $('#security-allowlist-count').textContent=String(securityAllowlist.filter(item=>item.enabled).length);
  list.innerHTML=securityAllowlist.length ? securityAllowlist.map(item=>`<article class="security-list-item"><span class="security-list-icon">⌾</span><div class="security-list-copy"><div><strong>${escapeHtml(item.cidr)}</strong><span class="state-pill ${item.enabled?'active-pill':'inactive-pill'}">${item.enabled?'Đang áp dụng':'Tắt'}</span></div><small>${escapeHtml(item.label||'Không có nhãn')} · Tạo ${escapeHtml(dateTime(item.createdAt))}</small></div><button class="button button-danger button-small" type="button" data-security-delete-allowlist="${item.id}">Xoá</button></article>`).join('') : '<div class="security-empty">Allowlist đang trống. Admin được phép truy cập từ mọi IP.</div>';
}

function renderSecurityVault() {
  const list=$('#security-vault-list'); if(!list) return;
  list.innerHTML=securityVault.length ? securityVault.map(item=>`<article class="security-list-item"><span class="security-list-icon">◆</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong><span class="state-pill active-pill">Đã mã hoá</span></div><small>${escapeHtml(item.description||'Không có mô tả')}</small><small>Cập nhật ${escapeHtml(dateTime(item.updatedAt))} · ${escapeHtml(item.createdByName||'Admin')}</small></div><button class="button button-danger button-small" type="button" data-security-delete-secret="${item.id}">Xoá</button></article>`).join('') : '<div class="security-empty">Secrets Vault chưa có dữ liệu.</div>';
}

function renderSecurityAudit(data) {
  securityAuditIntegrity = data || null;
  const card=$('#security-audit-integrity');
  if(!card) return;
  const valid=Boolean(data.valid); $('#security-audit-state').textContent=valid?'Toàn vẹn':'Có dấu hiệu can thiệp';
  card.className=`security-integrity-card ${valid?'is-valid':'is-invalid'}`;
  card.innerHTML=`<span>${valid?'✓':'!'}</span><div><strong>${valid?'Chuỗi audit hợp lệ':'Phát hiện chuỗi audit không hợp lệ'}</strong><small>${Number(data.entryCount)||0} bản ghi · Head hash ${escapeHtml(String(data.headHash||'').slice(0,16))}…</small></div>`;
}

function securityPostureCheck(level, title, detail) {
  const icon = level === 'critical' ? '!' : level === 'warning' ? '!' : '✓';
  const stateLabel = level === 'critical' ? 'Critical' : level === 'warning' ? 'Review' : 'Healthy';
  return { level, title, detail, icon, stateLabel };
}

function securityPostureChecks() {
  const checks = [];
  const activeSessions = securitySessions.filter((item) => item.active);
  const staleCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const staleSessions = activeSessions.filter((item) => !item.current && new Date(item.lastSeenAt || 0).getTime() < staleCutoff);
  checks.push(staleSessions.length
    ? securityPostureCheck('warning', `${staleSessions.length} phiên lâu không hoạt động`, 'Review và thu hồi các thiết bị không còn được sử dụng.')
    : securityPostureCheck('healthy', 'Các phiên đăng nhập đang được kiểm soát', `${activeSessions.length} phiên còn hiệu lực.`));

  const activeTokens = securityTokens.filter((item) => item.active);
  const broadScopes = new Set(['docker:write', 'files:write', 'users:manage', 'settings:manage', 'security:manage']);
  const broadTokens = activeTokens.filter((item) => (item.scopes || []).some((scope) => broadScopes.has(scope)));
  checks.push(broadTokens.length
    ? securityPostureCheck('warning', `${broadTokens.length} token có write/manage scope`, 'Xác nhận token vẫn cần quyền rộng và thời hạn hiện tại.')
    : securityPostureCheck('healthy', 'API token tuân theo least privilege', `${activeTokens.length} token còn hiệu lực.`));

  const unreadAlerts = securityNotifications.filter((item) => !item.read);
  checks.push(unreadAlerts.length
    ? securityPostureCheck('warning', `${unreadAlerts.length} cảnh báo đăng nhập chưa review`, 'Kiểm tra thiết bị, IP và thời điểm đăng nhập mới.')
    : securityPostureCheck('healthy', 'Không có login alert chưa xử lý', 'Các cảnh báo đăng nhập đã được review.'));

  if (state.user?.role === 'admin') {
    const enabledRules = securityAllowlist.filter((item) => item.enabled);
    checks.push(enabledRules.length
      ? securityPostureCheck('healthy', 'Admin IP allowlist đang hoạt động', `${enabledRules.length} CIDR rule đang được áp dụng.`)
      : securityPostureCheck('warning', 'Admin IP allowlist đang trống', 'Admin hiện có thể đăng nhập từ mọi địa chỉ mạng.'));
    checks.push(securityAuditIntegrity?.valid
      ? securityPostureCheck('healthy', 'Audit hash chain hợp lệ', `${Number(securityAuditIntegrity.entryCount) || 0} bản ghi đã được xác minh.`)
      : securityAuditIntegrity
        ? securityPostureCheck('critical', 'Audit hash chain không hợp lệ', 'Có dấu hiệu bản ghi audit bị thay đổi hoặc mất liên kết.')
        : securityPostureCheck('warning', 'Chưa xác minh audit hash chain', 'Chạy lại security check để xác nhận tính toàn vẹn.'));
  }
  return checks;
}

function renderSecurityPosture() {
  if (!isMounted('security')) return;
  const checks = securityPostureChecks();
  const critical = checks.filter((item) => item.level === 'critical').length;
  const warning = checks.filter((item) => item.level === 'warning').length;
  const banner = $('#security-posture-banner');
  banner.classList.toggle('is-critical', critical > 0);
  banner.classList.toggle('is-warning', critical === 0 && warning > 0);
  $('#security-posture-icon').textContent = critical ? '!' : warning ? '!' : '✓';
  $('#security-posture-title').textContent = critical ? 'Phát hiện rủi ro nghiêm trọng' : warning ? 'Có mục cần review' : 'Không có phát hiện nghiêm trọng';
  $('#security-posture-summary').textContent = critical
    ? 'Một hoặc nhiều kiểm tra bảo mật không đạt và cần được xử lý ngay.'
    : warning
      ? 'Hệ thống vẫn hoạt động nhưng có chính sách hoặc access cần được xác nhận.'
      : 'Phiên đăng nhập, token và các kiểm tra quản trị đang ở trạng thái tốt.';
  $('#security-posture-critical').textContent = String(critical);
  $('#security-posture-warning').textContent = String(warning);
  $('#security-posture-checks').innerHTML = checks.map((item) => `<article class="security-posture-check ${item.level === 'healthy' ? '' : `is-${item.level}`}"><span class="security-posture-check-icon">${item.icon}</span><div class="security-posture-check-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div><span class="security-posture-check-state">${item.stateLabel}</span></article>`).join('');
}

async function loadSecurityCenter() {
  if (!isMounted('security')) return;
  const admin=state.user?.role==='admin';
  securityAuditIntegrity = null;
  if (!admin) {
    securityAllowlist = [];
    securityVault = [];
  }
  const jobs=[
    api('/api/security/sessions').then(d=>{securitySessions=d.items||[];renderSecuritySessions();}),
    api('/api/security/notifications').then(d=>{securityNotifications=d.items||[];renderSecurityNotifications();}),
    api('/api/security/tokens').then(d=>{securityTokens=d.items||[];renderSecurityTokens();})
  ];
  if(admin) jobs.push(
    api('/api/security/allowlist').then(d=>{securityAllowlist=d.items||[];renderSecurityAllowlist(d.currentIp);}),
    api('/api/security/vault').then(d=>{securityVault=d.items||[];renderSecurityVault();}),
    api('/api/security/audit-integrity').then(renderSecurityAudit)
  );
  await Promise.allSettled(jobs);
  if (isMounted('security')) renderSecurityPosture();
}

function openSecurityTokenForm() {
  $('#security-token-form').reset(); $('#security-token-expiry').value='30'; $('#security-token-result').classList.add('hidden');
  const scopes=[['read','Đọc chung'],['docker:read','Đọc Docker'],['files:read','Đọc tệp'],['security:read','Đọc Security'],['docker:write','Điều khiển Docker'],['files:write','Ghi tệp'],['users:manage','Quản lý user'],['settings:manage','Quản lý cài đặt'],['security:manage','Quản lý bảo mật'],['audit:read','Đọc audit']];
  $('#security-token-scopes').innerHTML=scopes.filter(([scope])=>state.user?.role==='admin'||!['users:manage','settings:manage','security:manage','audit:read'].includes(scope)).map(([scope,label],i)=>`<label><input type="checkbox" value="${scope}" ${i===0?'checked':''}><span><strong>${label}</strong><small>${scope}</small></span></label>`).join('');
  $('#security-token-modal').classList.remove('hidden'); $('#security-token-name').focus();
}
function closeSecurityModal(id){$(`#${id}`)?.classList.add('hidden');}
async function submitSecurityToken(event){event.preventDefault();const scopes=$$('#security-token-scopes input:checked').map(x=>x.value);try{const d=await api('/api/security/tokens',{method:'POST',body:JSON.stringify({name:$('#security-token-name').value.trim(),expiresInDays:Number($('#security-token-expiry').value),scopes})});$('#security-token-raw').value=d.rawToken;$('#security-token-result').classList.remove('hidden');$('#security-token-submit').textContent='Tạo token khác';await loadSecurityCenter();toast('Đã tạo API token. Hãy sao chép ngay.','success');}catch(e){toast(e.message);}}
async function submitSecurityAllowlist(event){event.preventDefault();try{await api('/api/security/allowlist',{method:'POST',body:JSON.stringify({cidr:$('#security-allowlist-cidr').value.trim(),label:$('#security-allowlist-label').value.trim()})});closeSecurityModal('security-allowlist-modal');await loadSecurityCenter();toast('Đã thêm CIDR.','success');}catch(e){toast(e.message);}}
async function submitSecurityVault(event){event.preventDefault();try{await api('/api/security/vault',{method:'POST',body:JSON.stringify({name:$('#security-vault-name').value.trim(),description:$('#security-vault-description').value.trim(),secret:$('#security-vault-secret').value})});closeSecurityModal('security-vault-modal');event.target.reset();await loadSecurityCenter();toast('Secret đã được mã hoá và lưu.','success');}catch(e){toast(e.message);}}

let settingsSectionScrollHandler = null;
let settingsSectionResizeObserver = null;
let settingsSectionNavigationFrame = 0;

function setActiveSettingsSection(sectionId) {
  if (!sectionId) return;
  $$('.settings-nav-item[data-settings-section-link]').forEach((link) => {
    const active = link.dataset.settingsSectionLink === sectionId;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
}

function updateActiveSettingsSectionFromViewport() {
  settingsSectionNavigationFrame = 0;
  if (!isMounted('settings')) return;
  const sections = $$('.settings-nav-item[data-settings-section-link]')
    .map((link) => document.getElementById(link.dataset.settingsSectionLink))
    .filter(Boolean);
  if (!sections.length) return;

  const pageBottom = window.scrollY + window.innerHeight;
  const documentBottom = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
  let active = sections[0];
  if (pageBottom >= documentBottom - 24) {
    active = sections[sections.length - 1];
  } else {
    const anchor = Math.min(230, Math.max(112, window.innerHeight * 0.27));
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= anchor) active = section;
      else break;
    }
  }
  setActiveSettingsSection(active.id);
}

function scheduleSettingsSectionSync() {
  if (settingsSectionNavigationFrame) return;
  settingsSectionNavigationFrame = window.requestAnimationFrame(updateActiveSettingsSectionFromViewport);
}

function stopSettingsSectionNavigation() {
  if (settingsSectionScrollHandler) {
    window.removeEventListener('scroll', settingsSectionScrollHandler);
    window.removeEventListener('resize', settingsSectionScrollHandler);
  }
  settingsSectionScrollHandler = null;
  settingsSectionResizeObserver?.disconnect();
  settingsSectionResizeObserver = null;
  if (settingsSectionNavigationFrame) window.cancelAnimationFrame(settingsSectionNavigationFrame);
  settingsSectionNavigationFrame = 0;
}

function initSettingsSectionNavigation() {
  stopSettingsSectionNavigation();
  if (!isMounted('settings')) return;
  const links = $$('.settings-nav-item[data-settings-section-link]');
  if (!links.length) return;

  settingsSectionScrollHandler = scheduleSettingsSectionSync;
  window.addEventListener('scroll', settingsSectionScrollHandler, { passive: true });
  window.addEventListener('resize', settingsSectionScrollHandler, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    settingsSectionResizeObserver = new ResizeObserver(scheduleSettingsSectionSync);
    const content = $('.settings-content');
    if (content) settingsSectionResizeObserver.observe(content);
  }

  const requestedSection = window.location.hash.replace(/^#/, '');
  const initialSection = links.some((link) => link.dataset.settingsSectionLink === requestedSection)
    ? requestedSection : links[0].dataset.settingsSectionLink;
  setActiveSettingsSection(initialSection);
  window.setTimeout(scheduleSettingsSectionSync, 0);
}

async function loadSettingsWorkspace() {
  syncSettingsControls();
  settingsSaveState('Đang đồng bộ cài đặt từ database…');
  const data = await api('/api/settings');
  if (!isMounted('settings')) return;

  uiSettings = normalizeUiSettings(data.preferences || uiSettings);
  persistUiSettings();
  applyUiSettings(true);
  syncSettingsControls();
  settingsSaveState('Cài đặt cá nhân đã đồng bộ với database');

  scheduleSettingsSectionSync();
}

async function resetLocalSettings() {
  if (!await confirmAction({ title: 'Khôi phục cài đặt mặc định', message: 'Toàn bộ tuỳ chọn giao diện và giám sát sẽ được đặt lại trên mọi thiết bị.', detail: 'Cài đặt đã tuỳ chỉnh hiện tại sẽ bị thay thế.', confirmText: 'Khôi phục mặc định', tone: 'warning' })) return;
  const defaults = normalizeUiSettings();
  try {
    await persistUserPreferencesNow('Đã lưu cài đặt mặc định vào database', defaults);
    uiSettings = defaults;
    try { window.localStorage.removeItem(themeStorageKey); } catch (_) { /* Legacy cache is optional. */ }
    deleteCookie(themeStorageKey);
    persistUiSettings();
    applyUiSettings(true);
    syncSettingsControls();
    toast('Đã khôi phục cài đặt cá nhân trên database.', 'success');
  } catch (_) { /* Error is already shown by persistUserPreferencesNow. */ }
}

function syncWorkspaceContext() {
  const hostname = window.location.hostname || 'remotee-server';
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname) || hostname.endsWith('.local');
  const environment = $('#workspace-environment');
  const server = $('#workspace-server');
  if (environment) environment.textContent = local ? 'Local environment' : 'Production environment';
  if (server) {
    server.textContent = hostname;
    server.title = hostname;
  }
  $('#app-shell')?.setAttribute('data-role', state.user?.role || 'viewer');
}

function markWorkspaceUpdated(value = new Date()) {
  const target = $('#workspace-updated-at');
  if (!target) return;
  const date = value instanceof Date ? value : new Date(value);
  target.textContent = Number.isNaN(date.getTime())
    ? 'Thời điểm không xác định'
    : `Cập nhật ${new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date)}`;
}

function setDockerStatus(online, message = '') {
  const element = $('#docker-status');
  if (!element) return;
  element.className = `status-chip ${online ? 'online' : 'offline'}`;
  element.textContent = online ? '● Docker online' : `● ${message || 'Docker offline'}`;
  markWorkspaceUpdated();
}

function dashboardActiveAlerts() {
  return state.notifications.filter((item) => item.type === 'system' && ['critical', 'warning'].includes(item.severity) && state.notificationConditions[item.condition] === item.severity);
}

function dashboardAttentionItems() {
  const items = [];
  if (state.dashboard && !state.dashboard.available) items.push({ severity: 'critical', title: 'Docker Engine không khả dụng', detail: state.dashboard.message || 'Docker daemon không phản hồi.' });
  state.dashboardStacks.forEach((stack) => {
    if (stack.state === 'partial') items.push({ severity: 'critical', title: `${stack.name} chạy một phần`, detail: `${Number(stack.runningCount) || 0}/${Number(stack.serviceCount) || 0} service đang chạy`, stackId: stack.id });
    else if (stack.state === 'stopped' && Number(stack.serviceCount) > 0) items.push({ severity: 'warning', title: `${stack.name} đang dừng`, detail: `${Number(stack.serviceCount) || 0} service không hoạt động`, stackId: stack.id });
    if (stack.hasPendingVersion) items.push({ severity: 'warning', title: `${stack.name} có cấu hình chưa deploy`, detail: `Phiên bản hiện tại v${Number(stack.version) || 0} chưa được áp dụng`, stackId: stack.id });
  });
  dashboardActiveAlerts().forEach((item) => items.push({ severity: item.severity, title: item.title, detail: item.message }));
  return items.slice(0, 8);
}

function renderDashboardOperations() {
  if (!isMounted('dashboard')) return;
  const docker = state.dashboard || {};
  const alerts = dashboardActiveAlerts();
  const attention = dashboardAttentionItems();
  const critical = attention.some((item) => item.severity === 'critical');
  const warning = !critical && attention.length > 0;
  const banner = $('#operations-health-banner');
  banner.classList.toggle('is-critical', critical);
  banner.classList.toggle('is-warning', warning);
  $('#operations-health-icon').textContent = critical ? '!' : warning ? '!' : '✓';
  $('#operations-health-title').textContent = critical ? 'Hệ thống cần xử lý ngay' : warning ? 'Hệ thống đang degraded' : 'Hệ thống đang ổn định';
  $('#operations-health-summary').textContent = critical ? 'Có sự cố ảnh hưởng Docker, workload hoặc tài nguyên máy chủ.' : warning ? 'Một số workload hoặc cấu hình cần được xem xét.' : 'Docker, workload và các chỉ số đang trong ngưỡng bình thường.';
  $('#operations-incident-count').textContent = String(attention.length);
  const healthyStacks = state.dashboardStacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length;
  $('#operations-workload-summary').textContent = `${healthyStacks}/${state.dashboardStacks.length}`;
  $('#operations-access-mode').textContent = docker.readOnly ? 'Read-only' : state.user?.role === 'viewer' ? 'View only' : 'Operational';
  $('#dashboard-workload-attention').textContent = String(state.dashboardStacks.filter((stack) => stack.state !== 'running' || stack.hasPendingVersion).length);

  const workloadCard = $('#dashboard-workload-card');
  workloadCard.classList.toggle('is-critical', state.dashboardStacks.some((stack) => stack.state === 'partial'));
  workloadCard.classList.toggle('is-warning', !workloadCard.classList.contains('is-critical') && state.dashboardStacks.some((stack) => stack.state !== 'running' || stack.hasPendingVersion));
  const securityCritical = alerts.filter((item) => item.severity === 'critical').length;
  const securityWarning = alerts.filter((item) => item.severity === 'warning').length;
  $('#dashboard-security-primary').textContent = securityCritical ? 'Action required' : securityWarning ? 'Review alerts' : 'No critical findings';
  $('#dashboard-security-detail').textContent = `${roleLabel(state.user?.role)} · ${docker.readOnly ? 'Docker read-only' : 'Docker operations enabled'}`;
  $('#dashboard-security-critical').textContent = String(securityCritical);
  $('#dashboard-security-warning').textContent = String(securityWarning);
  const securityCard = $('#dashboard-security-card');
  securityCard.classList.toggle('is-critical', securityCritical > 0);
  securityCard.classList.toggle('is-warning', securityCritical === 0 && securityWarning > 0);

  $('#dashboard-attention-list').innerHTML = attention.length ? attention.map((item) => `<article class="attention-item ${item.severity === 'critical' ? 'is-critical' : ''}"><span class="attention-marker"></span><div class="attention-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail || '')}</small></div>${item.stackId ? `<button class="workload-open" type="button" data-dashboard-stack-id="${item.stackId}">Review</button>` : `<span class="attention-severity">${item.severity}</span>`}</article>`).join('') : '<div class="attention-empty"><span>✓</span><strong>Không có việc cần xử lý</strong><p>Không phát hiện incident hoặc workload degraded.</p></div>';

  const sortedStacks = [...state.dashboardStacks].sort((left, right) => Number(right.state !== 'running' || right.hasPendingVersion) - Number(left.state !== 'running' || left.hasPendingVersion) || String(left.name).localeCompare(String(right.name), 'vi'));
  $('#dashboard-workload-table').innerHTML = sortedStacks.length ? sortedStacks.map((stack) => { const meta = stackStateMeta(stack.state); return `<tr><td><span class="workload-name"><strong>${escapeHtml(stack.name)}</strong><small>${escapeHtml(stack.key)}</small></span></td><td><span class="stack-runtime-pill ${meta.className}"><i></i>${meta.label}</span></td><td>${Number(stack.runningCount) || 0}/${Number(stack.serviceCount) || 0}</td><td>v${Number(stack.version) || 0}</td><td>${stack.hasPendingVersion ? '<span class="state-pill state-created">Pending</span>' : '<span class="muted">Current</span>'}</td><td><button class="workload-open" type="button" data-dashboard-stack-id="${stack.id}">Open</button></td></tr>`; }).join('') : '<tr><td colspan="6" class="empty-state">Chưa có ứng dụng Compose được quản lý.</td></tr>';

  const activity = $('#dashboard-recent-activity');
  if (state.user?.role !== 'admin') activity.innerHTML = '<div class="attention-empty"><span>◎</span><strong>Audit dành cho quản trị viên</strong><p>Role hiện tại không có quyền đọc nhật ký quản trị.</p></div>';
  else activity.innerHTML = state.dashboardAudit.length ? state.dashboardAudit.slice(0, 6).map((event) => `<article class="recent-activity-item"><div><strong>${escapeHtml(event.actor)} · ${escapeHtml(event.action)}</strong><small>${escapeHtml(event.target)}</small></div><time>${escapeHtml(notificationTime(new Date(event.createdAt).getTime()))}</time></article>`).join('') : '<div class="attention-empty"><span>✓</span><strong>Chưa có thay đổi gần đây</strong></div>';
}

async function loadDashboardOperations() {
  const requests = [api('/api/docker/stacks')];
  if (state.user?.role === 'admin') requests.push(api('/api/audit'));
  const results = await Promise.allSettled(requests);
  if (!isMounted('dashboard')) return;
  state.dashboardStacks = results[0].status === 'fulfilled' ? results[0].value.items || [] : [];
  state.dashboardAudit = state.user?.role === 'admin' && results[1]?.status === 'fulfilled' ? results[1].value.items || [] : [];
  renderDashboardOperations();
}

async function openDashboardStack(id) {
  await navigate('containers');
  if (isMounted('containers')) openStackDetail(Number(id));
}

async function loadDashboard() {
  const data = await api('/api/dashboard');
  if (!isMounted('dashboard')) return;
  state.dashboard = data.docker;
  const docker = data.docker;
  monitorDockerNotifications(docker);
  const warning = $('#docker-warning');
  if (!docker.available) {
    setDockerStatus(false, 'Docker không khả dụng');
    warning.textContent = docker.message || 'Không thể truy cập Docker daemon.';
    warning.classList.remove('hidden');
    ['containers', 'running', 'images', 'cpu'].forEach((name) => $(`#metric-${name}`).textContent = '–');
    $('#metric-memory').textContent = 'Docker chưa sẵn sàng';
    $('#engine-details').innerHTML = `<div><dt>Trạng thái</dt><dd>Không kết nối được</dd></div>`;
    renderDashboardOperations();
    return;
  }
  warning.classList.add('hidden');
  setDockerStatus(true);
  $('#metric-containers').textContent = docker.containers;
  $('#metric-containers-sub').textContent = `${docker.stopped} đã dừng`;
  $('#metric-running').textContent = docker.running;
  $('#metric-running-sub').textContent = `${docker.containers} tổng cộng`;
  $('#metric-images').textContent = docker.images;
  $('#metric-cpu').textContent = `${docker.cpuCount} CPU`;
  $('#metric-memory').textContent = bytes(docker.memoryBytes);
  $('#engine-details').innerHTML = [
    ['Docker version', docker.serverVersion], ['Operating system', docker.operatingSystem], ['Docker root', docker.rootDir], ['Chế độ truy cập', docker.readOnly ? 'Chỉ đọc' : 'Có thể vận hành']
  ].map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value || '–')}</dd></div>`).join('');
  renderDashboardOperations();
}

function stopDashboardMetricsPolling() {
  if (dashboardMetricsTimer) window.clearInterval(dashboardMetricsTimer);
  dashboardMetricsTimer = null;
}

function startDashboardMetricsPolling() {
  stopDashboardMetricsPolling();
  dashboardMetricsTimer = window.setInterval(async () => {
    if (!isMounted('dashboard') || document.hidden) return;
    try {
      await loadSystemMetrics();
    } catch (_) {
      const status = $('#metrics-live-status');
      if (status) { status.classList.add('stale'); status.innerHTML = '<i></i> Mất kết nối'; }
    }
  }, uiSettings.dashboardRefreshSeconds * 1000);
}

function stopHealthNotificationPolling() {
  if (healthNotificationTimer) window.clearInterval(healthNotificationTimer);
  healthNotificationTimer = null;
}

function startHealthNotificationPolling() {
  stopHealthNotificationPolling();
  healthNotificationTimer = window.setInterval(async () => {
    if (!state.user || document.hidden || state.screen === 'dashboard') return;
    const [dashboardResult, metricsResult] = await Promise.allSettled([api('/api/dashboard'), api('/api/system/metrics')]);
    if (!state.user) return;
    if (dashboardResult.status === 'fulfilled') monitorDockerNotifications(dashboardResult.value.docker);
    markWorkspaceUpdated();
    if (metricsResult.status === 'fulfilled' && metricsResult.value.available) {
      state.systemMetrics = metricsResult.value;
      monitorSystemNotifications(metricsResult.value);
    } else {
      const message = metricsResult.status === 'rejected' ? metricsResult.reason?.message : 'Máy chủ không cung cấp được dữ liệu tài nguyên hệ thống.';
      monitorMetricsConnectionFailure(message);
    }
  }, uiSettings.healthRefreshSeconds * 1000);
}

function setGauge(name, value) {
  const normalized = percent(value);
  const arc = $(`#gauge-${name}-arc`);
  const reading = $(`#gauge-${name}-value`);
  if (!arc || !reading) return;
  arc.style.strokeDasharray = `${normalized} 100`;
  reading.textContent = normalized.toFixed(1);
  arc.closest('svg')?.setAttribute('aria-label', `${arc.closest('.resource-gauge')?.querySelector('h4')?.textContent || 'Tài nguyên'} ${normalized.toFixed(1)} phần trăm`);
  const card = arc.closest('.resource-gauge');
  card.classList.toggle('gauge-warning', normalized >= 75 && normalized < 90);
  card.classList.toggle('gauge-danger', normalized >= 90);
}

function normalizeMetricSample(item) {
  const sampledAt = Number(item?.sampledAt);
  if (!Number.isFinite(sampledAt) || sampledAt <= 0) return null;
  return {
    sampledAt,
    cpu: percent(item.cpu),
    memory: percent(item.memory),
    disk: percent(item.disk),
    receivedRate: Math.max(0, Number(item.receivedRate) || 0),
    transmittedRate: Math.max(0, Number(item.transmittedRate) || 0)
  };
}

function metricHistoryEndAt() {
  const latest = Number(state.systemMetricHistory.at(-1)?.sampledAt);
  return Number.isFinite(latest) && latest > 0 ? latest : Date.now();
}

function metricChartFullBounds() {
  const endAt = metricHistoryEndAt();
  return { startAt: endAt - systemMetricHistoryWindowMs, endAt };
}

function resetMetricChartViewport(render = true) {
  const bounds = metricChartFullBounds();
  metricChartViewport = { ...bounds, followLive: true };
  if (render) renderAllMetricCharts();
}

function ensureMetricChartViewport() {
  const full = metricChartFullBounds();
  if (!Number.isFinite(metricChartViewport.startAt) || !Number.isFinite(metricChartViewport.endAt) ||
      metricChartViewport.endAt <= metricChartViewport.startAt) {
    metricChartViewport = { ...full, followLive: true };
    return;
  }
  if (metricChartViewport.followLive) {
    const span = Math.min(systemMetricHistoryWindowMs,
      Math.max(systemMetricChartMinWindowMs, metricChartViewport.endAt - metricChartViewport.startAt));
    metricChartViewport.endAt = full.endAt;
    metricChartViewport.startAt = full.endAt - span;
    return;
  }
  const span = Math.min(systemMetricHistoryWindowMs,
    Math.max(systemMetricChartMinWindowMs, metricChartViewport.endAt - metricChartViewport.startAt));
  let startAt = metricChartViewport.startAt;
  let endAt = startAt + span;
  if (startAt < full.startAt) {
    startAt = full.startAt;
    endAt = startAt + span;
  }
  if (endAt > full.endAt) {
    endAt = full.endAt;
    startAt = endAt - span;
  }
  metricChartViewport = { startAt, endAt, followLive: false };
}

function setMetricHistory(items = []) {
  const buckets = new Map();
  items.forEach((item) => {
    const sample = normalizeMetricSample(item);
    if (!sample) return;
    const bucket = Math.floor(sample.sampledAt / systemMetricSampleBucketMs);
    const current = buckets.get(bucket);
    if (!current || sample.sampledAt >= current.sampledAt) buckets.set(bucket, sample);
  });
  const sorted = [...buckets.values()].sort((left, right) => left.sampledAt - right.sampledAt);
  const latest = Number(sorted.at(-1)?.sampledAt) || Date.now();
  state.systemMetricHistory = sorted.filter((sample) => sample.sampledAt >= latest - systemMetricHistoryWindowMs);
}

function mergeMetricSample(item) {
  const sample = normalizeMetricSample(item);
  if (!sample) return;
  const bucket = Math.floor(sample.sampledAt / systemMetricSampleBucketMs);
  const history = state.systemMetricHistory.filter((existing) =>
    Math.floor(Number(existing.sampledAt) / systemMetricSampleBucketMs) !== bucket);
  history.push(sample);
  history.sort((left, right) => left.sampledAt - right.sampledAt);
  const latest = Number(history.at(-1)?.sampledAt) || sample.sampledAt;
  state.systemMetricHistory = history.filter((existing) => existing.sampledAt >= latest - systemMetricHistoryWindowMs);
  ensureMetricChartViewport();
}

function visibleMetricSamples() {
  ensureMetricChartViewport();
  return state.systemMetricHistory.filter((sample) =>
    sample.sampledAt >= metricChartViewport.startAt && sample.sampledAt <= metricChartViewport.endAt);
}

function chartPointX(sampledAt) {
  const span = Math.max(1, metricChartViewport.endAt - metricChartViewport.startAt);
  const ratio = Math.max(0, Math.min(1, (Number(sampledAt) - metricChartViewport.startAt) / span));
  return metricChartPlot.left + ratio * metricChartPlot.width;
}

function chartPointY(value, maximum) {
  const normalized = maximum > 0 ? Math.min(maximum, Math.max(0, Number(value) || 0)) / maximum : 0;
  return metricChartPlot.top + (1 - normalized) * metricChartPlot.height;
}

function chartPath(samples, key, maximum) {
  if (!samples.length || maximum <= 0) return '';
  const gapThreshold = Math.max(30000, (metricChartViewport.endAt - metricChartViewport.startAt) / 500);
  let previousAt = 0;
  return samples.map((sample) => {
    const x = chartPointX(sample.sampledAt);
    const y = chartPointY(sample[key], maximum);
    const move = !previousAt || sample.sampledAt - previousAt > gapThreshold;
    previousAt = sample.sampledAt;
    return `${move ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}

function formatMetricChartTime(value, includeDate = false) {
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '–';
  return new Intl.DateTimeFormat('vi-VN', includeDate
    ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }
    : { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
}

function chartGrid(maximum, formatter) {
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const y = metricChartPlot.top + (1 - ratio) * metricChartPlot.height;
    return `<line class="chart-grid-line" x1="${metricChartPlot.left}" y1="${y}" x2="${metricChartPlot.left + metricChartPlot.width}" y2="${y}"></line><text class="chart-axis-label" x="37" y="${y + 4}" text-anchor="end">${escapeHtml(formatter(maximum * ratio))}</text>`;
  }).join('');
}

function chartTimeGrid() {
  const span = metricChartViewport.endAt - metricChartViewport.startAt;
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const x = metricChartPlot.left + metricChartPlot.width * ratio;
    const time = metricChartViewport.startAt + span * ratio;
    return `<line class="chart-time-grid-line" x1="${x}" y1="${metricChartPlot.top}" x2="${x}" y2="${metricChartPlot.top + metricChartPlot.height}"></line><text class="chart-axis-label" x="${x}" y="219" text-anchor="${ratio === 0 ? 'start' : ratio === 1 ? 'end' : 'middle'}">${escapeHtml(formatMetricChartTime(time))}</text>`;
  }).join('');
}

function chartCurrentDot(samples, key, maximum, className) {
  if (!samples.length || maximum <= 0) return '';
  const sample = samples.at(-1);
  return `<circle class="chart-current-dot ${className}" cx="${chartPointX(sample.sampledAt).toFixed(1)}" cy="${chartPointY(sample[key], maximum).toFixed(1)}" r="3.5"></circle>`;
}

function chartEmptyState(samples) {
  return samples.length ? '' : '<text class="chart-axis-label" x="375" y="110" text-anchor="middle">Chưa có dữ liệu trong khoảng thời gian này</text>';
}

function renderResourceHistory() {
  const chart = $('#resource-history-chart');
  if (!chart) return;
  const samples = visibleMetricSamples();
  chart.innerHTML = `${chartGrid(100, (value) => `${Math.round(value)}%`)}${chartTimeGrid()}<path class="chart-line chart-line-blue" d="${chartPath(samples, 'cpu', 100)}"></path><path class="chart-line chart-line-violet" d="${chartPath(samples, 'memory', 100)}"></path><path class="chart-line chart-line-amber" d="${chartPath(samples, 'disk', 100)}"></path>${chartCurrentDot(samples, 'cpu', 100, 'chart-line-blue')}${chartCurrentDot(samples, 'memory', 100, 'chart-line-violet')}${chartCurrentDot(samples, 'disk', 100, 'chart-line-amber')}${chartEmptyState(samples)}<g id="resource-history-hover"></g>`;
}

function networkChartMaximum(samples = visibleMetricSamples()) {
  const values = samples.flatMap((item) => [item.receivedRate, item.transmittedRate]);
  const peak = Math.max(1024, ...values);
  const magnitude = 1024 ** Math.max(0, Math.floor(Math.log(peak) / Math.log(1024)));
  return Math.max(1024, Math.ceil((peak * 1.15) / magnitude) * magnitude);
}

function renderNetworkHistory() {
  const chart = $('#network-history-chart');
  if (!chart) return;
  const samples = visibleMetricSamples();
  const maximum = networkChartMaximum(samples);
  chart.dataset.maximum = String(maximum);
  chart.innerHTML = `${chartGrid(maximum, formatRate)}${chartTimeGrid()}<path class="chart-line chart-line-green" d="${chartPath(samples, 'receivedRate', maximum)}"></path><path class="chart-line chart-line-blue" d="${chartPath(samples, 'transmittedRate', maximum)}"></path>${chartCurrentDot(samples, 'receivedRate', maximum, 'chart-line-green')}${chartCurrentDot(samples, 'transmittedRate', maximum, 'chart-line-blue')}${chartEmptyState(samples)}<g id="network-history-hover"></g>`;
}

function updateChartRange() {
  ensureMetricChartViewport();
  const includeDate = new Date(metricChartViewport.startAt).toDateString() !== new Date(metricChartViewport.endAt).toDateString();
  const startLabel = formatMetricChartTime(metricChartViewport.startAt, includeDate);
  const full = metricChartFullBounds();
  const atLiveEdge = Math.abs(metricChartViewport.endAt - full.endAt) < 15000;
  const endLabel = atLiveEdge ? 'Bây giờ' : formatMetricChartTime(metricChartViewport.endAt, includeDate);
  $('#resource-chart-start').textContent = startLabel;
  $('#network-chart-start').textContent = startLabel;
  $('#resource-chart-end').textContent = endLabel;
  $('#network-chart-end').textContent = endLabel;
}

function renderAllMetricCharts() {
  if (!isMounted('dashboard')) return;
  renderResourceHistory();
  renderNetworkHistory();
  updateChartRange();
}

function nearestVisibleMetricSample(sampledAt) {
  const samples = visibleMetricSamples();
  if (!samples.length) return null;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (samples[middle].sampledAt < sampledAt) low = middle + 1;
    else high = middle;
  }
  const right = samples[low];
  const left = samples[Math.max(0, low - 1)];
  return Math.abs(right.sampledAt - sampledAt) < Math.abs(left.sampledAt - sampledAt) ? right : left;
}

function metricChartPointerRatio(event, chart) {
  const rect = chart.getBoundingClientRect();
  const plotLeft = rect.width * metricChartPlot.left / 720;
  const plotWidth = rect.width * metricChartPlot.width / 720;
  return Math.max(0, Math.min(1, (event.clientX - rect.left - plotLeft) / Math.max(1, plotWidth)));
}

function clearMetricChartHover(kind) {
  $(`#${kind}-history-hover`)?.replaceChildren();
  $(`#${kind}-chart-tooltip`)?.classList.add('hidden');
}

function renderMetricChartHover(kind, sample, clientX) {
  if (!sample) return;
  const group = $(`#${kind}-history-hover`);
  const tooltip = $(`#${kind}-chart-tooltip`);
  const stage = document.querySelector(`[data-metric-chart="${kind}"]`);
  if (!group || !tooltip || !stage) return;
  const x = chartPointX(sample.sampledAt);
  const points = kind === 'resource'
    ? [
        { key: 'cpu', maximum: 100, className: 'chart-line-blue' },
        { key: 'memory', maximum: 100, className: 'chart-line-violet' },
        { key: 'disk', maximum: 100, className: 'chart-line-amber' }
      ]
    : [
        { key: 'receivedRate', maximum: Number($('#network-history-chart')?.dataset.maximum) || networkChartMaximum(), className: 'chart-line-green' },
        { key: 'transmittedRate', maximum: Number($('#network-history-chart')?.dataset.maximum) || networkChartMaximum(), className: 'chart-line-blue' }
      ];
  group.innerHTML = `<line class="chart-hover-line" x1="${x.toFixed(1)}" y1="${metricChartPlot.top}" x2="${x.toFixed(1)}" y2="${metricChartPlot.top + metricChartPlot.height}"></line>${points.map((point) => `<circle class="chart-hover-dot ${point.className}" cx="${x.toFixed(1)}" cy="${chartPointY(sample[point.key], point.maximum).toFixed(1)}" r="4"></circle>`).join('')}`;
  tooltip.innerHTML = kind === 'resource'
    ? `<strong>${escapeHtml(formatMetricChartTime(sample.sampledAt, true))}</strong><span>CPU: ${sample.cpu.toFixed(1)}%</span><span>RAM: ${sample.memory.toFixed(1)}%</span><span>Disk I/O: ${sample.disk.toFixed(1)}%</span>`
    : `<strong>${escapeHtml(formatMetricChartTime(sample.sampledAt, true))}</strong><span>Download: ${escapeHtml(formatRate(sample.receivedRate))}</span><span>Upload: ${escapeHtml(formatRate(sample.transmittedRate))}</span>`;
  const rect = stage.getBoundingClientRect();
  const localX = Math.max(78, Math.min(rect.width - 78, clientX - rect.left));
  tooltip.style.left = `${localX}px`;
  tooltip.classList.remove('hidden');
}

function handleMetricChartPointerMove(event, kind) {
  const chart = event.currentTarget;
  const ratio = metricChartPointerRatio(event, chart);
  const sampledAt = metricChartViewport.startAt + ratio * (metricChartViewport.endAt - metricChartViewport.startAt);
  renderMetricChartHover(kind, nearestVisibleMetricSample(sampledAt), event.clientX);
}

function zoomMetricChart(event) {
  event.preventDefault();
  event.stopPropagation();
  const chart = event.currentTarget;
  const full = metricChartFullBounds();
  ensureMetricChartViewport();
  const fullSpan = full.endAt - full.startAt;
  const currentSpan = metricChartViewport.endAt - metricChartViewport.startAt;
  const factor = event.deltaY < 0 ? 0.72 : 1 / 0.72;
  const nextSpan = Math.max(systemMetricChartMinWindowMs, Math.min(fullSpan, currentSpan * factor));
  const ratio = metricChartPointerRatio(event, chart);
  const anchor = metricChartViewport.startAt + currentSpan * ratio;
  let startAt = anchor - nextSpan * ratio;
  let endAt = startAt + nextSpan;
  if (startAt < full.startAt) {
    startAt = full.startAt;
    endAt = startAt + nextSpan;
  }
  if (endAt > full.endAt) {
    endAt = full.endAt;
    startAt = endAt - nextSpan;
  }
  metricChartViewport = {
    startAt,
    endAt,
    followLive: nextSpan >= fullSpan * 0.995
  };
  clearMetricChartHover('resource');
  clearMetricChartHover('network');
  renderAllMetricCharts();
}

function setupMetricChartInteractions() {
  for (const kind of ['resource', 'network']) {
    const chart = $(`#${kind}-history-chart`);
    if (!chart) continue;
    chart.addEventListener('wheel', zoomMetricChart, { passive: false });
    chart.addEventListener('pointermove', (event) => handleMetricChartPointerMove(event, kind));
    chart.addEventListener('pointerleave', () => clearMetricChartHover(kind));
    chart.addEventListener('dblclick', () => resetMetricChartViewport());
    chart.addEventListener('keydown', (event) => {
      if (!['+', '=', '-', '0'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === '0') {
        resetMetricChartViewport();
        return;
      }
      const rect = chart.getBoundingClientRect();
      zoomMetricChart({
        currentTarget: chart,
        clientX: rect.left + rect.width / 2,
        deltaY: ['+', '='].includes(event.key) ? -1 : 1,
        preventDefault() {},
        stopPropagation() {}
      });
    });
  }
  $$('[data-metric-chart-reset]').forEach((button) =>
    button.addEventListener('click', () => resetMetricChartViewport()));
  if (!metricChartViewport.startAt || !metricChartViewport.endAt) resetMetricChartViewport(false);
  renderAllMetricCharts();
}

async function loadSystemMetricHistory(quiet = false) {
  if (systemMetricHistoryRequestInFlight) return false;
  systemMetricHistoryRequestInFlight = true;
  try {
    const data = await api('/api/system/metrics/history');
    if (!isMounted('dashboard')) return false;
    setMetricHistory(Array.isArray(data.items) ? data.items : []);
    resetMetricChartViewport();
    return true;
  } catch (error) {
    if (!quiet && state.user) toast(error.message);
    if (isMounted('dashboard')) {
      setMetricHistory([]);
      resetMetricChartViewport();
    }
    return false;
  } finally {
    systemMetricHistoryRequestInFlight = false;
  }
}

function renderSystemMetrics(data) {
  const cpu = data.cpu || {};
  const memory = data.memory || {};
  const disk = data.disk || {};
  const network = data.network || {};
  setGauge('cpu', cpu.usagePercent);
  setGauge('memory', memory.usagePercent);
  setGauge('disk-load', disk.loadPercent);
  setGauge('disk-use', disk.usagePercent);
  $('#gauge-cpu-detail').textContent = `Load avg ${Number(cpu.load1 || 0).toFixed(1)} / ${Number(cpu.load5 || 0).toFixed(1)} / ${Number(cpu.load15 || 0).toFixed(1)}`;
  $('#gauge-memory-detail').textContent = `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}`;
  $('#gauge-disk-load-detail').textContent = `Đọc ${formatRate(disk.readBytesPerSecond)} · Ghi ${formatRate(disk.writeBytesPerSecond)}`;
  $('#gauge-disk-use-detail').textContent = `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}`;
  $('#network-download-rate').textContent = formatRate(network.receivedBytesPerSecond);
  $('#network-upload-rate').textContent = formatRate(network.transmittedBytesPerSecond);
  $('#network-received-total').textContent = formatBytes(network.receivedBytes);
  $('#network-sent-total').textContent = formatBytes(network.transmittedBytes);
  $('#system-uptime').textContent = formatUptime(data.uptimeSeconds);

  const interfaces = Array.isArray(network.interfaces) ? [...network.interfaces].sort((left, right) => Number(Boolean(right.primary)) - Number(Boolean(left.primary)) || Number(right.state === 'up') - Number(left.state === 'up') || String(left.name).localeCompare(String(right.name))) : [];
  $('#network-interface-count').textContent = `${interfaces.length} interface`;
  const primaryInterfaces = interfaces.filter((item) => item.primary);
  $('#network-primary-summary').textContent = primaryInterfaces.map((item) => item.name).join(', ') || 'Không xác định';
  $('#network-health-summary').textContent = primaryInterfaces.some((item) => item.state === 'up') || (!primaryInterfaces.length && interfaces.some((item) => item.state === 'up')) ? 'Healthy' : 'Degraded';
  const visibleInterfaces = interfaces.slice(0, 8);
  $('#network-interfaces').innerHTML = visibleInterfaces.length ? `${visibleInterfaces.map((item) => `<span class="interface-chip ${item.state === 'up' ? 'is-up' : ''} ${item.primary ? 'is-primary' : ''}"><i></i>${escapeHtml(item.name)}${item.primary ? '<b>Chính</b>' : ''}<small>↓ ${escapeHtml(formatRate(item.receivedBytesPerSecond))} · ↑ ${escapeHtml(formatRate(item.transmittedBytesPerSecond))}</small></span>`).join('')}${interfaces.length > visibleInterfaces.length ? `<span class="interface-chip">+${interfaces.length - visibleInterfaces.length} interface khác</span>` : ''}` : '<span class="interface-chip">Không tìm thấy interface mạng</span>';

  const sampledAt = Number(data.sampledAt) || Date.now();
  mergeMetricSample({
    sampledAt,
    cpu: cpu.usagePercent,
    memory: memory.usagePercent,
    disk: disk.loadPercent,
    receivedRate: network.receivedBytesPerSecond,
    transmittedRate: network.transmittedBytesPerSecond
  });
  renderAllMetricCharts();

  const updatedAt = new Date(sampledAt);
  $('#metrics-updated-at').textContent = `Cập nhật ${new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(updatedAt)}`;
  const status = $('#metrics-live-status');
  status.classList.remove('stale');
  status.innerHTML = `<i></i> Trực tiếp · ${uiSettings.dashboardRefreshSeconds} giây`;
  $('#metrics-warning').classList.add('hidden');
  const cpuValue = percent(cpu.usagePercent);
  const memoryValue = percent(memory.usagePercent);
  const diskLoadValue = percent(disk.loadPercent);
  const diskUseValue = percent(disk.usagePercent);
  $('#dashboard-host-detail').textContent = `CPU ${cpuValue.toFixed(1)}% · RAM ${memoryValue.toFixed(1)}% · I/O ${diskLoadValue.toFixed(1)}%`;
  $('#metric-cpu').textContent = `${cpuValue.toFixed(1)}%`;
  const hostPeak = Math.max(cpuValue, memoryValue, diskLoadValue);
  $('#dashboard-host-card').classList.toggle('is-critical', hostPeak >= uiSettings.criticalThreshold);
  $('#dashboard-host-card').classList.toggle('is-warning', hostPeak >= uiSettings.warningThreshold && hostPeak < uiSettings.criticalThreshold);
  $('#dashboard-storage-card').classList.toggle('is-critical', diskUseValue >= uiSettings.criticalThreshold);
  $('#dashboard-storage-card').classList.toggle('is-warning', diskUseValue >= uiSettings.warningThreshold && diskUseValue < uiSettings.criticalThreshold);
  markWorkspaceUpdated(updatedAt);
  renderDashboardOperations();
}

async function loadSystemMetrics() {
  if (systemMetricsRequestInFlight) return;
  systemMetricsRequestInFlight = true;
  try {
    const data = await api('/api/system/metrics');
    if (!isMounted('dashboard')) return;
    if (!data.available) throw new Error('Máy chủ không cung cấp được dữ liệu tài nguyên hệ thống.');
    state.systemMetrics = data;
    monitorSystemNotifications(data);
    renderSystemMetrics(data);
  } catch (error) {
    if (isMounted('dashboard')) {
      monitorMetricsConnectionFailure(error.message);
      const warning = $('#metrics-warning');
      warning.textContent = error.message;
      warning.classList.remove('hidden');
    }
    throw error;
  } finally {
    systemMetricsRequestInFlight = false;
  }
}

const stackKeepSecretMarker = '__REMOTEE_KEEP_SECRET__';
const dockerViewStorageKey = 'remotee-docker-view';
let stackHealthFilter = 'all';

function setDockerView(view, persist = true) {
  const next = ['stacks', 'containers', 'images'].includes(view) ? view : 'stacks';
  state.dockerView = next;
  if (persist) localStorage.setItem(dockerViewStorageKey, next);
  $$('[data-docker-view]').forEach((button) => button.classList.toggle('is-active', button.dataset.dockerView === next));
  $('#docker-stacks-view')?.classList.toggle('hidden', next !== 'stacks');
  $('#docker-containers-view')?.classList.toggle('hidden', next !== 'containers');
  $('#docker-images-view')?.classList.toggle('hidden', next !== 'images');
}

function stackStateMeta(value) {
  const states = {
    running: { label: 'Đang chạy', className: 'is-running' },
    partial: { label: 'Chạy một phần', className: 'is-partial' },
    stopped: { label: 'Đã dừng', className: 'is-stopped' },
    'not-created': { label: 'Chưa deploy', className: 'is-idle' }
  };
  return states[value] || { label: 'Không xác định', className: 'is-idle' };
}

function stackActionButton(stack, action, label, tone = 'button-secondary') {
  return `<button class="button button-small ${tone}" type="button" data-stack-action="${action}" data-stack-id="${stack.id}">${label}</button>`;
}

function stackMatchesHealthFilter(stack) {
  if (stackHealthFilter === 'attention') return stack.state === 'partial' || stack.state === 'stopped' || stack.state === 'not-created' || stack.hasPendingVersion;
  if (stackHealthFilter === 'running') return stack.state === 'running';
  if (stackHealthFilter === 'stopped') return stack.state === 'stopped' || stack.state === 'not-created';
  if (stackHealthFilter === 'pending') return Boolean(stack.hasPendingVersion);
  return true;
}

function setStackHealthFilter(filter) {
  stackHealthFilter = ['all', 'attention', 'running', 'stopped', 'pending'].includes(filter) ? filter : 'all';
  $$('[data-stack-filter]').forEach((button) => button.classList.toggle('is-active', button.dataset.stackFilter === stackHealthFilter));
  renderStacks();
}

function renderStacks() {
  const grid = $('#stacks-grid');
  if (!grid || !isMounted('containers')) return;
  const query = ($('#stack-search')?.value || '').trim().toLowerCase();
  const stacks = state.stacks.filter((stack) => stackMatchesHealthFilter(stack)
    && [stack.name, stack.key, stack.description].some((value) => String(value || '').toLowerCase().includes(query)));
  const canOperate = state.stackPermissions?.canOperate && !state.stackPermissions?.readOnly && state.stackPermissions?.composeAvailable;
  $('#add-stack-button')?.classList.toggle('hidden', !canOperate);
  $('#stack-count').textContent = state.stacks.length;
  $('#stack-running-count').textContent = state.stacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length;
  $('#stack-service-count').textContent = state.stacks.reduce((total, stack) => total + (Number(stack.serviceCount) || 0), 0);
  const filterSummary = $('#stack-filter-summary');
  if (filterSummary) filterSummary.textContent = query || stackHealthFilter !== 'all'
    ? `${stacks.length} / ${state.stacks.length} application`
    : `${state.stacks.length} application được quản lý`;
  grid.innerHTML = stacks.length ? stacks.map((stack) => {
    const status = stackStateMeta(stack.state);
    const pending = stack.hasPendingVersion ? '<span class="stack-pending-version">Pending deploy</span>' : '';
    let actions = `<button class="button button-small button-primary" type="button" data-stack-open="${stack.id}">Open</button>`;
    if (canOperate) {
      if (stack.state === 'running' || stack.state === 'partial') {
        actions = `${stackActionButton(stack, 'restart', 'Restart')}${actions}`;
      } else {
        actions = `${stackActionButton(stack, 'start', 'Start', 'button-primary')}<button class="button button-small button-secondary" type="button" data-stack-open="${stack.id}">Open</button>`;
      }
    }
    const rowClass = stack.state === 'partial' ? 'is-critical' : stack.state !== 'running' || stack.hasPendingVersion ? 'is-attention' : '';
    return `<article class="stack-operation-row ${rowClass}">
      <div class="stack-operation-identity"><span class="stack-operation-icon" aria-hidden="true">▦</span><div class="stack-operation-copy"><strong>${escapeHtml(stack.name)}</strong><small>${escapeHtml(stack.key)}</small><p>${escapeHtml(stack.description || 'Chưa có mô tả cho application này.')}</p></div></div>
      <div class="stack-operation-cell"><span class="stack-runtime-pill ${status.className}"><i></i>${status.label}</span><small>${Number(stack.containerCount) || 0} container</small></div>
      <div class="stack-operation-cell"><strong>${Number(stack.runningCount) || 0}/${Number(stack.serviceCount) || 0}</strong><small>service running</small></div>
      <div class="stack-operation-version"><strong>v${Number(stack.version) || 0}</strong>${pending}</div>
      <div class="stack-operation-cell"><strong>${escapeHtml(dateTime(stack.updatedAt))}</strong><small>Last updated</small></div>
      <div class="stack-operation-actions">${actions}</div>
    </article>`;
  }).join('') : `<div class="stack-empty"><span>▦</span><strong>${query || stackHealthFilter !== 'all' ? 'Không tìm thấy application phù hợp' : 'Chưa có ứng dụng Compose nào'}</strong><p>${query || stackHealthFilter !== 'all' ? 'Thử thay đổi bộ lọc hoặc từ khoá.' : canOperate ? 'Tạo stack bằng compose.yaml hoặc import project đang chạy.' : 'Tài khoản hiện tại chỉ có quyền xem.'}</p></div>`;

  const discoveredSection = $('#discovered-stacks-section');
  const discoveredGrid = $('#discovered-stacks-grid');
  const discoveredCount = $('#discovered-stack-count');
  discoveredSection?.classList.toggle('hidden', !state.discoveredStacks.length);
  if (discoveredCount) discoveredCount.textContent = `${state.discoveredStacks.length} project`;
  if (discoveredGrid) discoveredGrid.innerHTML = state.discoveredStacks.map((stack) => {
    const status = stackStateMeta(stack.state);
    const description = stack.description || 'Project được Docker Compose phát hiện từ label của container đang chạy.';
    const importable = stack.importable !== false;
    const importError = stack.importError ? `<p class="discovered-stack-error">${escapeHtml(stack.importError)}</p>` : '';
    return `<article class="discovered-stack-row">
      <div class="discovered-stack-identity">
        <span class="discovered-stack-icon" aria-hidden="true">⌁</span>
        <div><div class="discovered-stack-title"><h4>${escapeHtml(stack.name)}</h4><span class="stack-runtime-pill ${status.className}"><i></i>${status.label}</span></div><code>${escapeHtml(stack.key)}</code><p>${escapeHtml(description)}</p>${importError}</div>
      </div>
      <div class="discovered-stack-metrics" aria-label="Thông tin project">
        <div><strong>${Number(stack.runningCount) || 0}</strong><small>đang chạy</small></div>
        <div><strong>${Number(stack.serviceCount) || 0}</strong><small>service</small></div>
        <div><strong>${Number(stack.containerCount) || 0}</strong><small>container</small></div>
      </div>
      <div class="discovered-stack-actions">${canOperate && importable ? `<button class="button button-primary button-small" type="button" data-stack-import-project="${escapeHtml(stack.key)}">Quản lý application</button>` : canOperate ? '<span class="muted">Không đọc được compose.yaml</span>' : '<span class="muted">Chỉ xem</span>'}</div>
    </article>`;
  }).join('');
}

async function loadStacks() {
  const data = await api('/api/docker/stacks');
  if (!isMounted('containers')) return;
  state.stacks = data.items || [];
  state.discoveredStacks = data.discovered || [];
  state.stackPermissions = { canOperate: data.canOperate, readOnly: data.readOnly, composeAvailable: data.composeAvailable };
  const canOperate = data.canOperate && !data.readOnly;
  $('#container-mode').textContent = data.readOnly ? 'Chế độ chỉ đọc' : canOperate ? 'Có thể vận hành' : 'Chỉ xem';
  const warning = $('#compose-warning');
  if (!data.composeAvailable) {
    warning.textContent = data.composeError || 'Docker Compose CLI chưa sẵn sàng trên máy chủ.';
    warning.classList.remove('hidden');
  } else warning.classList.add('hidden');
  setDockerView(localStorage.getItem(dockerViewStorageKey) || state.dockerView, false);
  renderStacks();
}

async function importDiscoveredStack(key, button = null) {
  const stack = state.discoveredStacks.find((item) => item.key === key);
  const name = stack?.name || key;
  if (!await confirmAction({ title: 'Nhập ứng dụng Compose', message: `Đưa “${name}” vào danh sách ứng dụng được quản lý?`, detail: 'Remotee sẽ đọc cấu hình Compose hiện tại và không restart ứng dụng trong lúc nhập.', confirmText: 'Nhập ứng dụng', tone: 'info' })) return;
  const originalLabel = button?.textContent || '';
  if (button) {
    button.disabled = true;
    button.textContent = 'Đang đọc cấu hình…';
  }
  try {
    const data = await api('/api/docker/stacks/import', {
      method: 'POST',
      body: JSON.stringify({ key })
    });
    toast(data.message || 'Đã nhập ứng dụng vào Remotee.', 'success');
    await Promise.all([loadStacks(), loadContainers(), loadImages()]);
    if (data.id) await openStackDetail(Number(data.id));
  } catch (error) {
    toast(error.message);
    if (stack) stack.importError = error.message;
    renderStacks();
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = originalLabel || 'Quản lý ứng dụng';
    }
  }
}

function defaultStackCompose() {
  return `services:\n  web:\n    image: nginx:alpine\n    restart: unless-stopped\n    ports:\n      - "\${APP_PORT:-8080}:80"\n    networks:\n      - app_network\n\nnetworks:\n  app_network:\n    driver: bridge\n`;
}

function parseStackEnvironment(value) {
  const output = {};
  String(value || '').split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;
    const separator = line.indexOf('=');
    if (separator < 1) throw new Error(`Environment dòng ${index + 1} phải có dạng TEN=gia_tri.`);
    const name = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Tên environment “${name}” không hợp lệ.`);
    if (Object.prototype.hasOwnProperty.call(output, name)) throw new Error(`Environment “${name}” bị khai báo nhiều lần.`);
    output[name] = line.slice(separator + 1);
  });
  return output;
}

function formatStackEnvironment(environment) {
  return Object.entries(environment || {}).sort(([left], [right]) => left.localeCompare(right)).map(([name, value]) => `${name}=${value}`).join('\n');
}

function randomStackSecret(length = 24) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => alphabet[value % alphabet.length]).join('');
}

function addStackSecretRow(name = '', value = '', existing = false) {
  const list = $('#stack-secret-list');
  if (!list) return;
  const row = document.createElement('div');
  row.className = 'stack-secret-row';
  row.dataset.existing = existing ? 'true' : 'false';
  row.innerHTML = `<input class="stack-secret-name" maxlength="128" placeholder="secret_name" value="${escapeHtml(name)}" ${existing ? 'readonly' : ''} /><input class="stack-secret-value" type="password" maxlength="65536" placeholder="${existing ? 'Để trống để giữ nguyên giá trị' : 'Nhập giá trị secret'}" value="${escapeHtml(value)}" autocomplete="new-password" /><button class="icon-button" type="button" data-stack-remove-secret aria-label="Xoá secret">×</button>`;
  list.append(row);
}

function collectStackSecrets() {
  const output = {};
  $$('#stack-secret-list .stack-secret-row').forEach((row, index) => {
    const name = row.querySelector('.stack-secret-name').value.trim();
    const value = row.querySelector('.stack-secret-value').value;
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name)) throw new Error(`Tên secret dòng ${index + 1} không hợp lệ.`);
    if (Object.prototype.hasOwnProperty.call(output, name)) throw new Error(`Secret “${name}” bị trùng.`);
    if (!value && row.dataset.existing !== 'true') throw new Error(`Secret “${name}” chưa có giá trị.`);
    output[name] = value || stackKeepSecretMarker;
  });
  return output;
}

function ensureStackSecret(name, suggestedValue) {
  const existing = $$('#stack-secret-list .stack-secret-row').find((row) => row.querySelector('.stack-secret-name').value.trim() === name);
  if (!existing) addStackSecretRow(name, suggestedValue, false);
}

function setStackEditorMode(mode) {
  const next = mode === 'builder' ? 'builder' : 'compose';
  $$('[data-stack-editor-mode]').forEach((button) => button.classList.toggle('is-active', button.dataset.stackEditorMode === next));
  $('#stack-compose-editor').classList.toggle('hidden', next !== 'compose');
  $('#stack-builder').classList.toggle('hidden', next !== 'builder');
}

async function openStackEditor(stackId = null, discoveredKey = '') {
  const editing = Boolean(stackId);
  let detail = null;
  if (editing) {
    try { detail = await api(`/api/docker/stacks/${stackId}`); }
    catch (error) { toast(error.message); return; }
  }
  $('#stack-editor-form').reset();
  $('#stack-editor-id').value = editing ? String(stackId) : '';
  $('#stack-editor-title').textContent = editing ? `Chỉnh sửa ${detail.name}` : 'Tạo ứng dụng / Stack';
  $('#stack-editor-subtitle').textContent = editing ? `Mỗi lần lưu tạo một phiên bản mới cho project ${detail.key}.` : 'Import compose.yaml hoặc tạo nhanh bằng thư viện service.';
  $('#stack-name').value = editing ? detail.name : discoveredKey || '';
  $('#stack-key').value = editing ? detail.key : discoveredKey;
  $('#stack-key').disabled = editing;
  $('#stack-description').value = editing ? detail.description || '' : '';
  $('#stack-compose-yaml').value = editing ? detail.composeYaml : defaultStackCompose();
  $('#stack-environment').value = editing ? formatStackEnvironment(detail.environment) : 'APP_PORT=8080';
  $('#stack-version-note').value = '';
  $('#stack-deploy-now').checked = true;
  $('#stack-secret-list').innerHTML = '';
  (editing ? detail.secretNames || [] : []).forEach((name) => addStackSecretRow(name, '', true));
  $$('[data-stack-template]').forEach((input) => { input.checked = false; });
  setStackEditorMode('compose');
  $('#save-stack-button').textContent = editing ? 'Lưu phiên bản và deploy' : 'Tạo stack và deploy';
  $('#stack-editor-modal').classList.remove('hidden');
  setTimeout(() => $('#stack-name').focus(), 20);
}

function closeStackEditor() { $('#stack-editor-modal').classList.add('hidden'); }
function closeStackDetail() { $('#stack-detail-modal').classList.add('hidden'); document.body.classList.remove('stack-detail-open'); state.stackDetail = null; }

async function saveStack(event) {
  event.preventDefault();
  const id = Number($('#stack-editor-id').value) || 0;
  const editing = id > 0;
  const button = $('#save-stack-button');
  button.disabled = true;
  button.textContent = editing ? 'Đang lưu phiên bản…' : 'Đang tạo stack…';
  try {
    const payload = {
      name: $('#stack-name').value.trim(),
      description: $('#stack-description').value.trim(),
      composeYaml: $('#stack-compose-yaml').value,
      environment: parseStackEnvironment($('#stack-environment').value),
      secrets: collectStackSecrets(),
      note: $('#stack-version-note').value.trim(),
      deploy: $('#stack-deploy-now').checked
    };
    if (!editing) payload.key = $('#stack-key').value.trim().toLowerCase();
    const data = await api(editing ? `/api/docker/stacks/${id}` : '/api/docker/stacks', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    closeStackEditor();
    toast(data.message || 'Đã lưu Docker stack.', 'success');
    await Promise.all([loadStacks(), loadContainers(), loadImages()]);
    if (editing && !$('#stack-detail-modal').classList.contains('hidden')) await openStackDetail(id);
  } catch (error) { toast(error.message); }
  finally {
    button.disabled = false;
    button.textContent = editing ? 'Lưu phiên bản và deploy' : 'Tạo stack và deploy';
  }
}

function stackServiceRuntime(detail) {
  const runtime = new Map((detail.services || []).map((service) => [service.Service || service.service || service.Name || service.name, service]));
  const configured = detail.config?.services || {};
  return Object.entries(configured).map(([name, config]) => ({ name, config, runtime: runtime.get(name) || null }));
}

function renderStackTopology(config = {}) {
  const svg = $('#stack-topology-svg');
  if (!svg) return;
  const services = Object.entries(config.services || {});
  const networks = Object.keys(config.networks || {});
  const volumes = Object.keys(config.volumes || {});
  if (!services.length) { svg.setAttribute('viewBox', '0 0 700 180'); svg.innerHTML = '<text x="350" y="90" text-anchor="middle" class="stack-topology-empty">Không có dữ liệu topology.</text>'; return; }
  const serviceX = 55;
  const resourceX = 610;
  const serviceGap = 105;
  const resourceGap = 82;
  const height = Math.max(240, services.length * serviceGap + 45, (networks.length + volumes.length) * resourceGap + 45);
  const servicePositions = new Map(services.map(([name], index) => [name, { x: serviceX, y: 30 + index * serviceGap }]));
  const resourcePositions = new Map();
  let resourceIndex = 0;
  networks.forEach((name) => resourcePositions.set(`network:${name}`, { x: resourceX, y: 30 + resourceIndex++ * resourceGap, type: 'network' }));
  volumes.forEach((name) => resourcePositions.set(`volume:${name}`, { x: resourceX, y: 30 + resourceIndex++ * resourceGap, type: 'volume' }));
  const edges = [];
  services.forEach(([name, service]) => {
    const from = servicePositions.get(name);
    const dependencies = Array.isArray(service.depends_on) ? service.depends_on : Object.keys(service.depends_on || {});
    dependencies.forEach((dependency) => {
      const target = servicePositions.get(dependency);
      if (target) edges.push(`<path class="stack-topology-edge dependency" d="M ${from.x + 210} ${from.y + 30} C 350 ${from.y + 30}, 350 ${target.y + 30}, ${target.x + 210} ${target.y + 30}" marker-end="url(#stack-arrow)" />`);
    });
    const serviceNetworks = Array.isArray(service.networks) ? service.networks : Object.keys(service.networks || {});
    serviceNetworks.forEach((network) => {
      const target = resourcePositions.get(`network:${network}`);
      if (target) edges.push(`<path class="stack-topology-edge network" d="M ${from.x + 210} ${from.y + 30} C 390 ${from.y + 30}, 460 ${target.y + 27}, ${target.x} ${target.y + 27}" />`);
    });
    (service.volumes || []).forEach((volume) => {
      const source = typeof volume === 'string' ? volume.split(':')[0] : volume.source;
      const target = resourcePositions.get(`volume:${source}`);
      if (target) edges.push(`<path class="stack-topology-edge volume" d="M ${from.x + 210} ${from.y + 30} C 390 ${from.y + 30}, 460 ${target.y + 27}, ${target.x} ${target.y + 27}" />`);
    });
  });
  const serviceNodes = services.map(([name, service]) => {
    const position = servicePositions.get(name);
    const image = service.image || (service.build ? 'build context' : 'không khai báo image');
    return `<g class="stack-topology-node service" transform="translate(${position.x} ${position.y})"><rect width="210" height="62" rx="12"></rect><text x="16" y="25" class="title">${escapeHtml(name)}</text><text x="16" y="45" class="subtitle">${escapeHtml(String(image).slice(0, 31))}</text></g>`;
  }).join('');
  const resourceNodes = [...resourcePositions.entries()].map(([key, position]) => {
    const name = key.slice(key.indexOf(':') + 1);
    return `<g class="stack-topology-node ${position.type}" transform="translate(${position.x} ${position.y})"><rect width="220" height="54" rx="12"></rect><text x="16" y="23" class="title">${position.type === 'network' ? 'Network' : 'Volume'} · ${escapeHtml(name)}</text><text x="16" y="41" class="subtitle">${position.type === 'network' ? 'Kết nối service' : 'Dữ liệu bền vững'}</text></g>`;
  }).join('');
  svg.setAttribute('viewBox', `0 0 900 ${height}`);
  svg.innerHTML = `<defs><marker id="stack-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"></path></marker></defs>${edges.join('')}${serviceNodes}${resourceNodes}`;
}

function stackDetailAction(id, action, label, tone = 'button-secondary') {
  return `<button class="button ${tone}" type="button" data-stack-action="${action}" data-stack-id="${id}">${label}</button>`;
}

function renderStackDetail(detail) {
  state.stackDetail = detail;
  $('#stack-detail-title').textContent = detail.name;
  $('#stack-detail-subtitle').textContent = `${detail.key} · phiên bản v${detail.version}${detail.hasPendingVersion ? ' · chưa deploy phiên bản hiện tại' : ''}`;
  const canOperate = state.stackPermissions?.canOperate && !state.stackPermissions?.readOnly;
  const runtimeStates = (detail.services || []).map((item) => String(item.State || item.state || '').toLowerCase());
  const hasRunningService = runtimeStates.includes('running');
  if (canOperate) {
    const primaryAction = detail.hasPendingVersion
      ? stackDetailAction(detail.id, 'redeploy', 'Deploy pending version', 'button-primary')
      : hasRunningService
        ? stackDetailAction(detail.id, 'restart', 'Restart application', 'button-primary')
        : stackDetailAction(detail.id, 'start', 'Start application', 'button-primary');
    const stopAction = hasRunningService ? stackDetailAction(detail.id, 'stop', 'Stop', 'button-danger') : '';
    $('#stack-detail-actions').innerHTML = `${primaryAction}<button class="button button-secondary" type="button" data-stack-detail-tab="logs">View logs</button><button class="button button-secondary" type="button" data-stack-edit="${detail.id}">Edit configuration</button>${stackDetailAction(detail.id, 'rebuild', 'Rebuild')}${stopAction}`;
  } else {
    $('#stack-detail-actions').innerHTML = '<span class="muted">Tài khoản hiện tại chỉ có quyền xem application.</span>';
  }
  $('#stack-delete-button').classList.toggle('hidden', !canOperate);
  $('#stack-delete-button').dataset.stackId = detail.id;

  const services = stackServiceRuntime(detail);
  const running = services.filter((item) => String(item.runtime?.State || '').toLowerCase() === 'running').length;
  $('#stack-service-summary').innerHTML = `<div><strong>${services.length}</strong><small>service</small></div><div><strong>${running}</strong><small>đang chạy</small></div><div><strong>${Object.keys(detail.config?.networks || {}).length}</strong><small>network</small></div><div><strong>${Object.keys(detail.config?.volumes || {}).length}</strong><small>volume</small></div>`;
  $('#stack-services-table').innerHTML = services.length ? services.map(({ name, config, runtime }) => {
    const stateValue = runtime?.State || 'not-created';
    const health = runtime?.Health || (runtime?.Status?.match(/\(([^)]+)\)/)?.[1] || '–');
    const ports = runtime?.Ports || (config.ports || []).map((port) => typeof port === 'string' ? port : `${port.published || ''}:${port.target || ''}/${port.protocol || 'tcp'}`).join(', ') || '–';
    return `<tr><td><span class="table-primary">${escapeHtml(name)}</span></td><td><span class="table-secondary">${escapeHtml(runtime?.Name || runtime?.Names || 'Chưa tạo')}</span></td><td>${escapeHtml(runtime?.Image || config.image || (config.build ? 'Build từ source' : '–'))}</td><td>${statePill(stateValue)}</td><td>${escapeHtml(health)}</td><td class="table-secondary">${escapeHtml(ports)}</td></tr>`;
  }).join('') : '<tr><td colspan="6" class="empty-state">Compose không khai báo service.</td></tr>';

  const environmentCount = Object.keys(detail.environment || {}).length;
  const secretCount = (detail.secretNames || []).length;
  $('#stack-config-summary').innerHTML = `<article><strong>v${detail.version}</strong><small>Phiên bản hiện tại</small></article><article><strong>${environmentCount}</strong><small>Environment</small></article><article><strong>${secretCount}</strong><small>Secrets mã hoá</small></article><article><strong>${escapeHtml(detail.createdBy || '–')}</strong><small>Người tạo</small></article>`;
  $('#stack-compose-preview').textContent = detail.composeYaml || '';
  $('#stack-version-list').innerHTML = (detail.versions || []).map((version) => `<article class="stack-version-item ${version.current ? 'is-current' : ''}"><div class="stack-version-number">v${version.number}</div><div class="stack-version-copy"><div><strong>${escapeHtml(version.note || `Phiên bản ${version.number}`)}</strong>${version.current ? '<span>Hiện tại</span>' : ''}${version.deployed ? '<span class="is-deployed">Đang deploy</span>' : ''}</div><small>${escapeHtml(version.createdBy)} · ${escapeHtml(dateTime(version.createdAt))}</small></div>${canOperate && !version.current ? `<button class="button button-secondary button-small" type="button" data-stack-rollback="${version.id}" data-stack-id="${detail.id}">Rollback</button>` : ''}</article>`).join('') || '<div class="stack-empty">Chưa có lịch sử phiên bản.</div>';
  renderStackTopology(detail.config || {});
}

async function openStackDetail(id) {
  $('#stack-detail-modal').classList.remove('hidden');
  document.body.classList.add('stack-detail-open');
  $('#stack-detail-loading').classList.remove('hidden');
  $('#stack-detail-content').classList.add('hidden');
  $('#stack-detail-title').textContent = 'Docker stack';
  $('#stack-detail-subtitle').textContent = 'Đang tải cấu hình…';
  try {
    const detail = await api(`/api/docker/stacks/${id}`);
    renderStackDetail(detail);
    $('#stack-detail-loading').classList.add('hidden');
    $('#stack-detail-content').classList.remove('hidden');
    selectStackDetailTab('overview');
  } catch (error) {
    closeStackDetail();
    toast(error.message);
  }
}

function selectStackDetailTab(tab) {
  const next = ['overview', 'logs', 'topology', 'config', 'versions'].includes(tab) ? tab : 'overview';
  $$('[data-stack-detail-tab]').forEach((button) => button.classList.toggle('is-active', button.dataset.stackDetailTab === next));
  ['overview', 'logs', 'topology', 'config', 'versions'].forEach((name) => $(`#stack-detail-${name}`)?.classList.toggle('hidden', name !== next));
  if (next === 'logs' && state.stackDetail && $('#stack-log-output').textContent.includes('Chọn “Làm mới”')) loadStackLogs();
}

async function loadStackLogs() {
  if (!state.stackDetail) return;
  const button = $('#stack-refresh-logs');
  button.disabled = true;
  $('#stack-log-status').textContent = 'Đang đọc log…';
  try {
    const data = await api(`/api/docker/stacks/${state.stackDetail.id}/logs?tail=${encodeURIComponent($('#stack-log-tail').value)}`);
    $('#stack-log-output').textContent = data.logs || 'Stack chưa phát sinh log.';
    $('#stack-log-output').scrollTop = $('#stack-log-output').scrollHeight;
    $('#stack-log-status').textContent = `Đã tải ${data.tail} dòng gần nhất`;
  } catch (error) { $('#stack-log-status').textContent = 'Không thể tải log'; toast(error.message); }
  finally { button.disabled = false; }
}

async function operateStack(id, action) {
  const stack = state.stacks.find((item) => Number(item.id) === Number(id)) || state.stackDetail;
  const name = stack?.name || `stack #${id}`;
  const confirmations = { stop: `Dừng toàn bộ service của “${name}”?`, down: `Down toàn bộ stack “${name}”?`, rebuild: `Rebuild và recreate “${name}”?`, redeploy: `Pull image mới và redeploy toàn bộ “${name}”?` };
  if (confirmations[action] && !await confirmAction({ title: 'Xác nhận thao tác Docker', message: confirmations[action], detail: action === 'down' ? 'Containers và network của stack sẽ được dừng và gỡ.' : '', confirmText: action === 'stop' ? 'Dừng stack' : action === 'down' ? 'Down stack' : action === 'rebuild' ? 'Rebuild' : 'Redeploy', tone: action === 'down' ? 'danger' : 'warning' })) return;
  try {
    const data = await api(`/api/docker/stacks/${id}/actions/${action}`, { method: 'POST' });
    toast(data.message || `Đã ${action} stack.`, 'success');
    await Promise.all([loadStacks(), loadContainers(), loadImages()]);
    if (state.stackDetail && Number(state.stackDetail.id) === Number(id)) await openStackDetail(id);
  } catch (error) { toast(error.message); }
}

async function rollbackStack(stackId, versionId) {
  if (!await confirmAction({ title: 'Rollback phiên bản', message: 'Rollback về phiên bản này và deploy ngay?', detail: 'Phiên bản hiện tại vẫn được giữ trong lịch sử để có thể khôi phục lại.', confirmText: 'Rollback và deploy', tone: 'warning' })) return;
  try {
    const data = await api(`/api/docker/stacks/${stackId}/versions/${versionId}/rollback`, { method: 'POST', body: JSON.stringify({ deploy: true }) });
    toast(data.message, 'success');
    await Promise.all([loadStacks(), loadContainers(), loadImages()]);
    await openStackDetail(stackId);
  } catch (error) { toast(error.message); }
}

async function deleteStack(id) {
  const name = state.stackDetail?.name || `stack #${id}`;
  if (!await confirmAction({ title: 'Xoá Docker stack', message: `Bạn có chắc muốn xoá stack “${name}”?`, detail: 'Containers và network sẽ được gỡ. Named volumes được giữ lại để tránh mất dữ liệu.', confirmText: 'Xoá stack', tone: 'danger' })) return;
  try {
    const data = await api(`/api/docker/stacks/${id}`, { method: 'DELETE' });
    closeStackDetail();
    toast(data.message, 'success');
    await Promise.all([loadStacks(), loadContainers(), loadImages()]);
  } catch (error) { toast(error.message); }
}

function generateStackFromWizard() {
  const selected = new Set($$('[data-stack-template]:checked').map((input) => input.value));
  if (!selected.size) { toast('Hãy chọn ít nhất một thành phần.'); return; }
  const pgPort = Number($('#stack-builder-postgres-port').value) || 5432;
  const pgAdminPort = Number($('#stack-builder-pgadmin-port').value) || 5050;
  const nginxPort = Number($('#stack-builder-nginx-port').value) || 8080;
  const nodePort = Number($('#stack-builder-node-port').value) || 3000;
  const sections = ['services:'];
  const volumes = new Set();
  const secrets = new Set();
  const environment = parseStackEnvironment($('#stack-environment').value);
  if (selected.has('postgres')) {
    sections.push(`  postgres:\n    image: postgres:17-alpine\n    restart: unless-stopped\n    environment:\n      POSTGRES_DB: \${POSTGRES_DB:-app}\n      POSTGRES_USER: \${POSTGRES_USER:-app}\n      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password\n    secrets:\n      - postgres_password\n    volumes:\n      - postgres_data:/var/lib/postgresql/data\n    ports:\n      - "\${POSTGRES_PORT:-${pgPort}}:5432"\n    healthcheck:\n      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]\n      interval: 10s\n      timeout: 5s\n      retries: 5\n    networks:\n      - app_network`);
    Object.assign(environment, { POSTGRES_DB: environment.POSTGRES_DB || 'app', POSTGRES_USER: environment.POSTGRES_USER || 'app', POSTGRES_PORT: String(pgPort) });
    volumes.add('postgres_data'); secrets.add('postgres_password'); ensureStackSecret('postgres_password', randomStackSecret());
  }
  if (selected.has('pgadmin')) {
    sections.push(`  pgadmin:\n    image: dpage/pgadmin4:latest\n    restart: unless-stopped\n    environment:\n      PGADMIN_DEFAULT_EMAIL: \${PGADMIN_EMAIL:-admin@example.com}\n      PGADMIN_DEFAULT_PASSWORD_FILE: /run/secrets/pgadmin_password\n    secrets:\n      - pgadmin_password\n    volumes:\n      - pgadmin_data:/var/lib/pgadmin\n    ports:\n      - "\${PGADMIN_PORT:-${pgAdminPort}}:80"${selected.has('postgres') ? '\n    depends_on:\n      postgres:\n        condition: service_healthy' : ''}\n    networks:\n      - app_network`);
    Object.assign(environment, { PGADMIN_EMAIL: environment.PGADMIN_EMAIL || 'admin@example.com', PGADMIN_PORT: String(pgAdminPort) });
    volumes.add('pgadmin_data'); secrets.add('pgadmin_password'); ensureStackSecret('pgadmin_password', randomStackSecret());
  }
  if (selected.has('redis')) {
    sections.push(`  redis:\n    image: redis:7-alpine\n    restart: unless-stopped\n    command: ["/bin/sh", "-c", "exec redis-server --appendonly yes --requirepass '$$(cat /run/secrets/redis_password)'"]\n    secrets:\n      - redis_password\n    volumes:\n      - redis_data:/data\n    healthcheck:\n      test: ["CMD-SHELL", "redis-cli -a '$$(cat /run/secrets/redis_password)' ping | grep PONG"]\n      interval: 10s\n      timeout: 5s\n      retries: 5\n    networks:\n      - app_network`);
    volumes.add('redis_data'); secrets.add('redis_password'); ensureStackSecret('redis_password', randomStackSecret());
  }
  if (selected.has('node')) {
    const dependencies = [];
    if (selected.has('postgres')) dependencies.push('      postgres:\n        condition: service_healthy');
    if (selected.has('redis')) dependencies.push('      redis:\n        condition: service_healthy');
    const nodeSecrets = [...secrets].map((name) => `      - ${name}`).join('\n');
    sections.push(`  node:\n    image: node:22-alpine\n    restart: unless-stopped\n    working_dir: /app\n    command: ["/bin/sh", "-c", "npm install && npm run start"]\n    environment:\n      NODE_ENV: \${NODE_ENV:-production}\n      PORT: 3000${selected.has('postgres') ? '\n      DATABASE_HOST: postgres' : ''}${selected.has('redis') ? '\n      REDIS_HOST: redis' : ''}\n    volumes:\n      - ./app:/app\n    ports:\n      - "\${NODE_PORT:-${nodePort}}:3000"${nodeSecrets ? `\n    secrets:\n${nodeSecrets}` : ''}${dependencies.length ? `\n    depends_on:\n${dependencies.join('\n')}` : ''}\n    networks:\n      - app_network`);
    Object.assign(environment, { NODE_ENV: environment.NODE_ENV || 'production', NODE_PORT: String(nodePort) });
  }
  if (selected.has('nginx')) {
    sections.push(`  nginx:\n    image: nginx:alpine\n    restart: unless-stopped\n    ports:\n      - "\${NGINX_PORT:-${nginxPort}}:80"\n    networks:\n      - app_network`);
    environment.NGINX_PORT = String(nginxPort);
  }
  sections.push('\nnetworks:\n  app_network:\n    driver: bridge');
  if (volumes.size) sections.push(`\nvolumes:\n${[...volumes].map((name) => `  ${name}:`).join('\n')}`);
  if (secrets.size) sections.push(`\nsecrets:\n${[...secrets].map((name) => `  ${name}:\n    file: ./secrets/${name}`).join('\n')}`);
  $('#stack-compose-yaml').value = sections.join('\n');
  $('#stack-environment').value = formatStackEnvironment(environment);
  setStackEditorMode('compose');
  toast('Đã sinh compose.yaml. Hãy kiểm tra lại port và environment trước khi lưu.', 'success');
}

async function importStackComposeFile(file) {
  if (!file) return;
  if (file.size > 1024 * 1024) { toast('compose.yaml phải nhỏ hơn 1 MB.'); return; }
  try {
    $('#stack-compose-yaml').value = await file.text();
    setStackEditorMode('compose');
    toast(`Đã import ${file.name}.`, 'success');
  } catch (error) { toast(`Không thể đọc file: ${error.message}`); }
}

function portText(ports) {
  if (!Array.isArray(ports) || !ports.length) return '–';
  return ports.slice(0, 3).map((port) => port.PublicPort ? `${port.IP || '0.0.0.0'}:${port.PublicPort} → ${port.PrivatePort}/${port.Type}` : `${port.PrivatePort}/${port.Type}`).join('<br>');
}

function statePill(value) {
  const lower = String(value).toLowerCase();
  const className = lower === 'running' ? 'state-running' : ['exited', 'dead'].includes(lower) ? 'state-exited' : ['created', 'paused'].includes(lower) ? 'state-created' : 'state-other';
  return `<span class="state-pill ${className}">${escapeHtml(value)}</span>`;
}

function actionButton(id, action, label, tone = 'button-secondary') {
  return `<button class="button button-small ${tone}" data-container-action="${action}" data-container-id="${escapeHtml(id)}">${label}</button>`;
}

function imageActionButton(id, action, label, tone = 'button-secondary') {
  return `<button class="button button-small ${tone}" data-image-action="${action}" data-image-id="${escapeHtml(id)}">${label}</button>`;
}

function renderContainers() {
  const searchInput = $('#container-search');
  if (!searchInput || !isMounted('containers')) return;
  const query = searchInput.value.trim().toLowerCase();
  const containers = state.containers.filter((container) => [container.name, container.image, container.shortId, container.stackProject, container.stackService].some((value) => String(value || '').toLowerCase().includes(query)));
  const canOperate = state.containerPermissions?.canOperate && !state.containerPermissions?.readOnly;
  $('#container-count').textContent = query ? `${containers.length} / ${state.containers.length}` : state.containers.length;
  $('#add-container-button').classList.toggle('hidden', !canOperate);
  $('#containers-table').innerHTML = containers.length ? containers.map((container) => {
    let actions = '<span class="muted">Chỉ xem</span>';
    if (canOperate) {
      actions = '<div class="action-group">';
      if (container.state !== 'running') actions += actionButton(container.id, 'start', 'Khởi động');
      if (container.state === 'running') actions += actionButton(container.id, 'stop', 'Dừng', 'button-danger');
      actions += actionButton(container.id, 'restart', 'Khởi động lại');
      actions += actionButton(container.id, 'remove', 'Xoá', 'button-danger');
      actions += '</div>';
    }
    const application = container.stackProject
      ? `<button class="stack-container-link" type="button" data-stack-project-open="${escapeHtml(container.stackProject)}"><strong>${escapeHtml(container.stackProject)}</strong><small>${escapeHtml(container.stackService || 'service')}</small></button>`
      : '<span class="muted">Độc lập</span>';
    return `<tr><td><span class="table-primary">${escapeHtml(container.name)}</span><span class="table-secondary">${escapeHtml(container.shortId)}</span></td><td>${application}</td><td>${escapeHtml(container.image)}</td><td>${statePill(container.state)}</td><td class="table-secondary">${portText(container.ports)}</td><td>${escapeHtml(container.status)}</td><td class="actions">${actions}</td></tr>`;
  }).join('') : `<tr><td colspan="7" class="empty-state">${query ? 'Không tìm thấy container phù hợp.' : 'Không có container nào.'}</td></tr>`;
}

async function loadContainers() {
  const data = await api('/api/docker/containers');
  if (!isMounted('containers')) return;
  state.containers = data.items || [];
  state.containerPermissions = { canOperate: data.canOperate, readOnly: data.readOnly };
  const canOperate = data.canOperate && !data.readOnly;
  $('#container-mode').textContent = data.readOnly ? 'Chế độ chỉ đọc' : canOperate ? 'Có thể vận hành' : 'Chỉ xem';
  renderContainers();
}

function imageTags(image) {
  return Array.isArray(image?.tags) ? image.tags.filter(Boolean) : [];
}

function imageLabel(image) {
  return imageTags(image)[0] || 'Image không có tag';
}

function imageUsagePill(containers) {
  const count = Number(containers) || 0;
  return count > 0
    ? `<span class="state-pill state-running">Đang được sử dụng</span>`
    : '<span class="state-pill state-other">Chưa sử dụng</span>';
}

function renderImages() {
  const searchInput = $('#image-search');
  if (!searchInput || !isMounted('containers')) return;
  const query = searchInput.value.trim().toLowerCase();
  const images = state.images.filter((image) => [image.id, image.shortId, ...imageTags(image)].some((value) => String(value || '').toLowerCase().includes(query)));
  const canOperate = state.imagePermissions?.canOperate && !state.imagePermissions?.readOnly;
  $('#image-count').textContent = query ? `${images.length} / ${state.images.length}` : state.images.length;
  $('#add-image-button').classList.toggle('hidden', !canOperate);
  $('#images-table').innerHTML = images.length ? images.map((image) => {
    const tags = imageTags(image);
    const tagDetail = tags.length > 1 ? `+${tags.length - 1} tag khác` : image.shortId || '–';
    const actions = canOperate
      ? `<div class="action-group">${imageActionButton(image.id, 'tag', 'Sửa tag')}${imageActionButton(image.id, 'remove', 'Xoá', 'button-danger')}</div>`
      : '<span class="muted">Chỉ xem</span>';
    const usageCount = Number(image.containers) || 0;
    return `<tr><td><span class="table-primary">${escapeHtml(imageLabel(image))}</span><span class="table-secondary">${escapeHtml(tagDetail)}</span></td><td class="table-secondary image-id">${escapeHtml(image.shortId || image.id || '–')}</td><td>${escapeHtml(formatBytes(image.size))}</td><td>${usageCount}</td><td>${imageUsagePill(usageCount)}</td><td class="actions">${actions}</td></tr>`;
  }).join('') : `<tr><td colspan="6" class="empty-state">${query ? 'Không tìm thấy image phù hợp.' : 'Chưa có image nào.'}</td></tr>`;
}

async function loadImages() {
  const data = await api('/api/docker/images');
  if (!isMounted('containers')) return;
  state.images = data.items || [];
  state.imagePermissions = { canOperate: data.canOperate, readOnly: data.readOnly };
  renderImages();
}

async function operateContainer(id, action) {
  const name = state.containers.find((container) => container.id === id)?.name || id.slice(0, 12);
  if (action === 'remove' && !await confirmAction({ title: 'Xoá container', message: `Bạn có chắc muốn xoá container “${name}”?`, detail: 'Thao tác này không thể hoàn tác.', confirmText: 'Xoá container', tone: 'danger' })) return;
  try {
    await api(`/api/docker/containers/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
    toast(`Đã ${action} container ${name}.`, 'success');
    await loadContainers();
  } catch (error) { toast(error.message); }
}

function availableContainerImages() {
  return [...new Set(state.images.flatMap((image) => imageTags(image)))].sort((left, right) => left.localeCompare(right));
}

function parseContainerEnvironment(value) {
  return String(value || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((variable, index) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*=.*$/.test(variable)) throw new Error(`Biến môi trường dòng ${index + 1} phải có dạng TEN=gia_tri.`);
    return variable;
  });
}

function parseContainerPorts(value) {
  const usedBindings = new Set();
  return String(value || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((mapping, index) => {
    const match = mapping.match(/^(\d{1,5}):(\d{1,5})(?:\/(tcp|udp))?$/i);
    if (!match) throw new Error(`Port dòng ${index + 1} phải có dạng port_host:port_container/tcp.`);
    const hostPort = Number(match[1]);
    const containerPort = Number(match[2]);
    const protocol = (match[3] || 'tcp').toLowerCase();
    if (hostPort < 1 || hostPort > 65535 || containerPort < 1 || containerPort > 65535) throw new Error(`Port dòng ${index + 1} phải nằm trong khoảng 1-65535.`);
    const bindingKey = `${hostPort}/${protocol}`;
    if (usedBindings.has(bindingKey)) throw new Error(`Port host ${bindingKey} đang được khai báo nhiều lần.`);
    usedBindings.add(bindingKey);
    return { hostPort, containerPort, protocol };
  });
}

function openContainerModal() {
  const form = $('#container-form');
  form.reset();
  const images = availableContainerImages();
  $('#container-image-options').innerHTML = images.map((reference) => `<option value="${escapeHtml(reference)}"></option>`).join('');
  $('#container-image').value = images[0] || '';
  $('#container-modal').classList.remove('hidden');
  setTimeout(() => $('#container-name').focus(), 20);
}

function closeContainerModal() { $('#container-modal').classList.add('hidden'); }

async function saveContainer(event) {
  event.preventDefault();
  const button = $('#save-container-button');
  button.disabled = true;
  button.textContent = 'Đang tạo container…';
  try {
    const payload = {
      name: $('#container-name').value.trim(),
      image: $('#container-image').value.trim(),
      command: $('#container-command').value.trim(),
      environment: parseContainerEnvironment($('#container-environment').value),
      ports: parseContainerPorts($('#container-ports').value),
      restartPolicy: $('#container-restart-policy').value,
      start: $('#container-start').checked
    };
    const data = await api('/api/docker/containers', { method: 'POST', body: JSON.stringify(payload) });
    closeContainerModal();
    if (data.warning) toast(data.warning, 'warning');
    else toast(data.started ? `Đã tạo và khởi động container ${payload.name}.` : `Đã tạo container ${payload.name}.`, 'success');
    await Promise.all([loadContainers(), loadImages()]);
  } catch (error) { toast(error.message); } finally { button.disabled = false; button.textContent = 'Tạo container'; }
}

function splitImageTag(reference = '') {
  const lastSlash = reference.lastIndexOf('/');
  const lastColon = reference.lastIndexOf(':');
  if (lastColon > lastSlash) return { repository: reference.slice(0, lastColon), tag: reference.slice(lastColon + 1) };
  return { repository: reference, tag: 'latest' };
}

function openImageModal(image = null) {
  const editing = Boolean(image);
  $('#image-modal-mode').value = editing ? 'tag' : 'pull';
  $('#image-modal-title').textContent = editing ? 'Cập nhật tag image' : 'Thêm image từ registry';
  $('#image-pull-fields').classList.toggle('hidden', editing);
  $('#image-tag-fields').classList.toggle('hidden', !editing);
  $('#image-tag-help').classList.toggle('hidden', !editing);
  $('#image-reference').required = !editing;
  $('#image-repository').required = editing;
  $('#image-tag').required = editing;
  $('#image-source').value = image?.id || '';
  $('#image-source-display').value = editing ? `${imageLabel(image)} · ${image.shortId || image.id}` : '';
  const currentTag = imageTags(image)[0] || '';
  const tagParts = currentTag ? splitImageTag(currentTag) : { repository: '', tag: 'latest' };
  $('#image-reference').value = '';
  $('#image-repository').value = editing ? tagParts.repository : '';
  $('#image-tag').value = editing ? tagParts.tag : 'latest';
  $('#save-image-button').textContent = editing ? 'Lưu tag' : 'Tải image';
  $('#image-modal').classList.remove('hidden');
  setTimeout(() => (editing ? $('#image-repository') : $('#image-reference')).focus(), 20);
}

function closeImageModal() { $('#image-modal').classList.add('hidden'); }

async function saveImage(event) {
  event.preventDefault();
  const editing = $('#image-modal-mode').value === 'tag';
  const button = $('#save-image-button');
  button.disabled = true;
  try {
    if (editing) {
      const source = $('#image-source').value;
      const repository = $('#image-repository').value.trim();
      const tag = $('#image-tag').value.trim();
      await api(`/api/docker/images/${encodeURIComponent(source)}/tag`, { method: 'POST', body: JSON.stringify({ repository, tag }) });
      toast('Đã cập nhật tag image.', 'success');
    } else {
      const reference = $('#image-reference').value.trim();
      button.textContent = 'Đang tải image…';
      await api('/api/docker/images/pull', { method: 'POST', body: JSON.stringify({ reference }) });
      toast('Đã tải image.', 'success');
    }
    closeImageModal();
    await loadImages();
  } catch (error) { toast(error.message); } finally { button.disabled = false; button.textContent = editing ? 'Lưu tag' : 'Tải image'; }
}

async function deleteImage(id) {
  const image = state.images.find((item) => item.id === id);
  const name = image ? imageLabel(image) : id.slice(0, 20);
  if (!await confirmAction({ title: 'Xoá Docker image', message: `Bạn có chắc muốn xoá image “${name}”?`, detail: 'Docker sẽ từ chối thao tác nếu image vẫn đang được container sử dụng.', confirmText: 'Xoá image', tone: 'danger' })) return;
  try {
    await api(`/api/docker/images/${encodeURIComponent(id)}`, { method: 'DELETE' });
    toast(`Đã xoá image ${name}.`, 'success');
    await loadImages();
  } catch (error) { toast(error.message); }
}

function isClientFileVolume() { return state.fileVolumeId === 'client'; }

function fileApiUrl(path, parameters = {}) {
  const url = new URL(path, window.location.origin);
  if (!isClientFileVolume()) url.searchParams.set('volume', state.fileVolumeId || 'samba');
  Object.entries(parameters).forEach(([name, value]) => {
    if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
  });
  return `${url.pathname}${url.search}`;
}

function fileDownloadUrl(path) { return fileApiUrl('/api/files/download', { path }); }

function fileDragDownloadUrl(file) {
  const path = file?.directory
    ? fileApiUrl('/api/files/drag-download', { path: file.path })
    : fileDownloadUrl(file.path);
  return new URL(path, window.location.origin).toString();
}

function safeDragDownloadName(name) {
  return String(name || 'download').replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/g, '') || 'download';
}

function fileDragAttributes(file) {
  if (isClientFileVolume()) return '';
  const name = safeDragDownloadName(file.directory ? `${file.name}.zip` : file.name);
  return `draggable="true" data-file-drag-path="${escapeHtml(file.path)}" data-file-drag-name="${escapeHtml(name)}" data-file-drag-directory="${file.directory ? 'true' : 'false'}"`;
}

function fileMediaUrl(path) { return fileApiUrl('/api/files/media', { path }); }

function fileNameExtension(name = '') {
  const normalized = String(name).toLowerCase();
  const index = normalized.lastIndexOf('.');
  return index > -1 ? normalized.slice(index + 1) : '';
}

function filePreviewKind(file) {
  if (!file || file.directory) return '';
  const name = String(file.name || '').toLowerCase();
  const extension = fileNameExtension(name);
  const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'tif', 'tiff', 'avif']);
  const videoExtensions = new Set(['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv', 'avi', 'mpg', 'mpeg']);
  const audioExtensions = new Set(['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga']);
  const officeExtensions = new Set(['doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp']);
  const textExtensions = new Set(['txt', 'text', 'md', 'markdown', 'mdx', 'log', 'out', 'c', 'cc', 'cpp', 'cxx', 'h', 'hh', 'hpp', 'hxx', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'pyw', 'java', 'kt', 'kts', 'go', 'rs', 'php', 'rb', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'astro', 'json', 'json5', 'yaml', 'yml', 'xml', 'toml', 'ini', 'conf', 'config', 'env', 'properties', 'sql', 'csv', 'tsv', 'gitignore', 'gitattributes', 'gitmodules', 'editorconfig', 'ignore', 'dockerfile', 'makefile']);
  const specialTextNames = new Set(['dockerfile', 'containerfile', 'makefile', 'cmakelists.txt', 'meson.build', 'build.gradle', 'settings.gradle', 'pom.xml', 'compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml', '.gitignore', '.gitattributes', '.gitmodules', '.editorconfig', '.env']);
  if (imageExtensions.has(extension)) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (audioExtensions.has(extension)) return 'audio';
  if (officeExtensions.has(extension)) return 'office';
  if (videoExtensions.has(extension)) return 'video';
  if (textExtensions.has(extension) || specialTextNames.has(name)) return 'text';
  return '';
}

function filePreviewAttributes(file) {
  const kind = filePreviewKind(file);
  return kind ? ` data-file-preview="${kind}" data-file-preview-path="${escapeHtml(file.path)}"` : '';
}

function textDocumentDirty() {
  return Boolean(activeTextDocument && $('#file-text-content')?.value !== activeTextDocument.originalContent);
}

function updateTextEditorStats() {
  const textarea = $('#file-text-content');
  if (!textarea) return;
  const value = textarea.value;
  const bytes = new TextEncoder().encode(value).length;
  const lines = value.length ? value.split(/\r\n|\r|\n/).length : 1;
  $('#file-text-stats').textContent = `${lines.toLocaleString('vi-VN')} dòng · ${formatBytes(bytes)}`;
  const save = $('#file-text-save');
  if (save && activeTextDocument) save.disabled = !activeTextDocument.canModify || !textDocumentDirty() || bytes > activeTextDocument.maxBytes;
  const stateLabel = $('#file-text-state');
  if (stateLabel && activeTextDocument) {
    stateLabel.textContent = bytes > activeTextDocument.maxBytes ? 'Vượt quá 5 MB' : textDocumentDirty() ? 'Có thay đổi chưa lưu' : activeTextDocument.canModify ? 'Đã đồng bộ' : 'Chỉ xem';
    stateLabel.classList.toggle('is-dirty', textDocumentDirty());
    stateLabel.classList.toggle('is-error', bytes > activeTextDocument.maxBytes);
  }
}

async function openTextEditor(path) {
  const modal = $('#file-text-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  $('#file-text-loading').classList.remove('hidden');
  $('#file-text-workspace').classList.add('hidden');
  $('#file-text-title').textContent = 'Đang mở tệp…';
  $('#file-text-path').textContent = path;
  $('#file-text-state').textContent = 'Đang tải…';
  $('#file-text-save').disabled = true;
  try {
    let data;
    let clientHandle = null;
    if (isClientFileVolume()) {
      clientHandle = await clientEntryHandle(path);
      const file = await clientHandle.getFile();
      const maxBytes = 5 * 1024 * 1024;
      if (file.size > maxBytes) throw new Error('Tệp văn bản lớn hơn giới hạn 5 MB.');
      data = { path, name: file.name, revision: String(file.lastModified), content: await file.text(), canModify: true, maxBytes };
    } else {
      data = await api(fileApiUrl('/api/files/text', { path }));
    }
    if (modal.classList.contains('hidden')) return;
    activeTextDocument = { path: data.path, name: data.name, revision: data.revision, originalContent: data.content, canModify: Boolean(data.canModify), maxBytes: Number(data.maxBytes) || 5 * 1024 * 1024, clientHandle };
    $('#file-text-title').textContent = data.canModify ? `Chỉnh sửa ${data.name}` : `Xem ${data.name}`;
    $('#file-text-path').textContent = data.path;
    const textarea = $('#file-text-content');
    textarea.value = data.content;
    textarea.readOnly = !data.canModify;
    $('#file-text-save').classList.toggle('hidden', !data.canModify);
    if (clientHandle) {
      if (clientTextObjectUrl) URL.revokeObjectURL(clientTextObjectUrl);
      clientTextObjectUrl = URL.createObjectURL(await clientHandle.getFile());
      $('#file-text-download').href = clientTextObjectUrl;
    } else {
      $('#file-text-download').href = fileDownloadUrl(data.path);
    }
    $('#file-text-download').setAttribute('download', data.name);
    $('#file-text-loading').classList.add('hidden');
    $('#file-text-workspace').classList.remove('hidden');
    updateTextEditorStats();
    window.setTimeout(() => textarea.focus(), 30);
  } catch (error) {
    closeTextEditor(true);
    toast(error.message);
  }
}

async function closeTextEditor(force = false) {
  if (!force && textDocumentDirty() && !await confirmAction({ title: 'Đóng khi chưa lưu?', message: 'Nội dung đang chỉnh sửa chưa được lưu.', detail: 'Mọi thay đổi kể từ lần lưu gần nhất sẽ bị mất.', confirmText: 'Đóng không lưu', tone: 'warning' })) return false;
  $('#file-text-modal')?.classList.add('hidden');
  if ($('#file-text-content')) $('#file-text-content').value = '';
  if (clientTextObjectUrl) URL.revokeObjectURL(clientTextObjectUrl);
  clientTextObjectUrl = '';
  activeTextDocument = null;
  return true;
}

async function saveTextEditor() {
  if (!activeTextDocument?.canModify) return;
  const button = $('#file-text-save');
  const content = $('#file-text-content').value;
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > activeTextDocument.maxBytes) {
    toast('Nội dung vượt quá giới hạn 5 MB.');
    return;
  }
  button.disabled = true;
  button.textContent = 'Đang lưu…';
  try {
    let data;
    if (activeTextDocument.clientHandle) {
      const writable = await activeTextDocument.clientHandle.createWritable();
      await writable.write(content);
      await writable.close();
      const savedFile = await activeTextDocument.clientHandle.getFile();
      data = { revision: String(savedFile.lastModified) };
    } else {
      data = await api(fileApiUrl('/api/files/text'), { method: 'PUT', body: JSON.stringify({ path: activeTextDocument.path, content, revision: activeTextDocument.revision }) });
    }
    activeTextDocument.revision = data.revision;
    activeTextDocument.originalContent = content;
    updateTextEditorStats();
    toast('Đã lưu nội dung tệp.', 'success');
    if (isMounted('files')) await loadFiles();
  } catch (error) {
    if (error.status === 409) $('#file-text-state').textContent = 'Có xung đột phiên bản';
    toast(error.message);
  } finally {
    button.textContent = 'Lưu thay đổi';
    updateTextEditorStats();
  }
}

function resetImageViewerState() {
  imageViewerState = { scale: 1, x: 0, y: 0, dragging: false, pointerId: null, startX: 0, startY: 0, originX: 0, originY: 0 };
}

function applyImageViewerTransform() {
  const image = $('#file-image-preview');
  if (!image) return;
  image.style.transform = `translate(${imageViewerState.x}px, ${imageViewerState.y}px) scale(${imageViewerState.scale})`;
  $('#file-image-zoom').textContent = `${Math.round(imageViewerState.scale * 100)}%`;
}

function fitImageViewer() {
  const image = $('#file-image-preview');
  const stage = $('#file-image-stage');
  if (!image?.naturalWidth || !stage) return;
  const availableWidth = Math.max(1, stage.clientWidth - 48);
  const availableHeight = Math.max(1, stage.clientHeight - 48);
  imageViewerState.scale = Math.min(1, availableWidth / image.naturalWidth, availableHeight / image.naturalHeight);
  imageViewerState.x = 0;
  imageViewerState.y = 0;
  applyImageViewerTransform();
}

function zoomImageViewer(factor, clientX = null, clientY = null) {
  const stage = $('#file-image-stage');
  if (!stage) return;
  const previous = imageViewerState.scale;
  const next = Math.max(0.1, Math.min(8, previous * factor));
  if (clientX !== null && clientY !== null && previous > 0) {
    const rect = stage.getBoundingClientRect();
    const pointX = clientX - rect.left - rect.width / 2;
    const pointY = clientY - rect.top - rect.height / 2;
    const ratio = next / previous;
    imageViewerState.x = pointX - (pointX - imageViewerState.x) * ratio;
    imageViewerState.y = pointY - (pointY - imageViewerState.y) * ratio;
  }
  imageViewerState.scale = next;
  applyImageViewerTransform();
}

async function openImageViewer(path) {
  const file = state.files.find((item) => item.path === path) || { path, name: path.split('/').pop() };
  const modal = $('#file-image-viewer-modal');
  resetImageViewerState();
  $('#file-image-title').textContent = file.name;
  $('#file-image-path').textContent = path;
  $('#file-image-details').textContent = 'Đang tải…';
  $('#file-image-download').setAttribute('download', file.name);
  const stage = $('#file-image-stage');
  stage.classList.add('is-loading');
  modal.classList.remove('hidden');
  const image = $('#file-image-preview');
  image.alt = file.name;
  try {
    if (isClientFileVolume()) {
      const handle = await clientEntryHandle(path);
      if (clientImageObjectUrl) URL.revokeObjectURL(clientImageObjectUrl);
      clientImageObjectUrl = URL.createObjectURL(await handle.getFile());
      $('#file-image-download').href = clientImageObjectUrl;
      image.src = clientImageObjectUrl;
    } else {
      $('#file-image-download').href = fileDownloadUrl(path);
      image.src = `${fileMediaUrl(path)}&v=${Date.now()}`;
    }
  } catch (error) {
    closeImageViewer();
    toast(error.message);
  }
}

function closeImageViewer() {
  $('#file-image-viewer-modal')?.classList.add('hidden');
  const image = $('#file-image-preview');
  if (image) { image.removeAttribute('src'); image.style.removeProperty('transform'); }
  if (clientImageObjectUrl) URL.revokeObjectURL(clientImageObjectUrl);
  clientImageObjectUrl = '';
  resetImageViewerState();
}

function formatMediaTime(seconds) {
  const safe = Number.isFinite(Number(seconds)) ? Math.max(0, Math.floor(Number(seconds))) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remaining = safe % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}` : `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
}

function hideVideoResumePrompt() {
  $('#file-video-resume')?.classList.add('hidden');
}

function dismissVideoResumePrompt() {
  hideVideoResumePrompt();
  if (!videoProgressState || !videoProgressState.loaded) return;
  videoProgressState.promptOffered = true;
  videoProgressState.promptPosition = 0;
}

function clearVideoProgressSaveTimer() {
  if (videoProgressSaveTimer) window.clearTimeout(videoProgressSaveTimer);
  videoProgressSaveTimer = null;
}

function currentVideoProgressPayload(progress = videoProgressState) {
  const video = $('#file-video-player');
  if (!progress || !video || !progress.path || !video.currentSrc || !progress.loaded || progress.decisionPending) return null;
  const position = Number(video.currentTime);
  const duration = Number(video.duration);
  if (!Number.isFinite(position) || position < 0) return null;
  return {
    path: progress.path,
    positionSeconds: position,
    durationSeconds: Number.isFinite(duration) && duration >= 0 ? duration : Math.max(0, Number(progress.durationSeconds) || 0)
  };
}

async function persistVideoProgress({ force = false, keepalive = false, reset = false } = {}) {
  const progress = videoProgressState;
  const payload = currentVideoProgressPayload(progress);
  if (!progress || !payload || !state.user || progress.client) return null;
  if (reset) payload.reset = true;
  const now = Date.now();
  if (!force && Math.abs(payload.positionSeconds - progress.lastSavedPosition) < 2 && now - progress.lastSavedAt < 15000) return null;

  if (keepalive) {
    progress.lastSavedPosition = payload.positionSeconds;
    progress.lastSavedAt = now;
    fetch(fileApiUrl('/api/files/video-progress'), {
      method: 'PUT',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).catch(() => {});
    return null;
  }

  if (progress.saving) {
    if (!force) return progress.saving;
    try { await progress.saving; } catch (_) { /* Retry the latest position below. */ }
    if (videoProgressState !== progress) return null;
  }

  const request = api(fileApiUrl('/api/files/video-progress'), {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
  progress.saving = request;
  try {
    const result = await request;
    if (videoProgressState === progress) {
      progress.lastSavedPosition = Number(result.positionSeconds) || 0;
      progress.durationSeconds = Number(result.durationSeconds) || payload.durationSeconds;
      progress.completed = Boolean(result.completed);
      progress.lastSavedAt = Date.now();
    }
    return result;
  } catch (_) {
    return null;
  } finally {
    if (progress.saving === request) progress.saving = null;
  }
}

function scheduleVideoProgressSave() {
  if (!videoProgressState || videoProgressSaveTimer) return;
  videoProgressSaveTimer = window.setTimeout(() => {
    videoProgressSaveTimer = null;
    void persistVideoProgress();
  }, 10000);
}

function maybeStartRequestedVideoPlayback() {
  const progress = videoProgressState;
  const video = $('#file-video-player');
  if (!progress || !video || !progress.loaded || !progress.metadataReady || !progress.playRequestedBeforeProgress) return;
  progress.playRequestedBeforeProgress = false;
  if (!progress.promptOffered || !$('#file-video-resume')?.classList.contains('hidden')) return;
  video.play().catch(() => toast('Trình duyệt không thể phát codec của video này.'));
}

function maybeShowVideoResumePrompt() {
  const progress = videoProgressState;
  const video = $('#file-video-player');
  if (!progress || !video || !progress.loaded || !progress.metadataReady || progress.promptOffered) return false;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number(progress.durationSeconds) || 0;
  const position = Math.min(Math.max(0, Number(progress.positionSeconds) || 0), duration || Number.MAX_SAFE_INTEGER);
  const remaining = duration > 0 ? duration - position : Number.MAX_SAFE_INTEGER;
  progress.promptOffered = true;
  if (!progress.hasProgress || progress.completed || position < 5 || remaining <= Math.max(5, Math.min(30, duration * 0.02))) {
    progress.decisionPending = false;
    hideVideoResumePrompt();
    maybeStartRequestedVideoPlayback();
    return false;
  }

  progress.decisionPending = true;
  progress.playRequestedBeforeProgress = false;
  if (!video.paused) video.pause();
  if (video.currentTime > 0.25) video.currentTime = 0;
  progress.promptPosition = position;
  $('#file-video-resume-time').textContent = formatMediaTime(position);
  const updatedAt = progress.updatedAt ? new Date(progress.updatedAt) : null;
  $('#file-video-resume-detail').textContent = updatedAt && !Number.isNaN(updatedAt.getTime())
    ? `Bạn đang xem đến ${formatMediaTime(position)}. Tiến độ được lưu lúc ${updatedAt.toLocaleString('vi-VN')}.`
    : `Bạn đang xem đến ${formatMediaTime(position)}. Tiến độ này được đồng bộ từ database.`;
  $('#file-video-resume')?.classList.remove('hidden');
  return true;
}

async function resumeVideoFromSavedPosition() {
  const video = $('#file-video-player');
  const progress = videoProgressState;
  const position = Number(progress?.promptPosition) || 0;
  hideVideoResumePrompt();
  if (!video || !progress || !Number.isFinite(video.duration) || video.duration <= 0) return;
  progress.decisionPending = false;
  video.currentTime = Math.min(Math.max(0, position), video.duration);
  try { await video.play(); } catch (_) { toast('Trình duyệt không thể phát codec của video này.'); }
}

async function restartVideoFromBeginning() {
  const video = $('#file-video-player');
  hideVideoResumePrompt();
  if (!video) return;
  video.currentTime = 0;
  if (videoProgressState) {
    videoProgressState.decisionPending = false;
    videoProgressState.promptPosition = 0;
    videoProgressState.positionSeconds = 0;
    videoProgressState.completed = false;
  }
  void persistVideoProgress({ force: true, reset: true });
  try { await video.play(); } catch (_) { toast('Trình duyệt không thể phát codec của video này.'); }
}

function updateVideoControls() {
  const video = $('#file-video-player');
  if (!video) return;
  $('#file-video-play').textContent = video.paused ? '▶' : 'Ⅱ';
  $('#file-video-play').setAttribute('aria-label', video.paused ? 'Phát video' : 'Tạm dừng video');
  $('#file-video-current').textContent = formatMediaTime(video.currentTime);
  $('#file-video-duration').textContent = formatMediaTime(video.duration);
  const progress = Number.isFinite(video.duration) && video.duration > 0 ? Math.round((video.currentTime / video.duration) * 1000) : 0;
  $('#file-video-timeline').value = String(progress);
  $('#file-video-mute').textContent = video.muted || video.volume === 0 ? '🔇' : video.volume < 0.5 ? '🔉' : '🔊';
}

function toggleVideoPlayback() {
  const video = $('#file-video-player');
  const progress = videoProgressState;
  if (!video) return;
  if (progress && !progress.loaded) {
    progress.playRequestedBeforeProgress = true;
    return;
  }
  if (!$('#file-video-resume')?.classList.contains('hidden')) return;
  dismissVideoResumePrompt();
  if (video.paused) video.play().catch(() => toast('Trình duyệt không thể phát codec của video này.'));
  else video.pause();
}

function seekVideo(seconds) {
  const video = $('#file-video-player');
  if (!video || !Number.isFinite(video.duration)) return;
  dismissVideoResumePrompt();
  video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + Number(seconds || 0)));
}

function pictureInPictureElement() {
  return document.pictureInPictureElement || null;
}

function videoPlayerIsPictureInPicture() {
  const video = $('#file-video-player');
  return Boolean(video && pictureInPictureElement() === video);
}

function videoPictureInPictureSupported() {
  const video = $('#file-video-player');
  return Boolean(document.pictureInPictureEnabled && video && typeof video.requestPictureInPicture === 'function');
}

function videoPlayerIsInlinePictureInPicture() {
  return Boolean(videoViewerInlinePip && $('#file-video-viewer-modal')?.classList.contains('is-inline-pip'));
}

function syncVideoPictureInPictureUi() {
  const button = $('#file-video-pip');
  const video = $('#file-video-player');
  if (!button || !video) return;
  const active = videoPlayerIsInlinePictureInPicture() || videoPlayerIsPictureInPicture();
  button.classList.remove('hidden');
  button.classList.toggle('is-active', active);
  button.disabled = !active && !(video.currentSrc || video.src);
  button.textContent = active ? '↗' : '▣';
  button.setAttribute('aria-label', active ? 'Mở lại trình phát lớn' : 'Thu nhỏ xuống góc màn hình');
  button.setAttribute('title', active ? 'Mở lại trình phát lớn' : 'Thu nhỏ xuống góc màn hình');
  button.setAttribute('aria-pressed', String(active));
}

function setVideoInlinePictureInPicture(active) {
  const modal = $('#file-video-viewer-modal');
  if (!modal) return;
  videoViewerInlinePip = Boolean(active);
  modal.classList.toggle('is-inline-pip', videoViewerInlinePip);
  modal.classList.remove('hidden');
  modal.setAttribute('aria-modal', videoViewerInlinePip ? 'false' : 'true');
  syncVideoPictureInPictureUi();
  applyVideoDisplayHeight($('#file-video-resolution')?.value || 'auto');
}

function minimizeVideoViewer() {
  const video = $('#file-video-player');
  if (!(video?.currentSrc || video?.src) || videoPlayerIsInlinePictureInPicture()) return;
  setVideoInlinePictureInPicture(true);
}

function restoreVideoViewer() {
  if (!videoPlayerIsInlinePictureInPicture()) return;
  setVideoInlinePictureInPicture(false);
}

async function exitVideoPictureInPicture() {
  if (!videoPlayerIsPictureInPicture() || typeof document.exitPictureInPicture !== 'function') return;
  await document.exitPictureInPicture();
}

async function toggleVideoPictureInPicture() {
  const video = $('#file-video-player');
  if (!(video?.currentSrc || video?.src)) {
    toast('Video chưa sẵn sàng để thu nhỏ.');
    return;
  }
  if (videoPlayerIsInlinePictureInPicture()) {
    restoreVideoViewer();
    return;
  }
  if (videoPlayerIsPictureInPicture()) {
    videoViewerPipMinimized = false;
    try { await exitVideoPictureInPicture(); } catch (_) { /* Restore the in-page player anyway. */ }
    restoreVideoViewer();
    return;
  }
  if (videoPlayerIsFullscreen()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { await exit?.call(document); } catch (_) { /* Continue with inline PiP. */ }
  }
  minimizeVideoViewer();
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function videoPlayerIsFullscreen() {
  const shell = $('#file-video-player-shell');
  return Boolean(shell && fullscreenElement() === shell);
}

function syncVideoFullscreenUi() {
  const shell = $('#file-video-player-shell');
  const button = $('#file-video-fullscreen');
  if (!shell || !button) return;
  const active = videoPlayerIsFullscreen();
  shell.classList.toggle('is-fullscreen', active);
  button.textContent = active ? '⤡' : '⛶';
  button.setAttribute('aria-label', active ? 'Thoát toàn màn hình' : 'Toàn màn hình');
  button.setAttribute('title', active ? 'Thoát toàn màn hình' : 'Toàn màn hình');
  button.setAttribute('aria-pressed', String(active));
  applyVideoDisplayHeight($('#file-video-resolution')?.value || 'auto');
}

async function toggleVideoFullscreen() {
  const shell = $('#file-video-player-shell');
  if (!shell) return;
  if (videoPlayerIsInlinePictureInPicture()) restoreVideoViewer();
  try {
    if (videoPlayerIsFullscreen()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) await exit.call(document);
      return;
    }
    const request = shell.requestFullscreen || shell.webkitRequestFullscreen;
    if (!request) {
      toast('Trình duyệt này không hỗ trợ trình phát toàn màn hình có thanh điều khiển.');
      return;
    }
    await request.call(shell);
  } catch (_) {
    toast('Không thể chuyển video sang chế độ toàn màn hình.');
  }
}

function applyVideoDisplayHeight(value) {
  const stage = $('#file-video-stage');
  const video = $('#file-video-player');
  if (!stage || !video) return;
  stage.dataset.displayHeight = value;
  video.style.maxHeight = videoPlayerIsFullscreen() || videoPlayerIsInlinePictureInPicture()
    ? 'none'
    : value === 'auto' ? 'calc(100vh - 310px)' : `${value}px`;
}

async function openVideoViewer(path) {
  const file = state.files.find((item) => item.path === path) || { path, name: path.split('/').pop() };
  const modal = $('#file-video-viewer-modal');
  const video = $('#file-video-player');
  clearVideoProgressSaveTimer();
  await persistVideoProgress({ force: true });
  videoProgressState = null;
  hideVideoResumePrompt();
  videoViewerClosing = true;
  try { await exitVideoPictureInPicture(); } catch (_) { /* Ignore stale PiP sessions. */ }
  videoViewerClosing = false;
  videoViewerPipMinimized = false;
  videoViewerInlinePip = false;
  modal.classList.remove('hidden', 'is-pip-minimized', 'is-inline-pip');
  modal.setAttribute('aria-modal', 'true');
  $('#file-video-title').textContent = file.name;
  $('#file-video-path').textContent = path;
  $('#file-video-download').setAttribute('download', file.name);
  video.pause();
  let mediaUrl = '';
  try {
    if (isClientFileVolume()) {
      const handle = await clientEntryHandle(path);
      if (clientVideoObjectUrl) URL.revokeObjectURL(clientVideoObjectUrl);
      clientVideoObjectUrl = URL.createObjectURL(await handle.getFile());
      mediaUrl = clientVideoObjectUrl;
      $('#file-video-download').href = clientVideoObjectUrl;
    } else {
      mediaUrl = `${fileMediaUrl(path)}&v=${Date.now()}`;
      $('#file-video-download').href = fileDownloadUrl(path);
    }
  } catch (error) {
    await closeVideoViewer();
    toast(error.message);
    return;
  }
  const progress = {
    path,
    client: isClientFileVolume(),
    hasProgress: false,
    positionSeconds: 0,
    durationSeconds: 0,
    completed: false,
    updatedAt: '',
    loaded: false,
    metadataReady: false,
    promptOffered: false,
    promptPosition: 0,
    decisionPending: false,
    playRequestedBeforeProgress: false,
    lastSavedPosition: 0,
    lastSavedAt: 0,
    saving: null
  };
  videoProgressState = progress;
  video.src = mediaUrl;
  video.playbackRate = Number($('#file-video-speed').value) || 1;
  $('#file-video-timeline').value = '0';
  $('#file-video-current').textContent = '00:00';
  $('#file-video-duration').textContent = '00:00';
  $('#file-video-loading').classList.remove('hidden');
  applyVideoDisplayHeight($('#file-video-resolution').value);
  syncVideoPictureInPictureUi();
  video.load();
  if (progress.client) {
    progress.loaded = true;
    progress.metadataReady = false;
    maybeStartRequestedVideoPlayback();
    return;
  }
  try {
    const saved = await api(fileApiUrl('/api/files/video-progress', { path }));
    if (videoProgressState !== progress) return;
    progress.hasProgress = Boolean(saved.hasProgress);
    progress.positionSeconds = Number(saved.positionSeconds) || 0;
    progress.durationSeconds = Number(saved.durationSeconds) || 0;
    progress.completed = Boolean(saved.completed);
    progress.updatedAt = saved.updatedAt || '';
    progress.lastSavedPosition = progress.positionSeconds;
    progress.lastSavedAt = Date.now();
    progress.loaded = true;
    maybeShowVideoResumePrompt();
  } catch (_) {
    if (videoProgressState === progress) {
      progress.loaded = true;
      progress.hasProgress = false;
      maybeShowVideoResumePrompt();
      maybeStartRequestedVideoPlayback();
    }
  }
}

async function closeVideoViewer() {
  const modal = $('#file-video-viewer-modal');
  const video = $('#file-video-player');
  videoViewerClosing = true;
  videoViewerPipMinimized = false;
  videoViewerInlinePip = false;
  modal?.classList.remove('is-pip-minimized', 'is-inline-pip');
  modal?.setAttribute('aria-modal', 'true');
  modal?.classList.add('hidden');
  hideVideoResumePrompt();
  clearVideoProgressSaveTimer();
  if (video) video.pause();
  await persistVideoProgress({ force: true });
  if (videoPlayerIsFullscreen()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { await exit?.call(document); } catch (_) { /* Continue closing. */ }
  }
  try { await exitVideoPictureInPicture(); } catch (_) { /* Continue closing. */ }
  if (video) { video.removeAttribute('src'); video.load(); }
  if (clientVideoObjectUrl) URL.revokeObjectURL(clientVideoObjectUrl);
  clientVideoObjectUrl = '';
  videoProgressState = null;
  syncVideoPictureInPictureUi();
  videoViewerClosing = false;
}

function openFilePreview(kind, path) {
  closeFileActionMenu();
  if (kind === 'text') openTextEditor(path);
  else if (kind === 'image') openImageViewer(path);
  else if (kind === 'video') void openVideoViewer(path);
  else if (['pdf', 'office', 'audio'].includes(kind) && typeof window.openPrivateDrivePreview === 'function') window.openPrivateDrivePreview(kind, path);
}

function parentDirectory(path = '') {
  const pieces = String(path).split('/').filter(Boolean);
  pieces.pop();
  return pieces.join('/');
}

function renderFileBreadcrumb() {
  const root = $('#file-root')?.textContent || 'Share Samba';
  const parts = String(state.filePath || '').split('/').filter(Boolean);
  const crumbs = [`<button class="file-crumb file-crumb-root" type="button" data-file-open="" data-file-drop-directory="" data-file-drop-name="${escapeHtml(root)}">${escapeHtml(root)}</button>`];
  parts.forEach((part, index) => {
    const path = parts.slice(0, index + 1).join('/');
    crumbs.push(`<span class="file-crumb-separator">/</span><button class="file-crumb" type="button" data-file-open="${escapeHtml(path)}" data-file-drop-directory="${escapeHtml(path)}" data-file-drop-name="${escapeHtml(part)}">${escapeHtml(part)}</button>`);
  });
  $('#file-breadcrumb').innerHTML = crumbs.join('');
}

function preferredFileViewMode() {
  try {
    return window.localStorage.getItem(fileViewStorageKey) === 'grid' ? 'grid' : 'list';
  } catch (_) {
    return 'list';
  }
}

function closeFileActionMenu() {
  const menu = $('#file-context-menu');
  if (!menu) return;
  menu.classList.add('hidden');
  menu.setAttribute('aria-hidden', 'true');
  menu.replaceChildren();
  delete menu.dataset.filePath;
  delete menu.dataset.placement;
  menu.style.removeProperty('top');
  menu.style.removeProperty('left');
  $$('[data-file-menu-toggle][aria-expanded="true"]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
}

function fileActionMenuMarkup(file, canModify) {
  const items = [];
  const clientVolume = isClientFileVolume();
  items.push(`<button type="button" role="menuitem" data-file-info="${escapeHtml(file.path)}"><span aria-hidden="true">ⓘ</span><span>Thông tin chi tiết</span></button>`);
  if (!clientVolume && state.fileVolumeId === 'samba') {
    items.push(`<button type="button" role="menuitem" data-drive-star="${escapeHtml(file.path)}"><span aria-hidden="true">☆</span><span>Đánh dấu sao</span></button>`);
    items.push(`<button type="button" role="menuitem" data-drive-tags="${escapeHtml(file.path)}"><span aria-hidden="true">⌗</span><span>Tag</span></button>`);
    items.push(`<button type="button" role="menuitem" data-drive-activity="${escapeHtml(file.path)}"><span aria-hidden="true">◷</span><span>Hoạt động & phiên bản</span></button>`);
    if (!file.directory) items.push(`<button type="button" role="menuitem" data-drive-checksum="${escapeHtml(file.path)}"><span aria-hidden="true">#</span><span>Checksum SHA-256</span></button>`);
  }
  if (file.directory) {
    items.push(`<button type="button" role="menuitem" data-file-open="${escapeHtml(file.path)}"><span aria-hidden="true">↗</span><span>Mở thư mục</span></button>`);
    if (!clientVolume) items.push(`<button type="button" role="menuitem" data-file-archive="${escapeHtml(file.path)}"><span aria-hidden="true">⇩</span><span>Tải xuống dạng ZIP</span></button>`);
  } else {
    const previewKind = filePreviewKind(file);
    if (previewKind) {
      const previewLabel = previewKind === 'text' ? (canModify ? 'Chỉnh sửa nội dung' : 'Xem nội dung')
        : previewKind === 'image' ? 'Xem ảnh'
        : previewKind === 'video' ? 'Phát video'
        : previewKind === 'audio' ? 'Phát âm thanh'
        : previewKind === 'pdf' ? 'Xem PDF' : 'Xem tài liệu Office';
      const previewIcon = previewKind === 'text' ? '✎' : previewKind === 'image' ? '▧' : previewKind === 'audio' ? '♪' : previewKind === 'pdf' || previewKind === 'office' ? '▱' : '▶';
      items.push(`<button type="button" role="menuitem" data-file-preview="${previewKind}" data-file-preview-path="${escapeHtml(file.path)}"><span aria-hidden="true">${previewIcon}</span><span>${previewLabel}</span></button>`);
    }
    items.push(clientVolume
      ? `<button type="button" role="menuitem" data-client-file-download="${escapeHtml(file.path)}"><span aria-hidden="true">⇩</span><span>Tải xuống</span></button>`
      : `<a role="menuitem" href="${escapeHtml(fileDownloadUrl(file.path))}" data-file-download="${escapeHtml(file.name)}"><span aria-hidden="true">⇩</span><span>Tải xuống</span></a>`);
  }
  if (canModify) {
    if (!clientVolume) {
      items.push(`<button type="button" role="menuitem" data-file-copy="${escapeHtml(file.path)}"><span aria-hidden="true">⧉</span><span>Sao chép</span></button>`);
      items.push(`<button type="button" role="menuitem" data-file-move="${escapeHtml(file.path)}"><span aria-hidden="true">↪</span><span>Di chuyển đến…</span></button>`);
      items.push(`<button type="button" role="menuitem" data-file-cut="${escapeHtml(file.path)}"><span aria-hidden="true">✂</span><span>Cắt</span></button>`);
    }
    if (state.filePermissions?.canShare) items.push(`<button type="button" role="menuitem" data-file-share="${escapeHtml(file.path)}"><span aria-hidden="true">⌁</span><span>Chia sẻ</span></button>`);
    if (!clientVolume) items.push(`<button type="button" role="menuitem" data-file-rename="${escapeHtml(file.path)}"><span aria-hidden="true">✎</span><span>Đổi tên</span></button>`);
    items.push(`<button class="file-menu-danger" type="button" role="menuitem" data-file-delete="${escapeHtml(file.path)}"><span aria-hidden="true">⌫</span><span>Xoá</span></button>`);
  }
  return `<div class="file-context-menu-heading"><strong>${escapeHtml(file.name)}</strong><small>${file.directory ? 'Thư mục' : formatBytes(file.size)}</small></div><div class="file-context-menu-items">${items.join('')}</div>`;
}

function openFileActionMenu(button) {
  const menu = $('#file-context-menu');
  const path = button?.dataset.fileMenuToggle || '';
  const file = state.files.find((item) => item.path === path);
  if (!menu || !file) return;
  if (!menu.classList.contains('hidden') && menu.dataset.filePath === path) {
    closeFileActionMenu();
    return;
  }

  closeFileActionMenu();
  menu.innerHTML = fileActionMenuMarkup(file, Boolean(state.filePermissions?.canModify));
  menu.dataset.filePath = path;

  // Reset the keyframe before showing the same menu element for another file.
  // Without this forced style boundary, closing and reopening during one click
  // is coalesced by the browser and the entrance bounce does not restart.
  menu.style.animation = 'none';
  menu.classList.remove('hidden');
  menu.setAttribute('aria-hidden', 'false');
  button.setAttribute('aria-expanded', 'true');

  const buttonRect = button.getBoundingClientRect();
  const menuWidth = menu.offsetWidth;
  const menuHeight = menu.offsetHeight;
  const viewportPadding = 12;
  const left = Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, buttonRect.right - menuWidth));
  const preferredTop = buttonRect.bottom + 7;
  const opensBelow = preferredTop + menuHeight <= window.innerHeight - viewportPadding;
  const top = opensBelow
    ? preferredTop
    : Math.max(viewportPadding, buttonRect.top - menuHeight - 7);
  menu.dataset.placement = opensBelow ? 'below' : 'above';
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  void menu.offsetWidth;
  menu.style.removeProperty('animation');
}

function setFileViewMode(mode) {
  state.fileViewMode = mode === 'grid' ? 'grid' : 'list';
  try { window.localStorage.setItem(fileViewStorageKey, state.fileViewMode); } catch (_) { /* View preference is optional. */ }
  closeFileActionMenu();
  renderFiles();
}

function fileMoreButton(file) {
  return `<button class="file-more-button" type="button" data-file-menu-toggle="${escapeHtml(file.path)}" aria-label="Tuỳ chọn cho ${escapeHtml(file.name)}" aria-haspopup="menu" aria-expanded="false"><span aria-hidden="true">•••</span></button>`;
}

function fileVisualType(file) {
  const name = String(file?.name || '').toLowerCase();
  const normalizedName = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (file?.directory) {
    if (/(^|[-_ .])(image|images|photo|photos|picture|pictures|gallery|anh|hinh)([-_ .]|$)/.test(normalizedName)) return 'folder-image';
    if (/(^|[-_ .])(video|videos|movie|movies|film|media)([-_ .]|$)/.test(normalizedName)) return 'folder-video';
    if (/(^|[-_ .])(music|audio|sound|sounds|nhac)([-_ .]|$)/.test(normalizedName)) return 'folder-audio';
    if (/(^|[-_ .])(src|source|code|project|projects|repo|repository|workspace|dev)([-_ .]|$)/.test(normalizedName)) return 'folder-code';
    if (/(^|[-_ .])(backup|backups|archive|archives|compressed|luu tru)([-_ .]|$)/.test(normalizedName)) return 'folder-archive';
    if (/(^|[-_ .])(doc|docs|document|documents|report|reports|tai lieu)([-_ .]|$)/.test(normalizedName)) return 'folder-document';
    if (/(^|[-_ .])(share|shared|public|common|team|chung)([-_ .]|$)/.test(normalizedName)) return 'folder-shared';
    return 'folder';
  }

  if (['dockerfile', 'containerfile'].includes(name) || /^docker-compose(?:\.[^.]+)?$/.test(name) || /^compose\.ya?ml$/.test(name)) return 'docker';
  if (['makefile', 'cmakelists.txt', 'meson.build', 'build.gradle', 'pom.xml'].includes(name)) return 'build';
  if (['.gitignore', '.gitattributes', '.gitmodules'].includes(name)) return 'git';

  const extension = name.includes('.') ? name.split('.').pop() : '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tif', 'tiff', 'heic', 'avif'].includes(extension)) return 'image';
  if (['svg', 'eps', 'ai'].includes(extension)) return 'vector';
  if (['psd', 'xcf', 'sketch', 'fig'].includes(extension)) return 'design';
  if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'mpeg', 'mpg', 'm4v', 'flv'].includes(extension)) return 'video';
  if (['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus'].includes(extension)) return 'audio';
  if (extension === 'pdf') return 'pdf';
  if (['doc', 'docx', 'odt', 'rtf'].includes(extension)) return 'word';
  if (['xls', 'xlsx', 'ods', 'csv', 'tsv'].includes(extension)) return 'spreadsheet';
  if (['ppt', 'pptx', 'odp', 'key'].includes(extension)) return 'presentation';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'zst'].includes(extension)) return 'archive';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(extension)) return 'javascript';
  if (['ts', 'tsx'].includes(extension)) return 'typescript';
  if (extension === 'py' || extension === 'pyw') return 'python';
  if (['cpp', 'cc', 'cxx'].includes(extension)) return 'cpp';
  if (extension === 'c') return 'c';
  if (['h', 'hpp', 'hh', 'hxx'].includes(extension)) return 'header';
  if (['java', 'kt', 'kts'].includes(extension)) return 'java';
  if (extension === 'go') return 'go';
  if (extension === 'rs') return 'rust';
  if (extension === 'php') return 'php';
  if (['rb', 'rake'].includes(extension)) return 'ruby';
  if (['sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd'].includes(extension)) return 'shell';
  if (['html', 'htm'].includes(extension)) return 'html';
  if (['css', 'scss', 'sass', 'less'].includes(extension)) return 'style';
  if (['vue', 'svelte', 'astro'].includes(extension)) return 'framework';
  if (extension === 'json' || extension === 'json5') return 'json';
  if (['yaml', 'yml'].includes(extension)) return 'yaml';
  if (extension === 'xml') return 'xml';
  if (['toml', 'ini', 'conf', 'config', 'env', 'properties'].includes(extension)) return 'config';
  if (['sql'].includes(extension)) return 'sql';
  if (['db', 'sqlite', 'sqlite3', 'mdb', 'accdb'].includes(extension)) return 'database';
  if (['md', 'markdown', 'mdx'].includes(extension)) return 'markdown';
  if (['txt', 'text'].includes(extension)) return 'text';
  if (['log', 'out'].includes(extension)) return 'log';
  if (['ttf', 'otf', 'woff', 'woff2', 'eot'].includes(extension)) return 'font';
  if (['epub', 'mobi', 'azw', 'azw3', 'fb2'].includes(extension)) return 'ebook';
  if (['exe', 'msi', 'app', 'apk', 'deb', 'rpm', 'appimage'].includes(extension)) return 'executable';
  if (['iso', 'img', 'dmg', 'vhd', 'vhdx', 'qcow2'].includes(extension)) return 'disk-image';
  if (['pem', 'crt', 'cer', 'p12', 'pfx', 'key'].includes(extension)) return 'certificate';
  if (['bin', 'hex', 'elf', 'axf', 'uf2'].includes(extension)) return 'firmware';
  if (['so', 'dll', 'dylib', 'a', 'lib', 'o', 'obj'].includes(extension)) return 'binary';
  return 'file';
}

function fileTypeMeta(type, file = null) {
  const extension = String(file?.name || '').includes('.') ? String(file.name).split('.').pop().toUpperCase() : '';
  const meta = {
    folder: ['DIR', 'Thư mục'], 'folder-image': ['IMG', 'Thư mục ảnh'], 'folder-video': ['VID', 'Thư mục video'],
    'folder-audio': ['AUD', 'Thư mục âm thanh'], 'folder-code': ['DEV', 'Thư mục mã nguồn'],
    'folder-archive': ['ZIP', 'Thư mục lưu trữ'], 'folder-document': ['DOC', 'Thư mục tài liệu'], 'folder-shared': ['SHR', 'Thư mục dùng chung'],
    image: [extension || 'IMG', 'Hình ảnh'], vector: [extension || 'SVG', 'Đồ hoạ vector'], design: [extension || 'PSD', 'Tệp thiết kế'],
    video: [extension || 'VID', 'Video'], audio: [extension || 'AUD', 'Âm thanh'], pdf: ['PDF', 'Tài liệu PDF'],
    word: [extension || 'DOC', 'Tài liệu Word'], spreadsheet: [extension || 'XLS', 'Bảng tính'], presentation: [extension || 'PPT', 'Bản trình chiếu'],
    archive: [extension || 'ZIP', 'Tệp nén'], javascript: ['JS', 'JavaScript'], typescript: ['TS', 'TypeScript'], python: ['PY', 'Python'],
    cpp: ['C++', 'C++'], c: ['C', 'C'], header: ['H', 'Header'], java: [extension === 'KT' ? 'KT' : 'JAVA', extension === 'KT' ? 'Kotlin' : 'Java'],
    go: ['GO', 'Go'], rust: ['RS', 'Rust'], php: ['PHP', 'PHP'], ruby: ['RB', 'Ruby'], shell: [extension || 'SH', 'Shell script'],
    html: ['HTML', 'HTML'], style: [extension || 'CSS', 'Stylesheet'], framework: [extension || 'UI', 'UI component'], json: ['JSON', 'JSON'],
    yaml: [extension || 'YML', 'YAML'], xml: ['XML', 'XML'], config: [extension || 'CFG', 'Cấu hình'], docker: ['DKR', 'Docker'], build: ['BLD', 'Build script'], git: ['GIT', 'Git'],
    sql: ['SQL', 'SQL script'], database: [extension || 'DB', 'Cơ sở dữ liệu'], markdown: ['MD', 'Markdown'], text: ['TXT', 'Văn bản'], log: ['LOG', 'Nhật ký'],
    font: [extension || 'FONT', 'Phông chữ'], ebook: [extension || 'BOOK', 'Sách điện tử'], executable: [extension || 'APP', 'Ứng dụng'],
    'disk-image': [extension || 'ISO', 'Ảnh đĩa'], certificate: [extension || 'CERT', 'Chứng chỉ'], firmware: [extension || 'FW', 'Firmware'],
    binary: [extension || 'BIN', 'Thư viện nhị phân'], file: [extension.slice(0, 4) || 'FILE', 'Tệp']
  };
  const [badge, label] = meta[type] || meta.file;
  return { badge: String(badge).slice(0, 4), label };
}

function fileIconSvg(type) {
  const folderBase = '<path class="file-icon-fill" d="M3.2 8.1A2.6 2.6 0 0 1 5.8 5.5h3.4l2 2h7a2.6 2.6 0 0 1 2.6 2.6v6.5a2.9 2.9 0 0 1-2.9 2.9H6.1a2.9 2.9 0 0 1-2.9-2.9Z"/><path d="M3.2 9.2h17.5M5.8 5.5h3.4l2 2"/>';
  const fileBase = '<path class="file-icon-fill" d="M7 3.2h6.1l4.3 4.3v12.3a1.2 1.2 0 0 1-1.2 1.2H7a1.2 1.2 0 0 1-1.2-1.2V4.4A1.2 1.2 0 0 1 7 3.2Z"/><path d="M13.1 3.2v4.5h4.3"/>';
  const icons = {
    folder: folderBase + '<path d="M8 13.4h8"/>',
    'folder-image': folderBase + '<circle cx="9" cy="12.6" r="1.1"/><path d="m7.4 17 2.5-2.5 2.1 2 1.7-1.7 3 2.7"/>',
    'folder-video': folderBase + '<path class="file-icon-solid" d="m10.1 11.7 5 3.1-5 3.1Z"/>',
    'folder-audio': folderBase + '<path d="M15.8 11.7v4.1a1.5 1.5 0 1 1-1-1.4v-2.2l3-.7v3.5"/>',
    'folder-code': folderBase + '<path d="m10.1 12.1-2.5 2.5 2.5 2.5m3.8-5 2.5 2.5-2.5 2.5"/>',
    'folder-archive': folderBase + '<path d="M10.5 11.7h3m-3 2.2h3m-3 2.2h3M12 11.7v5.7"/>',
    'folder-document': folderBase + '<path d="M8.2 12.3h7.6m-7.6 2.3h7.6m-7.6 2.3h4.7"/>',
    'folder-shared': folderBase + '<circle cx="10" cy="13" r="1.5"/><circle cx="15.2" cy="13.5" r="1.2"/><path d="M7.7 17.2c.5-1.4 1.3-2.1 2.3-2.1s1.8.7 2.3 2.1m1.1-.2c.4-1 1-1.5 1.8-1.5.7 0 1.3.5 1.7 1.5"/>',
    image: fileBase + '<circle cx="9.5" cy="11.5" r="1.2"/><path d="m8 17.5 2.5-2.8 2.2 2.1 1.7-1.7 2.8 2.7"/>',
    vector: fileBase + '<path d="M9 16.8 12 10l3 6.8M10.2 14h3.6"/><circle cx="12" cy="10" r=".7"/>',
    design: fileBase + '<path d="M9 16.8c1.1-3.8 2-5.7 3-5.7s1.9 1.9 3 5.7M9.6 14.7h4.8"/>',
    video: fileBase + '<path class="file-icon-solid" d="m10.1 10.8 5.1 3.2-5.1 3.2Z"/>',
    audio: fileBase + '<path d="M13.8 10.5v4.8a1.6 1.6 0 1 1-1-1.5v-2.6l3.1-.8v4"/>',
    pdf: fileBase + '<path d="M9 16.8v-4.7h1.5a1.4 1.4 0 1 1 0 2.8H9m4.3 1.9v-4.7h1.1a2.35 2.35 0 0 1 0 4.7Z"/>',
    word: fileBase + '<path d="m8.6 12.2 1.1 4.5 1.4-3.2 1.4 3.2 1.1-4.5"/>',
    spreadsheet: fileBase + '<path d="M8.7 12.1h6.6v4.8H8.7Zm2.2 0v4.8m2.2-4.8v4.8m-4.4-2.4h6.6"/>',
    presentation: fileBase + '<rect x="8.6" y="11.5" width="6.8" height="4.8" rx=".6"/><path d="M12 16.3v1.5m-2.2 0h4.4"/>',
    archive: fileBase + '<path d="M10.4 10.2h3.2m-3.2 2.3h3.2m-3.2 2.3h3.2M12 10.2v6.9"/>',
    javascript: fileBase + '<path d="M10.2 11.8v3.6c0 1-.5 1.5-1.4 1.5m3.4-1.1c.5.7 1.1 1 1.8 1 .8 0 1.3-.4 1.3-1 0-1.5-2.7-.8-2.7-2.7 0-.8.7-1.4 1.7-1.4.6 0 1.2.2 1.6.7"/>',
    typescript: fileBase + '<path d="M8.7 12h4.1m-2.1 0v4.8m2-1c.5.7 1.1 1 1.8 1 .8 0 1.3-.4 1.3-1 0-1.5-2.7-.8-2.7-2.7 0-.8.7-1.4 1.7-1.4.6 0 1.2.2 1.6.7"/>',
    python: fileBase + '<path d="M9.2 13.3v-1.1c0-.8.6-1.4 1.4-1.4h2.8c.8 0 1.4.6 1.4 1.4v1.7H10.6c-.8 0-1.4.6-1.4 1.4v1.1c0 .8.6 1.4 1.4 1.4h2.8c.8 0 1.4-.6 1.4-1.4v-1.7"/><circle class="file-icon-solid" cx="11" cy="12.1" r=".45"/><circle class="file-icon-solid" cx="13" cy="16.5" r=".45"/>',
    database: fileBase + '<ellipse cx="12" cy="11.8" rx="3.4" ry="1.5"/><path d="M8.6 11.8v4.4c0 .9 1.5 1.5 3.4 1.5s3.4-.6 3.4-1.5v-4.4m-6.8 2.2c0 .9 1.5 1.5 3.4 1.5s3.4-.6 3.4-1.5"/>',
    sql: fileBase + '<ellipse cx="12" cy="11.8" rx="3.4" ry="1.5"/><path d="M8.6 11.8v4.4c0 .9 1.5 1.5 3.4 1.5s3.4-.6 3.4-1.5v-4.4"/>',
    docker: '<path class="file-icon-fill" d="M5 13.5h14.8c-.5 3.9-3 6.1-7.1 6.1-3.8 0-6.6-1.8-7.7-4.8Z"/><path d="M5 13.5h14.8c-.5 3.9-3 6.1-7.1 6.1-3.8 0-6.6-1.8-7.7-4.8m2.2-2.5h2.6v-2.4H7.2Zm3.1 0h2.6v-2.4h-2.6Zm3.1 0H16v-2.4h-2.6Zm-3.1-2.9h2.6V7h-2.6Zm3.1 0H16V7h-2.6Zm6.4 3.5c.8-.7 1.1-1.5.9-2.4"/>',
    git: '<circle cx="7.2" cy="8" r="1.6"/><circle cx="16.8" cy="8" r="1.6"/><circle cx="12" cy="17" r="1.6"/><path d="M8.8 8h4.8a3.2 3.2 0 0 1 3.2 3.2V13M7.2 9.6v2.1A5.3 5.3 0 0 0 12 17"/>',
    font: fileBase + '<path d="M8.5 16.8 12 10l3.5 6.8M9.8 14.3h4.4"/>',
    ebook: fileBase + '<path d="M8.5 11.2h2.4c.6 0 1.1.5 1.1 1.1v4.9c0-.8-.8-1.4-1.7-1.4H8.5Zm7 0h-2.4c-.6 0-1.1.5-1.1 1.1v4.9c0-.8.8-1.4 1.7-1.4h1.8Z"/>',
    executable: fileBase + '<rect x="8.4" y="11.3" width="7.2" height="5.8" rx="1"/><path d="m9.7 13.2 1.4 1.1-1.4 1.1m2.4 0h1.9"/>',
    'disk-image': fileBase + '<circle cx="12" cy="14" r="3.5"/><circle cx="12" cy="14" r="1"/><path d="M12 10.5v1"/>',
    certificate: fileBase + '<path d="m12 10.4 3 1.2v2.3c0 1.8-1.2 3.2-3 4-1.8-.8-3-2.2-3-4v-2.3Z"/><path d="m10.5 14 1 1 2-2"/>',
    firmware: fileBase + '<rect x="9" y="11" width="6" height="6" rx="1"/><path d="M10.5 9.7v1.3m3-1.3v1.3m-3 6v1.3m3-1.3v1.3M7.7 12.5H9m-1.3 3H9m6-3h1.3m-1.3 3h1.3"/>',
    binary: fileBase + '<path d="M9.2 11.5v5m0-5h1.2c1 0 1.6.5 1.6 1.3 0 .6-.3 1-.9 1.2.8.1 1.2.5 1.2 1.2 0 .8-.7 1.3-1.8 1.3H9.2m4.3-5v5m2-5v5"/>',
    text: fileBase + '<path d="M8.8 11.5h6.4m-6.4 2.5h6.4m-6.4 2.5h4.2"/>',
    markdown: fileBase + '<path d="M8.2 16.5v-5l2 2.5 2-2.5v5m1.2-2.1 1.3 1.4 1.3-1.4"/>',
    log: fileBase + '<path d="M8.8 11.5h6.4m-6.4 2.5h4.4m-4.4 2.5h5.5"/>',
    file: fileBase + '<path d="M9 12h6m-6 2.5h6m-6 2.5h3.8"/>'
  };
  const codeIcon = fileBase + '<path d="m10.2 11.4-2.4 2.5 2.4 2.5m3.6-5 2.4 2.5-2.4 2.5"/>';
  const configIcon = fileBase + '<circle cx="12" cy="14" r="2.2"/><path d="M12 10.5v1.2m0 4.6v1.2m3.5-3.5h-1.2m-4.6 0H8.5"/>';
  const selected = icons[type]
    || (['cpp', 'c', 'header', 'java', 'go', 'rust', 'php', 'ruby', 'shell', 'html', 'style', 'framework', 'build'].includes(type) ? codeIcon : null)
    || (['json', 'yaml', 'xml', 'config'].includes(type) ? configIcon : null)
    || icons.file;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${selected}</svg>`;
}

function fileIconMarkup(file, grid = false) {
  const type = fileVisualType(file);
  const meta = fileTypeMeta(type, file);
  const baseClass = grid ? 'file-grid-icon' : 'file-entry-icon';
  return `<span class="${baseClass} ${baseClass}--${type}" data-file-badge="${escapeHtml(meta.badge)}" aria-hidden="true">${fileIconSvg(type)}</span>`;
}

function fileListName(file) {
  const content = `${fileIconMarkup(file)}<span><span class="table-primary">${escapeHtml(file.name)}</span><span class="table-secondary">${escapeHtml(file.path)}</span></span>`;
  const dragAttributes = fileDragAttributes(file);
  const dragTitle = state.filePermissions?.canModify
    ? file.directory ? 'Kéo sang thư mục khác hoặc kéo ra máy tính để tải dạng ZIP' : 'Kéo sang thư mục khác hoặc kéo ra máy tính để tải tệp'
    : file.directory ? 'Kéo ra máy tính để tải thư mục dạng ZIP' : 'Kéo ra máy tính để tải tệp';
  if (file.directory) return `<button class="file-name file-name-button" type="button" data-file-open="${escapeHtml(file.path)}" ${dragAttributes} title="${dragTitle}">${content}</button>`;
  const preview = filePreviewKind(file);
  return preview
    ? `<button class="file-name file-name-button" type="button" data-file-preview="${preview}" data-file-preview-path="${escapeHtml(file.path)}" aria-label="Mở ${escapeHtml(file.name)}" ${dragAttributes} title="${dragTitle}">${content}</button>`
    : `<span class="file-name" ${dragAttributes} title="${dragTitle}">${content}</span>`;
}

function fileGridCard(file) {
  const type = fileVisualType(file);
  const meta = fileTypeMeta(type, file);
  const sizeDetail = file.directory ? '' : ` · ${formatBytes(file.size)}`;
  const main = `${fileIconMarkup(file, true)}<span class="file-grid-copy"><strong>${escapeHtml(file.name)}</strong><small>${escapeHtml(meta.label + sizeDetail)} · ${escapeHtml(dateTime(file.modifiedAt))}</small></span>`;
  const preview = filePreviewKind(file);
  const dragAttributes = fileDragAttributes(file);
  const dragTitle = state.filePermissions?.canModify
    ? file.directory ? 'Kéo sang thư mục khác hoặc kéo ra máy tính để tải dạng ZIP' : 'Kéo sang thư mục khác hoặc kéo ra máy tính để tải tệp'
    : file.directory ? 'Kéo ra máy tính để tải thư mục dạng ZIP' : 'Kéo ra máy tính để tải tệp';
  const content = file.directory
    ? `<button class="file-grid-main" type="button" data-file-open="${escapeHtml(file.path)}" aria-label="Mở thư mục ${escapeHtml(file.name)}" ${dragAttributes} title="${dragTitle}">${main}</button>`
    : preview
      ? `<button class="file-grid-main" type="button" data-file-preview="${preview}" data-file-preview-path="${escapeHtml(file.path)}" aria-label="Mở ${escapeHtml(file.name)}" ${dragAttributes} title="${dragTitle}">${main}</button>`
      : `<div class="file-grid-main" ${dragAttributes} title="${dragTitle}">${main}</div>`;
  const folderAttributes = file.directory
    ? `data-file-directory="${escapeHtml(file.path)}" data-file-drop-directory="${escapeHtml(file.path)}" data-file-drop-name="${escapeHtml(file.name)}"`
    : '';
  const highlighted = normalizeFilePath(file.path) === normalizeFilePath(state.fileHighlightPath || '');
  return `<article class="file-grid-card ${highlighted ? 'is-file-highlighted' : ''}" data-file-item-path="${escapeHtml(file.path)}" ${folderAttributes} ${fileDragAttributes(file)}>
    ${content}
    ${fileMoreButton(file)}
  </article>`;
}

function currentFileVolume() {
  if (isClientFileVolume()) {
    return clientDriveRootHandle ? { id: 'client', label: clientDriveLabel || clientDriveRootHandle.name || 'Ổ máy này', kind: 'client', writable: true } : null;
  }
  return state.fileVolumes.find((volume) => volume.id === state.fileVolumeId) || null;
}

function renderFileVolumes() {
  const select = $('#file-volume-select');
  const connectButton = $('#connect-client-drive');
  if (!select) return;
  const options = state.fileVolumes.map((volume) => {
    const prefix = volume.kind === 'server-usb' ? 'USB server · ' : '';
    const capacity = volume.totalBytes ? ` · trống ${formatBytes(volume.availableBytes)}` : '';
    return `<option value="${escapeHtml(volume.id)}">${escapeHtml(prefix + volume.label + capacity)}</option>`;
  });
  if (clientDriveRootHandle) {
    options.push(`<option value="client">Máy này · ${escapeHtml(clientDriveLabel || clientDriveRootHandle.name || 'Ổ đĩa đã chọn')}</option>`);
  }
  select.innerHTML = options.join('');
  if (![...select.options].some((option) => option.value === state.fileVolumeId)) state.fileVolumeId = 'samba';
  select.value = state.fileVolumeId;
  if (connectButton) {
    const supported = window.isSecureContext && typeof window.showDirectoryPicker === 'function';
    connectButton.disabled = !supported;
    connectButton.title = supported
      ? 'Cấp quyền truy cập một ổ đĩa hoặc thư mục trên máy này'
      : 'Tính năng ổ đĩa client cần HTTPS và trình duyệt Chromium hỗ trợ File System Access API';
  }
}

async function loadFileVolumes(quiet = false) {
  try {
    const data = await api('/api/storage/volumes');
    state.fileVolumes = Array.isArray(data.items) ? data.items : [];
    if (!state.fileVolumes.some((volume) => volume.id === state.fileVolumeId) && !isClientFileVolume()) {
      state.fileVolumeId = 'samba';
      state.filePath = '';
    }
    renderFileVolumes();
    return true;
  } catch (error) {
    if (!quiet) toast(error.message);
    return false;
  }
}

function stopFileVolumePolling() {
  if (fileVolumePollingTimer) window.clearInterval(fileVolumePollingTimer);
  fileVolumePollingTimer = null;
}

function startFileVolumePolling() {
  stopFileVolumePolling();
  fileVolumePollingTimer = window.setInterval(async () => {
    if (!isMounted('files') || document.hidden) return;
    const previousIds = state.fileVolumes.map((volume) => volume.id).join('|');
    const currentVolumeId = state.fileVolumeId;
    const loaded = await loadFileVolumes(true);
    if (!loaded) return;
    const nextIds = state.fileVolumes.map((volume) => volume.id).join('|');
    if (currentVolumeId !== 'client' && !state.fileVolumes.some((volume) => volume.id === currentVolumeId)) {
      state.fileVolumeId = 'samba';
      state.filePath = '';
      updateFileLocation('', 'replace');
      await loadFiles('');
      toast('Ổ đĩa đã được tháo. Đã chuyển về Samba Workspace.');
    } else if (previousIds !== nextIds) {
      renderFileVolumes();
    }
  }, 15000);
}

async function connectClientDrive() {
  if (!window.isSecureContext || typeof window.showDirectoryPicker !== 'function') {
    toast('Ổ đĩa client cần mở Remotee qua HTTPS bằng Chrome hoặc Edge.');
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ id: 'remotee-client-drive', mode: 'readwrite' });
    clientDriveRootHandle = handle;
    clientDriveLabel = handle.name || 'Ổ máy này';
    clientDriveHandles.clear();
    state.fileVolumeId = 'client';
    state.fileVolumeKind = 'client';
    state.filePath = '';
    renderFileVolumes();
    updateFileLocation('', 'push');
    await loadFiles('');
    toast(`Đã kết nối “${clientDriveLabel}” trên máy này.`, 'success');
  } catch (error) {
    if (error?.name !== 'AbortError') toast(`Không thể kết nối ổ đĩa client: ${error.message || error}`);
  }
}

async function clientDirectoryHandle(path = '') {
  if (!clientDriveRootHandle) throw new Error('Ổ đĩa client chưa được kết nối.');
  let directory = clientDriveRootHandle;
  for (const part of normalizeFilePath(path).split('/').filter(Boolean)) {
    directory = await directory.getDirectoryHandle(part);
  }
  return directory;
}

async function clientEntryHandle(path) {
  const normalized = normalizeFilePath(path);
  const cached = clientDriveHandles.get(normalized);
  if (cached) return cached;
  const parent = await clientDirectoryHandle(parentDirectory(normalized));
  const name = normalized.split('/').filter(Boolean).pop();
  const item = state.files.find((file) => file.path === normalized);
  if (!name || !item) throw new Error('Không tìm thấy tệp hoặc thư mục trên ổ client.');
  return item.directory ? parent.getDirectoryHandle(name) : parent.getFileHandle(name);
}

async function downloadClientFile(path) {
  try {
    const handle = await clientEntryHandle(path);
    if (handle.kind !== 'file') throw new Error('Chỉ hỗ trợ tải từng tệp từ ổ client.');
    const file = await handle.getFile();
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    closeFileActionMenu();
  } catch (error) { toast(error.message); }
}

async function createClientDirectory(path, name) {
  const parent = await clientDirectoryHandle(path);
  try {
    await parent.getDirectoryHandle(name);
    throw new Error('Tên này đã tồn tại trong thư mục.');
  } catch (error) {
    if (error?.name !== 'NotFoundError') throw error;
  }
  await parent.getDirectoryHandle(name, { create: true });
}

async function deleteClientEntry(path) {
  const normalized = normalizeFilePath(path);
  const parent = await clientDirectoryHandle(parentDirectory(normalized));
  const name = normalized.split('/').filter(Boolean).pop();
  if (!name) throw new Error('Không thể xoá thư mục gốc của ổ client.');
  await parent.removeEntry(name, { recursive: true });
}

async function loadClientFiles(path = state.filePath) {
  const requestedPath = normalizeFilePath(path);
  const directory = await clientDirectoryHandle(requestedPath);
  const files = [];
  clientDriveHandles.clear();
  for await (const [name, handle] of directory.entries()) {
    const relativePath = joinedFilePath(requestedPath, name);
    clientDriveHandles.set(relativePath, handle);
    if (handle.kind === 'directory') {
      files.push({ name, path: relativePath, directory: true, size: 0, modifiedAt: '' });
      continue;
    }
    try {
      const file = await handle.getFile();
      files.push({ name, path: relativePath, directory: false, size: file.size, modifiedAt: new Date(file.lastModified).toISOString() });
    } catch (_) {
      files.push({ name, path: relativePath, directory: false, size: 0, modifiedAt: '' });
    }
  }
  files.sort((left, right) => Number(right.directory) - Number(left.directory) || left.name.localeCompare(right.name, 'vi'));
  state.files = files;
  state.fileHasMore = false;
  state.fileNextOffset = files.length;
  state.filePath = requestedPath;
  state.fileVolumeKind = 'client';
  state.filePermissions = { canModify: true, canShare: false };
  $('#file-root').textContent = `Máy này · ${clientDriveLabel || clientDriveRootHandle.name}`;
  renderFiles();
  return true;
}

async function selectFileVolume(volumeId) {
  if (volumeId === 'client' && !clientDriveRootHandle) {
    await connectClientDrive();
    return;
  }
  const volume = volumeId === 'client' ? currentFileVolume() : state.fileVolumes.find((item) => item.id === volumeId);
  if (!volume) {
    toast('Ổ đĩa không còn được kết nối.');
    await loadFileVolumes(true);
    return;
  }
  state.fileVolumeId = volumeId;
  state.fileVolumeKind = volume.kind;
  state.filePath = '';
  renderFileVolumes();
  updateFileLocation('', 'push');
  await loadFiles('');
}

async function loadFileWorkspace() {
  await loadFileVolumes(true);
  startFileVolumePolling();
  if (state.fileVolumeId === 'client' && !clientDriveRootHandle) {
    state.fileVolumeId = 'samba';
    state.filePath = '';
    updateFileLocation('', 'replace');
  }
  renderFileVolumes();
  await loadFiles(state.filePath);
}

let fileHighlightTimer = null;

function clearFileHighlight() {
  if (fileHighlightTimer) window.clearTimeout(fileHighlightTimer);
  fileHighlightTimer = null;
  state.fileHighlightPath = '';
  $$('[data-file-item-path].is-file-highlighted').forEach((item) => {
    item.classList.remove('is-file-highlighted');
    item.removeAttribute('aria-current');
  });
}

function applyFileHighlight() {
  const targetPath = normalizeFilePath(state.fileHighlightPath || '');
  if (!targetPath || !isMounted('files')) return false;
  const items = $$('[data-file-item-path]');
  const matches = items.filter((item) => normalizeFilePath(item.dataset.fileItemPath || '') === targetPath);
  items.forEach((item) => {
    const selected = matches.includes(item);
    item.classList.toggle('is-file-highlighted', selected);
    if (selected) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
  if (!matches.length) return false;
  const target = matches.find((item) => item.offsetParent !== null) || matches[0];
  window.requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: uiSettings.reduceMotion ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
  });
  if (fileHighlightTimer) window.clearTimeout(fileHighlightTimer);
  fileHighlightTimer = window.setTimeout(() => {
    if (normalizeFilePath(state.fileHighlightPath || '') !== targetPath) return;
    state.fileHighlightPath = '';
    matches.forEach((item) => {
      item.classList.remove('is-file-highlighted');
      item.removeAttribute('aria-current');
    });
    fileHighlightTimer = null;
  }, 9000);
  return true;
}

async function revealFileLocation(path, options = {}) {
  const targetPath = normalizeFilePath(path);
  if (!targetPath) return false;
  const directory = Boolean(options.directory);
  const parentPath = parentDirectory(targetPath);
  state.fileHighlightPath = targetPath;
  if (!isMounted('files')) {
    await navigate('files', { filePath: parentPath, fileVolumeId: options.fileVolumeId || 'samba' });
  } else {
    if ((options.fileVolumeId || 'samba') !== state.fileVolumeId) {
      state.fileVolumeId = options.fileVolumeId || 'samba';
      state.fileVolumeKind = 'samba';
    }
    await openDirectory(parentPath, { history: options.history || 'push', preserveHighlight: true });
  }
  const highlighted = applyFileHighlight();
  if (!highlighted && directory) {
    toast('Đã mở thư mục chứa mục được chọn, nhưng mục không còn tồn tại.', 'warning');
  }
  return highlighted;
}

window.revealFileLocation = revealFileLocation;

function renderFiles() {
  if (!isMounted('files')) return;
  closeFileActionMenu();
  const canModify = Boolean(state.filePermissions?.canModify);
  const gridMode = state.fileViewMode === 'grid';
  $('#file-count').textContent = `${state.files.length}${state.fileHasMore ? '+' : ''} mục`;
  $('#file-mode').textContent = canModify ? 'Có thể quản lý' : 'Chỉ xem và tải xuống';
  $('#file-new-folder-button').classList.toggle('hidden', !canModify);
  $('#folder-upload-button').classList.toggle('hidden', !canModify);
  $('#file-upload-button').classList.toggle('hidden', !canModify);
  renderFileClipboardActions();
  $('#file-up-button').disabled = !state.filePath;
  $('#files-list-view').classList.toggle('hidden', gridMode);
  $('#files-grid-view').classList.toggle('hidden', !gridMode);
  $$('[data-file-view]').forEach((button) => {
    const selected = button.dataset.fileView === state.fileViewMode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  renderFileBreadcrumb();

  $('#files-table').innerHTML = state.files.length ? state.files.map((file) => {
    const kind = file.directory ? 'Thư mục' : 'Tệp';
    const highlighted = normalizeFilePath(file.path) === normalizeFilePath(state.fileHighlightPath || '');
    const folderAttributes = file.directory
      ? `data-file-directory="${escapeHtml(file.path)}" data-file-drop-directory="${escapeHtml(file.path)}" data-file-drop-name="${escapeHtml(file.name)}"`
      : '';
    return `<tr class="${highlighted ? 'is-file-highlighted' : ''}" data-file-item-path="${escapeHtml(file.path)}" ${folderAttributes} ${fileDragAttributes(file)}><td>${fileListName(file)}</td><td>${escapeHtml(kind)}</td><td>${file.directory ? '–' : escapeHtml(formatBytes(file.size))}</td><td>${escapeHtml(dateTime(file.modifiedAt))}</td><td class="file-menu-cell">${fileMoreButton(file)}</td></tr>`;
  }).join('') : '<tr><td colspan="5" class="empty-state">Thư mục này đang trống.</td></tr>';

  $('#files-grid').innerHTML = state.files.length
    ? state.files.map(fileGridCard).join('')
    : '<div class="file-grid-empty"><span aria-hidden="true">▤</span><strong>Thư mục này đang trống</strong><p>Tải tệp lên hoặc tạo thư mục mới để bắt đầu.</p></div>';
  if (state.fileHasMore) {
    $('#files-table').insertAdjacentHTML('beforeend', '<tr><td colspan="5" class="file-load-more-cell"><button class="button button-secondary button-small" type="button" data-file-load-more>Tải thêm mục</button></td></tr>');
    $('#files-grid').insertAdjacentHTML('beforeend', '<button class="file-load-more-card" type="button" data-file-load-more><span aria-hidden="true">＋</span><strong>Tải thêm</strong><small>Hiển thị các mục tiếp theo</small></button>');
  }
  restoreTransferPanel();
  applyFileHighlight();
}

async function loadFiles(path = state.filePath, options = {}) {
  const requestedPath = normalizeFilePath(path);
  const append = Boolean(options.append) && requestedPath === normalizeFilePath(state.filePath);
  const offset = append ? state.fileNextOffset : 0;
  const requestVersion = ++fileDirectoryRequestVersion;
  if (isClientFileVolume()) {
    const loaded = await loadClientFiles(requestedPath);
    return requestVersion === fileDirectoryRequestVersion && isMounted('files') ? loaded : false;
  }
  const data = await api(fileApiUrl('/api/files', {
    path: requestedPath,
    limit: state.filePageSize,
    offset
  }));
  if (requestVersion !== fileDirectoryRequestVersion || !isMounted('files')) return false;
  const nextItems = Array.isArray(data.items) ? data.items : [];
  state.files = append ? [...state.files, ...nextItems] : nextItems;
  state.fileHasMore = Boolean(data.hasMore);
  state.fileNextOffset = offset + nextItems.length;
  state.filePath = normalizeFilePath(data.path || '');
  state.fileVolumeId = data.volume || state.fileVolumeId;
  state.fileVolumeKind = data.volumeKind || currentFileVolume()?.kind || 'samba';
  state.filePermissions = { canModify: data.canModify, canShare: data.canShare };
  $('#file-root').textContent = data.root || currentFileVolume()?.label || 'Samba Workspace';
  renderFileVolumes();
  renderFiles();
  return true;
}

async function openDirectory(path, options = {}) {
  const targetPath = normalizeFilePath(path);
  const historyMode = options.history || 'push';
  if (!options.preserveHighlight) clearFileHighlight();
  try {
    const loaded = await loadFiles(targetPath);
    if (!loaded) return;
    if (historyMode !== 'none') updateFileLocation(state.filePath, historyMode);
    if (options.preserveHighlight) applyFileHighlight();
  } catch (error) {
    if (historyMode === 'none') updateFileLocation(state.filePath, 'replace');
    toast(error.message);
  }
}


function fileInfoStatusLabel(status) {
  return ({ active: 'Đang hoạt động', expired: 'Đã hết hạn', revoked: 'Đã thu hồi' })[status] || status;
}

function fileInfoStatusClass(status) {
  return status === 'active' ? 'active-pill' : status === 'expired' ? 'file-share-expired' : 'inactive-pill';
}

function fileInfoShareUrl(share) {
  return share?.sharePath ? new URL(share.sharePath, window.location.origin).toString() : '';
}

function fileInfoMetadataRow(label, value, hint = '') {
  return `<div><dt>${escapeHtml(label)}</dt><dd><strong>${escapeHtml(value || '–')}</strong>${hint ? `<small>${escapeHtml(hint)}</small>` : ''}</dd></div>`;
}

function fileInfoShareCard(share) {
  const url = fileInfoShareUrl(share);
  const active = share.status === 'active';
  const privateShare = share.accessScope === 'users';
  const firmwareShare = share.source === 'firmware';
  const lastDownload = share.lastDownloadedAt ? dateTime(share.lastDownloadedAt) : 'Chưa có lượt tải';
  const statusDetail = share.status === 'revoked' && share.revokedAt
    ? `Thu hồi ${dateTime(share.revokedAt)}`
    : `Hết hạn ${dateTime(share.expiresAt)}`;
  const audience = privateShare
    ? `${Number(share.recipientCount) || 0} tài khoản${share.recipientNames ? ` · ${share.recipientNames}` : ''}`
    : 'Bất kỳ ai nhận được link';
  return `<article class="file-info-share-card ${active ? 'is-active' : ''}" data-file-info-share-token="${escapeHtml(share.token)}">
    <div class="file-info-share-card-heading"><div><span class="state-pill ${fileInfoStatusClass(share.status)}">${escapeHtml(fileInfoStatusLabel(share.status))}</span><span class="state-pill ${privateShare ? 'file-share-private' : 'file-share-public'}">${privateShare ? 'Riêng tư' : 'Công khai'}</span><strong>${escapeHtml(share.createdByName || 'Tài khoản đã xoá')}</strong></div><small>${escapeHtml(statusDetail)}</small></div>
    <p class="file-info-share-audience">${escapeHtml(audience)}</p>
    ${active ? `<div class="file-info-share-url"><input value="${escapeHtml(url)}" readonly aria-label="Link chia sẻ"><button class="button button-secondary button-small" type="button" data-file-info-copy-share="${escapeHtml(share.token)}">Sao chép</button></div>` : ''}
    <div class="file-info-share-stats">
      <div><span>Lượt tải</span><strong>${Number(share.downloadCount) || 0}</strong></div>
      <div><span>Tải gần nhất</span><strong>${escapeHtml(lastDownload)}</strong></div>
      <div><span>Ngày tạo</span><strong>${escapeHtml(dateTime(share.createdAt))}</strong></div>
    </div>
    ${active ? `<div class="file-info-share-actions"><button class="button button-secondary button-small" type="button" data-drive-share-qr="${escapeHtml(share.token)}">QR code</button>${firmwareShare ? '' : `<button class="button button-secondary button-small" type="button" data-drive-share-settings="${escapeHtml(share.token)}">Tuỳ chỉnh</button>`}${share.canRevoke ? `<button class="button button-danger button-small" type="button" data-file-info-revoke-share="${escapeHtml(share.token)}">Thu hồi link</button>` : ''}</div>` : ''}
  </article>`;
}

function renderFileInfo(data) {
  const item = data.item || {};
  fileInfoState = { path: item.path || fileInfoState?.path || '', data };
  const iconType = fileVisualType(item);
  $('#file-info-icon').innerHTML = fileIconSvg(iconType);
  $('#file-info-icon').className = `file-info-icon file-info-icon--${iconType}`;
  $('#file-info-name').textContent = item.name || 'Không rõ tên';
  $('#file-info-path').textContent = item.path || '/';
  $('#file-info-type-badge').textContent = item.directory ? 'Thư mục' : 'Tệp';
  $('#file-info-type-badge').className = `state-pill ${item.directory ? 'file-info-directory-pill' : 'active-pill'}`;

  const sizeHint = item.statisticsComplete === false ? 'Một số mục không thể đọc nên số liệu có thể chưa đầy đủ.' : '';
  const typeText = item.directory
    ? 'Thư mục'
    : item.extension ? `Tệp ${String(item.extension).replace(/^\./, '').toUpperCase()}` : 'Tệp không có phần mở rộng';
  const rows = [
    fileInfoMetadataRow('Loại', typeText),
    fileInfoMetadataRow('Dung lượng', formatBytes(Number(item.size) || 0), sizeHint),
    item.directory ? fileInfoMetadataRow('Nội dung', `${Number(item.fileCount) || 0} tệp · ${Number(item.directoryCount) || 0} thư mục con`) : '',
    fileInfoMetadataRow('Cập nhật gần nhất', dateTime(item.modifiedAt)),
    fileInfoMetadataRow('Thay đổi metadata', dateTime(item.metadataChangedAt)),
    fileInfoMetadataRow('Quyền truy cập', item.permissions || '–', 'Quyền Unix trên máy chủ'),
    fileInfoMetadataRow('Chủ sở hữu', `UID ${item.ownerUid ?? '–'} · GID ${item.ownerGid ?? '–'}`),
    fileInfoMetadataRow('Định danh', item.identity || '–', 'Thiết bị:inode dùng để xác thực link chia sẻ')
  ].filter(Boolean);
  $('#file-info-metadata').innerHTML = rows.join('');

  const canManageShares = Boolean(data.canManageShares);
  $('#file-info-create-share-controls').classList.toggle('hidden', !canManageShares);
  const shares = Array.isArray(data.shares) ? data.shares : [];
  const activeCount = Number(data.activeShareCount) || 0;
  $('#file-info-share-summary').textContent = canManageShares
    ? activeCount > 0
      ? `${activeCount} link đang hoạt động · ${shares.length} bản ghi trong lịch sử`
      : shares.length ? `Không có link đang hoạt động · ${shares.length} bản ghi trong lịch sử` : 'Chưa tạo link chia sẻ.'
    : 'Vai trò hiện tại không có quyền tạo hoặc quản lý link công khai.';
  $('#file-info-share-list').innerHTML = canManageShares
    ? shares.length ? shares.map(fileInfoShareCard).join('') : '<div class="file-info-share-empty"><span>⌁</span><strong>Chưa có link chia sẻ</strong><p>Tạo link để cho phép tải tệp hoặc duyệt thư mục mà không cần đăng nhập.</p></div>'
    : '<div class="file-info-share-empty"><span>⊘</span><strong>Không có quyền quản lý link</strong><p>Bạn vẫn có thể xem thông tin tệp và tải nội dung được cấp quyền.</p></div>';

  $('#file-info-loading').classList.add('hidden');
  $('#file-info-content').classList.remove('hidden');
}

async function loadFileInfo(path, quiet = false) {
  const version = ++fileInfoRequestVersion;
  if (!quiet) {
    $('#file-info-loading').classList.remove('hidden');
    $('#file-info-content').classList.add('hidden');
  }
  try {
    let data;
    if (isClientFileVolume()) {
      const listed = state.files.find((item) => item.path === path);
      const handle = await clientEntryHandle(path);
      let size = 0;
      let modifiedAt = '';
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        size = file.size;
        modifiedAt = new Date(file.lastModified).toISOString();
      }
      data = {
        item: {
          name: listed?.name || handle.name,
          path,
          directory: handle.kind === 'directory',
          type: handle.kind,
          extension: handle.kind === 'file' ? `.${fileNameExtension(handle.name)}` : '',
          permissions: 'Quyền đọc/ghi do trình duyệt cấp',
          ownerUid: 'client', ownerGid: 'client',
          identity: `client:${clientDriveLabel}:${path}`,
          metadataChangedAt: modifiedAt,
          modifiedAt,
          size,
          fileCount: handle.kind === 'file' ? 1 : 0,
          directoryCount: 0,
          statisticsComplete: handle.kind === 'file'
        },
        canManageShares: false,
        activeShareCount: 0,
        shares: []
      };
    } else {
      data = await api(fileApiUrl('/api/files/info', { path }));
    }
    if (version !== fileInfoRequestVersion || $('#file-info-modal').classList.contains('hidden')) return;
    renderFileInfo(data);
  } catch (error) {
    if (version !== fileInfoRequestVersion) return;
    if (!quiet) closeFileInfoModal();
    toast(error.message);
  }
}

function openFileInfo(path) {
  const file = state.files.find((item) => item.path === path);
  if (!file) return;
  closeFileActionMenu();
  fileInfoState = { path, data: null };
  $('#file-info-title').textContent = `Thông tin ${file.directory ? 'thư mục' : 'tệp'}`;
  $('#file-info-modal').classList.remove('hidden');
  loadFileInfo(path);
}

function closeFileInfoModal() {
  fileInfoRequestVersion += 1;
  fileInfoState = null;
  $('#file-info-modal').classList.add('hidden');
}

function createFileInfoShare() {
  const path = fileInfoState?.path;
  if (!path) return;
  openShareModal(path);
}

async function copyFileInfoShare(token) {
  const share = fileInfoState?.data?.shares?.find((item) => item.token === token);
  const url = fileInfoShareUrl(share);
  if (!url) return;
  try {
    await writeClipboardText(url);
    toast('Đã sao chép link chia sẻ.', 'success');
  } catch (_) { toast('Không thể sao chép link chia sẻ.'); }
}

async function revokeFileInfoShare(token) {
  const path = fileInfoState?.path;
  if (!token || !path || !await confirmAction({ title: 'Thu hồi link chia sẻ', message: 'Link này sẽ ngừng hoạt động ngay lập tức.', confirmText: 'Thu hồi link', tone: 'danger' })) return;
  const button = $(`[data-file-info-revoke-share="${CSS.escape(token)}"]`);
  if (button) button.disabled = true;
  try {
    await api(`/api/file-shares?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
    await loadFileInfo(path, true);
    toast('Đã thu hồi link chia sẻ.', 'success');
  } catch (error) {
    if (button) button.disabled = false;
    toast(error.message);
  }
}

function fileShareHistoryDisplayName(path = '') {
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  return parts.pop() || 'Samba Workspace';
}

function fileShareHistoryCard(share) {
  const active = share.status === 'active';
  const privateShare = share.accessScope === 'users';
  const firmwareShare = share.source === 'firmware';
  const url = fileInfoShareUrl(share);
  const path = normalizeFilePath(share.path || '');
  const displayName = fileShareHistoryDisplayName(path);
  const statusDetail = share.status === 'revoked' && share.revokedAt
    ? `Thu hồi ${dateTime(share.revokedAt)}`
    : `Hết hạn ${dateTime(share.expiresAt)}`;
  const audience = privateShare
    ? `${Number(share.recipientCount) || 0} tài khoản${share.recipientNames ? ` · ${share.recipientNames}` : ''}`
    : 'Bất kỳ ai nhận được link';
  const lastDownload = share.lastDownloadedAt ? dateTime(share.lastDownloadedAt) : 'Chưa có lượt tải';
  return `<article class="file-share-history-card ${active ? 'is-active' : ''}" data-file-share-history-token="${escapeHtml(share.token)}">
    <header class="file-share-history-card-heading">
      <div class="file-share-history-badges"><span class="state-pill ${fileInfoStatusClass(share.status)}">${escapeHtml(fileInfoStatusLabel(share.status))}</span><span class="state-pill ${privateShare ? 'file-share-private' : 'file-share-public'}">${privateShare ? 'Riêng tư' : 'Công khai'}</span></div>
      <time>${escapeHtml(statusDetail)}</time>
    </header>
    <div class="file-share-history-main">
      <span class="file-share-history-icon" aria-hidden="true">${uiIcon('file')}</span>
      <div class="file-share-history-file-copy"><strong>${escapeHtml(displayName)}</strong><small title="${escapeHtml(path)}">${escapeHtml(path || '/')}</small><p><span aria-hidden="true">◎</span>${escapeHtml(audience)}</p></div>
      ${active ? `<div class="file-share-history-link-actions"><a class="button button-secondary button-small" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Mở link</a><button class="button button-secondary button-small" type="button" data-drive-share-qr="${escapeHtml(share.token)}">QR</button>${firmwareShare ? '' : `<button class="button button-secondary button-small" type="button" data-drive-share-settings="${escapeHtml(share.token)}">Tuỳ chỉnh</button>`}${share.canRevoke ? `<button class="button button-danger button-small" type="button" data-file-share-history-revoke="${escapeHtml(share.token)}">Tắt chia sẻ</button>` : ''}</div>` : ''}
    </div>
    ${active ? `<div class="file-share-history-url"><input value="${escapeHtml(url)}" readonly aria-label="Link chia sẻ ${escapeHtml(displayName)}"><button class="file-share-history-copy-icon" type="button" data-file-share-history-copy="${escapeHtml(share.token)}" aria-label="Sao chép link" title="Sao chép link">⧉</button></div>` : ''}
    <div class="file-share-history-stats">
      <div><span class="file-share-history-stat-icon" aria-hidden="true">↓</span><span><small>Lượt tải</small><strong>${Number(share.downloadCount) || 0}</strong></span></div>
      <div><span class="file-share-history-stat-icon" aria-hidden="true">${uiIcon('clock')}</span><span><small>Tải gần nhất</small><strong>${escapeHtml(lastDownload)}</strong></span></div>
      <div><span class="file-share-history-stat-icon" aria-hidden="true">${uiIcon('calendar')}</span><span><small>Ngày tạo</small><strong>${escapeHtml(dateTime(share.createdAt))}</strong></span></div>
    </div>
  </article>`;
}

function renderFileShareHistory() {
  const list = $('#file-share-history-list');
  if (!list) return;
  const query = ($('#file-share-history-search')?.value || '').trim().toLocaleLowerCase('vi');
  const status = $('#file-share-history-status')?.value || 'all';
  const filtered = fileShareHistory.filter((share) => {
    if (status !== 'all' && share.status !== status) return false;
    if (!query) return true;
    return `${share.path || ''} ${share.recipientNames || ''} ${share.token || ''}`.toLocaleLowerCase('vi').includes(query);
  });
  const activeCount = fileShareHistory.filter((share) => share.status === 'active').length;
  const summary = $('#file-share-history-summary');
  if (summary) {
    const filterText = filtered.length !== fileShareHistory.length ? ` · ${filtered.length} kết quả đang hiển thị` : '';
    summary.textContent = `${activeCount} link đang hoạt động · ${fileShareHistory.length} link của tài khoản${filterText}`;
  }
  list.innerHTML = filtered.length
    ? filtered.map(fileShareHistoryCard).join('')
    : `<div class="file-info-share-empty"><span>⌁</span><strong>${fileShareHistory.length ? 'Không tìm thấy link phù hợp' : 'Chưa có lịch sử chia sẻ'}</strong><p>${fileShareHistory.length ? 'Thử đổi từ khoá hoặc bộ lọc trạng thái.' : 'Các link bạn tạo từ Samba Workspace sẽ xuất hiện tại đây.'}</p></div>`;
}

async function loadFileShareHistory(quiet = false) {
  const version = ++fileShareHistoryRequestVersion;
  if (!quiet && $('#file-share-history-list')) {
    $('#file-share-history-list').innerHTML = '<div class="file-info-share-empty"><span class="upload-spinner" aria-hidden="true"></span><strong>Đang tải lịch sử chia sẻ…</strong></div>';
  }
  try {
    const data = await api('/api/file-shares');
    if (version !== fileShareHistoryRequestVersion || $('#file-share-history-modal')?.classList.contains('hidden')) return;
    fileShareHistory = Array.isArray(data.shares) ? data.shares : [];
    renderFileShareHistory();
  } catch (error) {
    if (version !== fileShareHistoryRequestVersion) return;
    if ($('#file-share-history-list')) $('#file-share-history-list').innerHTML = `<div class="file-info-share-empty"><span>!</span><strong>Không thể tải lịch sử chia sẻ</strong><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function openFileShareHistory() {
  closeFileActionMenu();
  $('#file-share-history-search').value = '';
  $('#file-share-history-status').value = 'all';
  $('#file-share-history-modal').classList.remove('hidden');
  loadFileShareHistory();
  setTimeout(() => $('#file-share-history-search')?.focus(), 20);
}

function closeFileShareHistory() {
  fileShareHistoryRequestVersion += 1;
  $('#file-share-history-modal')?.classList.add('hidden');
}

async function copyFileShareHistoryLink(token) {
  const share = fileShareHistory.find((item) => item.token === token);
  const url = fileInfoShareUrl(share);
  if (!url) return;
  try {
    await writeClipboardText(url);
    toast('Đã sao chép link chia sẻ.', 'success');
  } catch (_) { toast('Không thể sao chép link chia sẻ.'); }
}

async function revokeFileShareHistoryLink(token) {
  const share = fileShareHistory.find((item) => item.token === token);
  if (!share || share.status !== 'active' || !await confirmAction({ title: 'Tắt chia sẻ link', message: `Tắt chia sẻ link của “${fileShareHistoryDisplayName(share.path)}”?`, detail: 'Link sẽ ngừng hoạt động ngay lập tức.', confirmText: 'Tắt chia sẻ', tone: 'danger' })) return;
  const button = $(`[data-file-share-history-revoke="${CSS.escape(token)}"]`);
  if (button) button.disabled = true;
  try {
    await api(`/api/file-shares?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
    await loadFileShareHistory(true);
    if (fileInfoState?.path && !$('#file-info-modal')?.classList.contains('hidden')) await loadFileInfo(fileInfoState.path, true);
    toast('Đã tắt chia sẻ link.', 'success');
  } catch (error) {
    if (button) button.disabled = false;
    toast(error.message);
  }
}

function openFileModal(mode, file = null) {
  const rename = mode === 'rename';
  $('#file-modal-mode').value = mode;
  $('#file-modal-path').value = file?.path || state.filePath || '';
  $('#file-modal-title').textContent = rename ? `Đổi tên ${file.name}` : 'Tạo thư mục';
  $('#file-name-label').firstChild.textContent = rename ? 'Tên mới' : 'Tên thư mục';
  $('#file-name').value = rename ? file.name : '';
  $('#file-name').placeholder = rename ? 'Tên mới' : 'Ví dụ: tai-lieu';
  $('#save-file-button').textContent = rename ? 'Lưu tên mới' : 'Tạo thư mục';
  $('#file-modal').classList.remove('hidden');
  setTimeout(() => $('#file-name').focus(), 20);
}

function closeFileModal() { $('#file-modal').classList.add('hidden'); }

async function saveFile(event) {
  event.preventDefault();
  const mode = $('#file-modal-mode').value;
  const name = $('#file-name').value.trim();
  const path = $('#file-modal-path').value;
  const button = $('#save-file-button');
  button.disabled = true;
  try {
    if (mode === 'rename') {
      if (isClientFileVolume()) throw new Error('Trình duyệt chưa hỗ trợ đổi tên trực tiếp trên ổ client trong phiên bản này.');
      await api(fileApiUrl('/api/files'), { method: 'PUT', body: JSON.stringify({ path, name }) });
      toast('Đã đổi tên.', 'success');
    } else {
      if (isClientFileVolume()) await createClientDirectory(path, name);
      else await api(fileApiUrl('/api/files/directories'), { method: 'POST', body: JSON.stringify({ path, name }) });
      toast('Đã tạo thư mục.', 'success');
    }
    closeFileModal();
    await loadFiles();
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
}

async function deleteFile(path) {
  const file = state.files.find((item) => item.path === path);
  const name = file?.name || path;
  const sambaTrash = !isClientFileVolume() && state.fileVolumeId === 'samba';
  const detail = file?.directory ? (sambaTrash ? ' Thư mục và mọi nội dung bên trong sẽ được chuyển vào thùng rác.' : ' Thư mục và mọi nội dung bên trong sẽ bị xoá.') : '';
  if (!await confirmAction({ title: sambaTrash ? 'Chuyển vào thùng rác' : 'Xoá nội dung', message: `${sambaTrash ? 'Chuyển' : 'Xoá'} “${name}”${sambaTrash ? ' vào thùng rác' : ''}?`, detail: detail.trim(), confirmText: sambaTrash ? 'Chuyển vào thùng rác' : 'Xoá', tone: sambaTrash ? 'warning' : 'danger' })) return;
  try {
    if (isClientFileVolume()) await deleteClientEntry(path);
    else await api(fileApiUrl('/api/files', { path }), { method: 'DELETE' });
    toast(state.fileVolumeId === 'samba' && !isClientFileVolume() ? 'Đã chuyển vào thùng rác.' : 'Đã xoá.', 'success');
    await loadFiles();
  } catch (error) { toast(error.message); }
}

let activeUploadSession = null;
let activeArchiveJob = null;
let archiveStatusTimer = null;
let fileDropDepth = 0;
let activeFileDragElement = null;
let activeFileDropTarget = null;
let activeServerFileDrag = null;
const droppedFileRelativePaths = new WeakMap();

function writeTransferState(transfer) {
  try { window.sessionStorage.setItem(transferStateStorageKey, JSON.stringify({ ...transfer, updatedAt: Date.now() })); } catch (_) { /* Transfer status persistence is optional. */ }
}

function readTransferState() {
  try {
    const transfer = JSON.parse(window.sessionStorage.getItem(transferStateStorageKey) || 'null');
    if (!transfer || !['upload', 'download', 'archive'].includes(transfer.kind) || Date.now() - Number(transfer.updatedAt) > transferStateMaxAgeMs) {
      window.sessionStorage.removeItem(transferStateStorageKey);
      return null;
    }
    return transfer;
  } catch (_) {
    return null;
  }
}

function clearTransferState() {
  try { window.sessionStorage.removeItem(transferStateStorageKey); } catch (_) { /* Transfer status persistence is optional. */ }
}

function persistUploadState(session, status = session.paused ? 'paused' : 'running') {
  writeTransferState({ kind: 'upload', status, message: session.lastMessage, percent: session.lastPercent });
}

function uploadSessionError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function uploadFile(formData, onProgress, session) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    session.request = request;
    const clearRequest = () => {
      if (session.request === request) session.request = null;
    };
    const resolveRequest = (value) => { clearRequest(); resolve(value); };
    const rejectRequest = (error) => { clearRequest(); reject(error); };
    request.open('POST', fileApiUrl('/api/files/upload'));
    request.withCredentials = true;
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    });
    request.addEventListener('load', () => {
      const payload = (() => {
        try { return JSON.parse(request.responseText || '{}'); } catch (_) { return {}; }
      })();
      if (request.status >= 200 && request.status < 300) {
        resolveRequest(payload);
        return;
      }
      if (request.status === 401) showLogin();
      const error = new Error(payload.error || 'Tải tệp lên không thành công.');
      error.status = request.status;
      rejectRequest(error);
    });
    request.addEventListener('error', () => rejectRequest(new Error('Không thể kết nối tới Remotee.')));
    request.addEventListener('abort', () => {
      const error = session.cancelled
        ? uploadSessionError('UPLOAD_CANCELLED', 'Quá trình tải tệp đã bị huỷ.')
        : session.paused
          ? uploadSessionError('UPLOAD_PAUSED', 'Quá trình tải tệp đã tạm dừng.')
          : new Error('Quá trình tải tệp đã bị ngắt.');
      rejectRequest(error);
    });
    request.send(formData);
  });
}

function showUploadProgress(message, percent) {
  const normalizedPercent = Math.max(0, Math.min(100, Math.round(percent)));
  if (activeUploadSession) {
    activeUploadSession.lastMessage = message;
    activeUploadSession.lastPercent = normalizedPercent;
    persistUploadState(activeUploadSession, activeUploadSession.unloading ? 'interrupted' : undefined);
  }
  const panel = $('#file-upload-progress');
  if (!panel) return;
  panel.classList.remove('hidden');
  $('#file-upload-status').textContent = message;
  $('#file-upload-percent').textContent = `${normalizedPercent}%`;
  $('#file-upload-bar').style.width = `${normalizedPercent}%`;
}

function setUploadControlState(mode) {
  const pauseButton = $('#pause-upload-button');
  const resumeButton = $('#resume-upload-button');
  const cancelButton = $('#cancel-upload-button');
  const dismissButton = $('#dismiss-transfer-button');
  const spinner = $('#file-upload-progress .upload-spinner');
  if (!pauseButton || !resumeButton || !cancelButton || !dismissButton) return;
  pauseButton.classList.toggle('hidden', mode !== 'running');
  resumeButton.classList.toggle('hidden', mode !== 'paused');
  cancelButton.classList.toggle('hidden', !['running', 'paused', 'cancelling', 'archive', 'archive-cancelling'].includes(mode));
  cancelButton.disabled = ['cancelling', 'archive-cancelling'].includes(mode);
  dismissButton.classList.toggle('hidden', mode !== 'notice');
  spinner?.classList.toggle('is-paused', ['paused', 'notice'].includes(mode));
}

function restoreTransferPanel() {
  if (activeUploadSession) {
    showUploadProgress(activeUploadSession.lastMessage, activeUploadSession.lastPercent);
    setUploadControlState(activeUploadSession.paused ? 'paused' : 'running');
    return;
  }
  const transfer = readTransferState();
  if (!transfer) return;
  if (transfer.kind === 'upload') {
    transfer.status = 'interrupted';
    transfer.message = `Upload đã bị gián đoạn ở ${Math.round(Number(transfer.percent) || 0)}% do trang được tải lại. Hãy kiểm tra thư mục đích trước khi bắt đầu tải lại.`;
    writeTransferState(transfer);
    showUploadProgress(transfer.message, transfer.percent);
    setUploadControlState('notice');
    return;
  }
  if (transfer.kind === 'archive') {
    resumeArchiveTracking(transfer.jobId, transfer.fileName);
    return;
  }
  showUploadProgress(`Tệp “${transfer.fileName}” đã được chuyển cho trình tải xuống của trình duyệt. Hãy kiểm tra danh sách tải xuống để xem tiến trình.`, 100);
  $('#file-upload-percent').textContent = '↗';
  setUploadControlState('notice');
}

function dismissTransferState() {
  clearTransferState();
  $('#file-upload-progress')?.classList.add('hidden');
}

function trackBrowserDownload(fileName) {
  if (activeUploadSession) return;
  writeTransferState({ kind: 'download', status: 'browser', fileName });
  restoreTransferPanel();
}


function stopArchiveStatusPolling() {
  if (archiveStatusTimer) window.clearTimeout(archiveStatusTimer);
  archiveStatusTimer = null;
}

function archiveStatusMessage(job) {
  const current = String(job.currentItem || '').trim();
  if (job.phase === 'scanning') return 'Đang quét nội dung thư mục…';
  if (job.phase === 'compressing') {
    const count = Number(job.totalFiles) > 0
      ? `${Number(job.processedFiles) || 0}/${Number(job.totalFiles)} tệp`
      : 'các tệp';
    return `Đang nén ${count}${current ? `: ${current}` : '…'}`;
  }
  return job.message || 'Đang chuẩn bị tệp ZIP…';
}

function showArchiveStatus(job) {
  const percent = Number(job.percent) || 0;
  showUploadProgress(archiveStatusMessage(job), percent);
  writeTransferState({
    kind: 'archive',
    status: job.phase,
    jobId: job.id,
    fileName: job.downloadName || activeArchiveJob?.fileName || 'folder.zip',
    message: archiveStatusMessage(job),
    percent
  });
  setUploadControlState(job.cancellable ? 'archive' : 'notice');
}

function handArchiveToBrowser(job) {
  if (!job?.downloadUrl) return;
  stopArchiveStatusPolling();
  showUploadProgress(`Đã nén xong ${formatBytes(job.archiveBytes)}. Đang chuyển “${job.downloadName}” tới trình duyệt…`, 100);
  const anchor = document.createElement('a');
  anchor.href = job.downloadUrl;
  anchor.download = job.downloadName || 'folder.zip';
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  writeTransferState({ kind: 'download', status: 'browser', fileName: job.downloadName || 'folder.zip' });
  activeArchiveJob = null;
  window.setTimeout(() => {
    if (!isMounted('files')) return;
    restoreTransferPanel();
  }, 300);
}

async function pollArchiveStatus() {
  const current = activeArchiveJob;
  if (!current) return;
  try {
    const data = await api(`/api/files/archive/${encodeURIComponent(current.id)}`);
    if (!activeArchiveJob || activeArchiveJob.id !== current.id) return;
    const job = data.job || {};
    activeArchiveJob = { ...current, ...job };
    showArchiveStatus(activeArchiveJob);
    if (job.ready) {
      handArchiveToBrowser(activeArchiveJob);
      return;
    }
    if (['failed', 'cancelled'].includes(job.phase)) {
      stopArchiveStatusPolling();
      activeArchiveJob = null;
      writeTransferState({ kind: 'archive', status: job.phase, jobId: current.id, fileName: current.fileName, message: job.message, percent: Number(job.percent) || 0 });
      showUploadProgress(job.message || 'Không thể tạo tệp ZIP.', Number(job.percent) || 0);
      setUploadControlState('notice');
      if (job.phase === 'failed') toast(job.message || 'Không thể nén thư mục.');
      else toast('Đã huỷ quá trình nén thư mục.', 'success');
      return;
    }
  } catch (error) {
    stopArchiveStatusPolling();
    activeArchiveJob = null;
    clearTransferState();
    showUploadProgress(error.message, 0);
    setUploadControlState('notice');
    toast(error.message);
    return;
  }
  archiveStatusTimer = window.setTimeout(pollArchiveStatus, 650);
}

function resumeArchiveTracking(jobId, fileName = 'folder.zip') {
  if (!jobId || activeUploadSession) return;
  if (activeArchiveJob?.id === jobId) {
    showUploadProgress(activeArchiveJob.message || 'Đang nén thư mục…', activeArchiveJob.percent || 0);
    setUploadControlState('archive');
    return;
  }
  stopArchiveStatusPolling();
  activeArchiveJob = { id: jobId, fileName, phase: 'scanning', percent: 0, cancellable: true };
  showUploadProgress(`Đang khôi phục trạng thái nén “${fileName}”…`, 0);
  setUploadControlState('archive');
  pollArchiveStatus();
}

async function startFolderDownload(path) {
  const file = state.files.find((item) => item.path === path && item.directory);
  if (!file) return;
  if (activeUploadSession) {
    toast('Hãy chờ quá trình tải lên hoàn tất trước khi nén thư mục.');
    return;
  }
  if (activeArchiveJob) {
    toast('Một thư mục khác đang được nén. Hãy chờ hoàn tất hoặc huỷ tiến trình hiện tại.');
    return;
  }
  closeFileActionMenu();
  showUploadProgress(`Đang gửi yêu cầu nén “${file.name}”…`, 0);
  setUploadControlState('archive');
  try {
    const data = await api(fileApiUrl('/api/files/archive'), {
      method: 'POST',
      body: JSON.stringify({ path: file.path })
    });
    activeArchiveJob = { ...(data.job || {}), fileName: data.job?.downloadName || `${file.name}.zip` };
    showArchiveStatus(activeArchiveJob);
    pollArchiveStatus();
  } catch (error) {
    activeArchiveJob = null;
    clearTransferState();
    showUploadProgress(error.message, 0);
    setUploadControlState('notice');
    toast(error.message);
  }
}

async function cancelArchiveDownload() {
  const job = activeArchiveJob;
  if (!job) return;
  setUploadControlState('archive-cancelling');
  showUploadProgress('Đang huỷ quá trình nén thư mục…', Number(job.percent) || 0);
  try {
    await api(`/api/files/archive/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
  } catch (error) {
    if (error.status !== 409 && error.status !== 404) {
      setUploadControlState('archive');
      toast(error.message);
      return;
    }
  }
  stopArchiveStatusPolling();
  archiveStatusTimer = window.setTimeout(pollArchiveStatus, 250);
}

function waitForUpload(session) {
  if (session.cancelled) return Promise.reject(uploadSessionError('UPLOAD_CANCELLED', 'Quá trình tải tệp đã bị huỷ.'));
  if (!session.paused) return Promise.resolve();
  return new Promise((resolve) => { session.resume = resolve; }).then(() => {
    session.resume = null;
    if (session.cancelled) throw uploadSessionError('UPLOAD_CANCELLED', 'Quá trình tải tệp đã bị huỷ.');
  });
}

function pauseUpload() {
  const session = activeUploadSession;
  if (!session || session.paused || session.cancelled || session.completed) return;
  session.paused = true;
  setUploadControlState('paused');
  showUploadProgress(`Đã tạm dừng${session.currentFile ? `: ${session.currentFile}` : '.'}`, session.lastPercent);
  session.request?.abort();
}

function resumeUpload() {
  const session = activeUploadSession;
  if (!session || !session.paused || session.cancelled) return;
  session.paused = false;
  setUploadControlState('running');
  showUploadProgress(`Đang tiếp tục${session.currentFile ? `: ${session.currentFile}` : '…'}`, session.lastPercent);
  session.resume?.();
}

function cancelUpload() {
  const session = activeUploadSession;
  if (!session || session.cancelled || session.completed) return;
  session.cancelled = true;
  session.paused = false;
  setUploadControlState('cancelling');
  showUploadProgress('Đang huỷ quá trình tải lên…', session.lastPercent);
  session.request?.abort();
  session.resume?.();
}

function joinedFilePath(...parts) {
  return parts.map((part) => String(part || '').split('/').filter(Boolean).join('/')).filter(Boolean).join('/');
}

function dragEventElement(event) {
  return event.target instanceof Element ? event.target : event.target?.parentElement || null;
}

function dragPointElement(event) {
  const x = Number(event?.clientX);
  const y = Number(event?.clientY);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    const element = document.elementFromPoint(x, y);
    if (element instanceof Element) return element;
  }
  return dragEventElement(event);
}

function dataTransferTypes(dataTransfer) {
  try { return [...(dataTransfer?.types || [])]; } catch (_) { return []; }
}

function isExternalFileTransfer(dataTransfer) {
  const types = dataTransferTypes(dataTransfer);
  if (types.includes('application/x-remotee-file')) return false;
  return types.includes('Files') || [...(dataTransfer?.items || [])].some((item) => item.kind === 'file');
}

function isInternalServerFileTransfer(dataTransfer) {
  return Boolean(activeServerFileDrag) || dataTransferTypes(dataTransfer).includes('application/x-remotee-file');
}

function fileTransferMode(dataTransfer) {
  if (isInternalServerFileTransfer(dataTransfer)) return 'move';
  if (isExternalFileTransfer(dataTransfer)) return 'upload';
  return '';
}

function beginServerFileDrag(event) {
  const target = dragEventElement(event);
  const source = target?.closest('[data-file-drag-path]');
  if (!source || !isMounted('files') || target.closest('[data-file-menu-toggle], a[href]')) return;
  const file = state.files.find((item) => item.path === source.dataset.fileDragPath);
  if (!file || !event.dataTransfer) return;

  const downloadName = safeDragDownloadName(file.directory ? `${file.name}.zip` : file.name);
  const downloadUrl = fileDragDownloadUrl(file);
  const mime = file.directory ? 'application/zip' : 'application/octet-stream';
  activeServerFileDrag = { path: file.path, name: file.name, directory: Boolean(file.directory) };
  event.dataTransfer.effectAllowed = state.filePermissions?.canModify ? 'copyMove' : 'copy';
  try { event.dataTransfer.setData('application/x-remotee-file', JSON.stringify(activeServerFileDrag)); } catch (_) { /* Optional internal marker. */ }
  try { event.dataTransfer.setData('DownloadURL', `${mime}:${downloadName}:${downloadUrl}`); } catch (_) { /* Chromium drag-out extension. */ }
  try { event.dataTransfer.setData('text/uri-list', downloadUrl); } catch (_) { /* Cross-browser fallback. */ }
  try { event.dataTransfer.setData('text/plain', downloadUrl); } catch (_) { /* Cross-browser fallback. */ }
  try { event.dataTransfer.setDragImage(source, 24, 18); } catch (_) { /* Native drag image is acceptable. */ }

  activeFileDragElement?.classList.remove('is-file-drag-source');
  activeFileDragElement = source;
  source.classList.add('is-file-drag-source');
  source.setAttribute('aria-grabbed', 'true');
}

function endServerFileDrag() {
  activeFileDragElement?.classList.remove('is-file-drag-source');
  activeFileDragElement?.removeAttribute('aria-grabbed');
  activeFileDragElement = null;
  activeServerFileDrag = null;
  hideFileDropOverlay();
}

function fileDropTarget(event) {
  const pointElement = dragPointElement(event);
  const workspace = pointElement?.closest('.files-workspace');
  const target = workspace ? pointElement.closest('[data-file-drop-directory]') : null;
  if (target) {
    return {
      path: target.dataset.fileDropDirectory || '',
      name: target.dataset.fileDropName || target.dataset.fileDropDirectory || 'thư mục đã chọn',
      element: target
    };
  }
  const currentName = state.filePath ? state.filePath.split('/').filter(Boolean).pop() : 'thư mục gốc';
  return { path: state.filePath || '', name: currentName || 'thư mục gốc', element: null };
}

function clearActiveFileDropTarget() {
  activeFileDropTarget?.element?.classList.remove('is-file-drop-target');
  activeFileDropTarget?.element?.removeAttribute('aria-dropeffect');
  activeFileDropTarget = null;
}

function hideFileDropOverlay() {
  fileDropDepth = 0;
  const overlay = $('#file-drop-overlay');
  overlay?.classList.add('hidden');
  overlay?.classList.remove('is-folder-target', 'is-move-target', 'is-invalid');
  clearActiveFileDropTarget();
  $$('.is-file-drop-target').forEach((item) => item.classList.remove('is-file-drop-target'));
}

function internalFileMoveStatus(source, targetPath) {
  if (!source) return { allowed: false, message: 'Không xác định được nội dung đang kéo.' };
  if (!state.filePermissions?.canModify) return { allowed: false, message: 'Vai trò hiện tại không có quyền di chuyển tệp.' };
  const normalizedSource = normalizeFilePath(source.path);
  const normalizedTarget = normalizeFilePath(targetPath);
  if (parentDirectory(normalizedSource) === normalizedTarget) {
    return { allowed: false, message: 'Nội dung đã nằm trong thư mục này.' };
  }
  if (source.directory && (normalizedTarget === normalizedSource || normalizedTarget.startsWith(`${normalizedSource}/`))) {
    return { allowed: false, message: 'Không thể di chuyển thư mục vào chính nó hoặc thư mục con.' };
  }
  return { allowed: true, message: '' };
}

function internalFileCopyStatus(source, targetPath) {
  if (!source) return { allowed: false, message: 'Không xác định được nội dung cần sao chép.' };
  if (!state.filePermissions?.canModify) return { allowed: false, message: 'Vai trò hiện tại không có quyền sao chép tệp.' };
  const normalizedSource = normalizeFilePath(source.path);
  const normalizedTarget = normalizeFilePath(targetPath);
  if (source.directory && (normalizedTarget === normalizedSource || normalizedTarget.startsWith(`${normalizedSource}/`))) {
    return { allowed: false, message: 'Không thể sao chép thư mục vào chính nó hoặc thư mục con.' };
  }
  return { allowed: true, message: '' };
}

function renderFileClipboardActions() {
  const pasteButton = $('#file-paste-button');
  const clearButton = $('#file-clear-clipboard-button');
  if (!pasteButton || !clearButton) return;
  const clipboard = fileClipboard;
  const visible = Boolean(clipboard);
  pasteButton.classList.toggle('hidden', !visible);
  clearButton.classList.toggle('hidden', !visible);
  if (!clipboard) return;

  const sameVolume = clipboard.volumeId === state.fileVolumeId;
  const status = clipboard.mode === 'copy'
    ? internalFileCopyStatus(clipboard, state.filePath)
    : internalFileMoveStatus(clipboard, state.filePath);
  pasteButton.disabled = !sameVolume || !status.allowed;
  pasteButton.textContent = clipboard.mode === 'copy' ? '⧉ Dán bản sao vào đây' : '↪ Dán vào đây';
  pasteButton.title = !sameVolume
    ? 'Hãy quay lại đúng ổ đĩa đã sao chép hoặc cắt nội dung.'
    : status.allowed
      ? `${clipboard.mode === 'copy' ? 'Sao chép' : 'Di chuyển'} “${clipboard.name}” vào thư mục hiện tại.`
      : status.message;
  clearButton.title = `Huỷ ${clipboard.mode === 'copy' ? 'sao chép' : 'cắt'} “${clipboard.name}”`;
}

function clearFileClipboard(quiet = false) {
  const previous = fileClipboard;
  fileClipboard = null;
  renderFileClipboardActions();
  if (!quiet && previous) toast(`Đã huỷ ${previous.mode === 'copy' ? 'sao chép' : 'cắt'} “${previous.name}”.`);
}

function setFileClipboard(path, mode) {
  const file = state.files.find((item) => item.path === path);
  if (!file) return;
  if (isClientFileVolume()) {
    toast('Sao chép và cắt hiện chỉ hỗ trợ các ổ đĩa được quản lý trên server.');
    return;
  }
  fileClipboard = {
    mode: mode === 'move' ? 'move' : 'copy',
    path: file.path,
    name: file.name,
    directory: Boolean(file.directory),
    volumeId: state.fileVolumeId
  };
  closeFileActionMenu();
  renderFileClipboardActions();
  toast(fileClipboard.mode === 'copy'
    ? `Đã sao chép “${file.name}”. Mở thư mục đích rồi nhấn “Dán bản sao vào đây”.`
    : `Đã cắt “${file.name}”. Mở thư mục đích rồi nhấn “Dán vào đây”.`, 'success');
}

async function pasteFileClipboard() {
  const clipboard = fileClipboard;
  if (!clipboard) return;
  if (clipboard.volumeId !== state.fileVolumeId) {
    toast('Không thể dán sang ổ đĩa khác. Hãy quay lại ổ đĩa nguồn.');
    return;
  }
  const status = clipboard.mode === 'copy'
    ? internalFileCopyStatus(clipboard, state.filePath)
    : internalFileMoveStatus(clipboard, state.filePath);
  if (!status.allowed) {
    toast(status.message);
    return;
  }

  const button = $('#file-paste-button');
  if (button) button.disabled = true;
  try {
    const endpoint = clipboard.mode === 'copy' ? '/api/files/copy' : '/api/files/move';
    const result = await api(fileApiUrl(endpoint), {
      method: 'POST',
      body: JSON.stringify({ path: clipboard.path, destinationPath: state.filePath })
    });
    const action = clipboard.mode === 'copy' ? 'sao chép' : 'di chuyển';
    const targetName = result?.path?.split('/').filter(Boolean).pop() || clipboard.name;
    clearFileClipboard(true);
    toast(`Đã ${action} “${targetName}” vào thư mục hiện tại.`, 'success');
    if (isMounted('files')) await loadFiles();
  } catch (error) {
    toast(error.message);
    renderFileClipboardActions();
  }
}

function fileMovePickerPathLabel(path = '') {
  const normalized = normalizeFilePath(path);
  return normalized || ($('#file-root')?.textContent || currentFileVolume()?.label || 'Thư mục gốc');
}

function fileMovePickerBreadcrumb(path = '') {
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  const rootLabel = $('#file-root')?.textContent || currentFileVolume()?.label || 'Thư mục gốc';
  const crumbs = [`<button type="button" data-file-move-picker-open="" title="Về thư mục gốc">${escapeHtml(rootLabel)}</button>`];
  parts.forEach((part, index) => {
    const targetPath = parts.slice(0, index + 1).join('/');
    crumbs.push(`<span aria-hidden="true">/</span><button type="button" data-file-move-picker-open="${escapeHtml(targetPath)}">${escapeHtml(part)}</button>`);
  });
  return crumbs.join('');
}

function closeFileMovePicker() {
  const modal = $('#file-move-picker-modal');
  if (modal) modal.classList.add('hidden');
  fileMovePickerState.requestVersion += 1;
  fileMovePickerState = { source: null, path: '', requestVersion: fileMovePickerState.requestVersion, moving: false };
  document.body.classList.remove('file-move-picker-open');
}

function renderFileMovePickerStatus() {
  const source = fileMovePickerState.source;
  const chooseButton = $('#file-move-picker-confirm');
  const statusElement = $('#file-move-picker-status');
  const selectedElement = $('#file-move-picker-selected-path');
  if (!source || !chooseButton || !statusElement || !selectedElement) return;
  const status = internalFileMoveStatus(source, fileMovePickerState.path);
  selectedElement.textContent = fileMovePickerPathLabel(fileMovePickerState.path);
  chooseButton.disabled = !status.allowed || fileMovePickerState.moving;
  statusElement.className = `file-move-picker-status ${status.allowed ? 'is-valid' : 'is-invalid'}`;
  statusElement.innerHTML = status.allowed
    ? `${uiIcon('check')}<span>Thư mục này có thể được chọn làm đích.</span>`
    : `${uiIcon('shield-check')}<span>${escapeHtml(status.message)}</span>`;
}

function renderFileMovePickerFolders(items = []) {
  const list = $('#file-move-picker-list');
  if (!list) return;
  const source = fileMovePickerState.source;
  const folders = items.filter((item) => item.directory).sort((left, right) => String(left.name).localeCompare(String(right.name), 'vi', { sensitivity: 'base' }));
  if (!folders.length) {
    list.innerHTML = `<div class="file-move-picker-empty">${uiIcon('folder')}<strong>Không có thư mục con</strong><p>Bạn có thể chọn thư mục đang mở hoặc quay lại thư mục cha.</p></div>`;
    return;
  }
  list.innerHTML = folders.map((folder) => {
    const normalizedPath = normalizeFilePath(folder.path);
    const sourcePath = normalizeFilePath(source?.path || '');
    const blocked = Boolean(source?.directory && (normalizedPath === sourcePath || normalizedPath.startsWith(`${sourcePath}/`)));
    return `<button class="file-move-picker-folder ${blocked ? 'is-blocked' : ''}" type="button" data-file-move-picker-open="${escapeHtml(normalizedPath)}" ${blocked ? 'disabled' : ''}>
      ${fileIconMarkup({ ...folder, directory: true })}
      <span><strong>${escapeHtml(folder.name)}</strong><small>${escapeHtml(normalizedPath)}</small></span>
      ${blocked ? '<em>Không thể chọn</em>' : `<svg class="file-move-picker-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`}
    </button>`;
  }).join('');
}

async function loadFileMovePickerDirectory(path = '') {
  const modal = $('#file-move-picker-modal');
  if (!modal || !fileMovePickerState.source) return;
  const normalizedPath = normalizeFilePath(path);
  const requestVersion = ++fileMovePickerState.requestVersion;
  fileMovePickerState.path = normalizedPath;
  $('#file-move-picker-current').textContent = fileMovePickerPathLabel(normalizedPath);
  $('#file-move-picker-breadcrumb').innerHTML = fileMovePickerBreadcrumb(normalizedPath);
  $('#file-move-picker-up').disabled = !normalizedPath;
  $('#file-move-picker-list').innerHTML = '<div class="file-move-picker-loading"><span class="upload-spinner" aria-hidden="true"></span><strong>Đang đọc thư mục…</strong></div>';
  renderFileMovePickerStatus();
  try {
    const data = await api(fileApiUrl('/api/files', { path: normalizedPath }));
    if (requestVersion !== fileMovePickerState.requestVersion || modal.classList.contains('hidden')) return;
    fileMovePickerState.path = normalizeFilePath(data.path || normalizedPath);
    $('#file-move-picker-current').textContent = fileMovePickerPathLabel(fileMovePickerState.path);
    $('#file-move-picker-breadcrumb').innerHTML = fileMovePickerBreadcrumb(fileMovePickerState.path);
    $('#file-move-picker-up').disabled = !fileMovePickerState.path;
    renderFileMovePickerFolders(Array.isArray(data.items) ? data.items : []);
    renderFileMovePickerStatus();
  } catch (error) {
    if (requestVersion !== fileMovePickerState.requestVersion) return;
    $('#file-move-picker-list').innerHTML = `<div class="file-move-picker-empty is-error">${uiIcon('folder')}<strong>Không thể đọc thư mục</strong><p>${escapeHtml(error.message)}</p><button class="button button-secondary button-small" type="button" data-file-move-picker-open="${escapeHtml(normalizedPath)}">Thử lại</button></div>`;
  }
}

function openFileMovePicker(file) {
  if (!file || isClientFileVolume()) return;
  closeFileActionMenu();
  fileMovePickerState = {
    source: { path: file.path, name: file.name, directory: Boolean(file.directory) },
    path: parentDirectory(file.path),
    requestVersion: fileMovePickerState.requestVersion + 1,
    moving: false
  };
  const modal = $('#file-move-picker-modal');
  if (!modal) return;
  $('#file-move-picker-source').innerHTML = `${fileIconMarkup(file)}<span><small>Nội dung cần di chuyển</small><strong>${escapeHtml(file.name)}</strong><em>${escapeHtml(file.path)}</em></span>`;
  modal.classList.remove('hidden');
  document.body.classList.add('file-move-picker-open');
  void loadFileMovePickerDirectory(fileMovePickerState.path);
  window.setTimeout(() => $('#file-move-picker-root')?.focus(), 0);
}

async function confirmFileMovePicker() {
  const source = fileMovePickerState.source;
  if (!source || fileMovePickerState.moving) return;
  const destinationPath = normalizeFilePath(fileMovePickerState.path);
  const status = internalFileMoveStatus(source, destinationPath);
  if (!status.allowed) {
    toast(status.message);
    renderFileMovePickerStatus();
    return;
  }
  const button = $('#file-move-picker-confirm');
  fileMovePickerState.moving = true;
  if (button) { button.disabled = true; button.textContent = 'Đang di chuyển…'; }
  try {
    const result = await api(fileApiUrl('/api/files/move'), {
      method: 'POST',
      body: JSON.stringify({ path: source.path, destinationPath })
    });
    if (fileClipboard?.volumeId === state.fileVolumeId && fileClipboard.path === source.path) clearFileClipboard(true);
    closeFileMovePicker();
    toast(`Đã di chuyển “${source.name}” đến “${destinationPath || 'thư mục gốc'}”.`, 'success');
    if (isMounted('files')) await loadFiles();
    if (result?.path) window.setTimeout(() => window.revealFileManagerItem?.(result.path), 0);
  } catch (error) {
    fileMovePickerState.moving = false;
    if (button) button.textContent = 'Di chuyển vào đây';
    renderFileMovePickerStatus();
    toast(error.message);
  }
}

function moveFileToDestination(path) {
  const file = state.files.find((item) => item.path === path);
  if (!file || isClientFileVolume()) return;
  openFileMovePicker(file);
}

function showFileDropOverlay(target, mode = 'upload', source = null) {
  const overlay = $('#file-drop-overlay');
  if (!overlay) return;
  const canModify = Boolean(state.filePermissions?.canModify);
  const folderFocused = Boolean(target.element);
  const moving = mode === 'move';
  const moveStatus = moving ? internalFileMoveStatus(source || activeServerFileDrag, target.path) : null;
  const canAccept = moving ? Boolean(moveStatus?.allowed) : canModify;

  if (activeFileDropTarget?.element !== target.element || activeFileDropTarget?.path !== target.path) {
    clearActiveFileDropTarget();
    activeFileDropTarget = target;
    if (canAccept) target.element?.classList.add('is-file-drop-target');
    target.element?.setAttribute('aria-dropeffect', canAccept ? (moving ? 'move' : 'copy') : 'none');
  } else {
    activeFileDropTarget = target;
  }

  $('#file-drop-overlay .file-drop-overlay-icon').textContent = moving ? '↪' : '⇩';
  if (moving) {
    $('#file-drop-title').textContent = moveStatus.allowed
      ? `Thả để di chuyển vào “${target.name}”`
      : 'Không thể di chuyển vào đây';
    $('#file-drop-target').textContent = moveStatus.allowed
      ? `“${source?.name || activeServerFileDrag?.name || 'Nội dung'}” sẽ được chuyển sang thư mục “${target.name}”.`
      : moveStatus.message;
  } else {
    $('#file-drop-title').textContent = canModify
      ? folderFocused ? `Thả vào “${target.name}”` : 'Thả để tải lên'
      : 'Không có quyền tải lên';
    $('#file-drop-target').textContent = canModify
      ? folderFocused
        ? `Thư mục “${target.name}” đang được chọn làm đích tải lên.`
        : `Tải vào “${target.name}” · rê lên một thư mục để chọn đích khác.`
      : 'Vai trò hiện tại chỉ có quyền xem và tải xuống.';
  }
  overlay.classList.toggle('is-folder-target', folderFocused);
  overlay.classList.toggle('is-move-target', moving);
  overlay.classList.toggle('is-invalid', !canAccept);
  overlay.classList.remove('hidden');
}

async function handleInternalFileDrop(event) {
  const detectedTarget = fileDropTarget(event);
  const target = detectedTarget.element ? detectedTarget : activeFileDropTarget || detectedTarget;
  let source = activeServerFileDrag;
  if (!source) {
    try { source = JSON.parse(event.dataTransfer?.getData('application/x-remotee-file') || 'null'); } catch (_) { source = null; }
  }
  const status = internalFileMoveStatus(source, target.path);
  hideFileDropOverlay();
  if (!status.allowed) {
    toast(status.message);
    return;
  }
  try {
    await api(fileApiUrl('/api/files/move'), {
      method: 'POST',
      body: JSON.stringify({ path: source.path, destinationPath: target.path })
    });
    toast(`Đã di chuyển “${source.name || source.path.split('/').pop()}” vào “${target.name}”.`, 'success');
    if (isMounted('files')) await loadFiles();
  } catch (error) {
    toast(error.message);
  }
}

function entryFile(entry) {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

function readAllDirectoryEntries(reader) {
  return new Promise((resolve, reject) => {
    const entries = [];
    const readBatch = () => reader.readEntries((batch) => {
      if (!batch.length) { resolve(entries); return; }
      entries.push(...batch);
      readBatch();
    }, reject);
    readBatch();
  });
}

async function collectWebkitEntry(entry, parentPath, files, directories) {
  const relativePath = joinedFilePath(parentPath, entry.name);
  if (entry.isDirectory) {
    directories.add(relativePath);
    const children = await readAllDirectoryEntries(entry.createReader());
    for (const child of children) await collectWebkitEntry(child, relativePath, files, directories);
    return;
  }
  if (!entry.isFile) return;
  const file = await entryFile(entry);
  droppedFileRelativePaths.set(file, relativePath || file.name);
  files.push(file);
}

async function collectFileSystemHandle(handle, parentPath, files, directories) {
  const relativePath = joinedFilePath(parentPath, handle.name);
  if (handle.kind === 'directory') {
    directories.add(relativePath);
    for await (const child of handle.values()) await collectFileSystemHandle(child, relativePath, files, directories);
    return;
  }
  if (handle.kind !== 'file') return;
  const file = await handle.getFile();
  droppedFileRelativePaths.set(file, relativePath || file.name);
  files.push(file);
}

async function collectDroppedContent(dataTransfer) {
  const files = [];
  const directories = new Set();
  const items = [...(dataTransfer?.items || [])].filter((item) => item.kind === 'file');
  let handledStructuredEntries = false;

  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (!entry) continue;
    handledStructuredEntries = true;
    await collectWebkitEntry(entry, '', files, directories);
  }

  if (!handledStructuredEntries) {
    for (const item of items) {
      if (!item.getAsFileSystemHandle) continue;
      const handle = await item.getAsFileSystemHandle();
      if (!handle) continue;
      handledStructuredEntries = true;
      await collectFileSystemHandle(handle, '', files, directories);
    }
  }

  if (!handledStructuredEntries) {
    for (const file of [...(dataTransfer?.files || [])]) {
      const relativePath = file.webkitRelativePath || file.name;
      droppedFileRelativePaths.set(file, relativePath);
      files.push(file);
    }
  }

  return { files, directories: [...directories] };
}

async function handleExternalFileDrop(event) {
  const detectedTarget = fileDropTarget(event);
  const target = detectedTarget.element ? detectedTarget : activeFileDropTarget || detectedTarget;
  hideFileDropOverlay();
  if (!state.filePermissions?.canModify) {
    toast('Vai trò hiện tại không có quyền tải tệp lên Samba.');
    return;
  }
  if (activeUploadSession) {
    toast('Một quá trình tải lên khác đang chạy.');
    return;
  }
  try {
    const content = await collectDroppedContent(event.dataTransfer);
    if (!content.files.length && !content.directories.length) {
      toast('Không tìm thấy tệp hoặc thư mục hợp lệ trong dữ liệu được thả.');
      return;
    }
    const preserveDirectories = content.directories.length > 0 ||
      content.files.some((file) => String(uploadRelativePath(file)).includes('/'));
    await uploadFiles(content.files, preserveDirectories, {
      targetPath: target.path,
      directories: content.directories,
      source: 'drag-drop'
    });
  } catch (error) {
    toast(`Không thể đọc nội dung được thả: ${error.message || error}`);
  }
}

function uploadRelativePath(file) {
  return droppedFileRelativePaths.get(file) || file.webkitRelativePath || file.name;
}

function folderDirectories(files, explicitDirectories = []) {
  const directories = new Set(explicitDirectories.map((path) => joinedFilePath(path)).filter(Boolean));
  files.forEach((file) => {
    const parts = String(uploadRelativePath(file) || '').split('/').filter(Boolean);
    parts.pop();
    for (let depth = 1; depth <= parts.length; depth += 1) directories.add(parts.slice(0, depth).join('/'));
  });
  return [...directories].sort((left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right));
}

async function prepareUploadDirectories(files, targetPath, session, explicitDirectories = []) {
  const directories = folderDirectories(files, explicitDirectories);
  for (let index = 0; index < directories.length; index += 1) {
    await waitForUpload(session);
    const parts = directories[index].split('/');
    const name = parts.pop();
    session.currentFile = directories[index];
    showUploadProgress(`Đang tạo thư mục ${index + 1}/${directories.length}: ${directories[index]}`, 0);
    try {
      await api(fileApiUrl('/api/files/directories'), { method: 'POST', body: JSON.stringify({ path: joinedFilePath(targetPath, ...parts), name }) });
    } catch (error) {
      if (error.status !== 409) throw error;
    }
    if (session.cancelled) throw uploadSessionError('UPLOAD_CANCELLED', 'Quá trình tải tệp đã bị huỷ.');
  }
}

async function uploadFilesToClient(fileList, preserveDirectories = false, options = {}) {
  const files = [...fileList];
  const explicitDirectories = [...(options.directories || [])];
  const targetPath = options.targetPath ?? state.filePath ?? '';
  const directories = preserveDirectories || explicitDirectories.length
    ? folderDirectories(files, explicitDirectories)
    : [];

  for (const relativeDirectory of directories) {
    const parts = joinedFilePath(targetPath, relativeDirectory).split('/').filter(Boolean);
    let directory = clientDriveRootHandle;
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  }

  for (let index = 0; index < files.length; index += 1) {
    const relative = preserveDirectories ? uploadRelativePath(files[index]) : files[index].name;
    const parts = String(relative || files[index].name).split('/').filter(Boolean);
    const name = parts.pop();
    let directory = await clientDirectoryHandle(targetPath);
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(files[index]);
    await writable.close();
    showUploadProgress(`Đã ghi ${index + 1}/${files.length}: ${relative}`, ((index + 1) / Math.max(files.length, 1)) * 100);
  }

  toast(`Đã sao chép ${files.length} tệp vào ổ máy này.`, 'success');
  await loadFiles();
}

async function uploadFiles(fileList, preserveDirectories = false, options = {}) {
  if (isClientFileVolume()) {
    try {
      showUploadProgress('Đang ghi dữ liệu vào ổ máy này…', 0);
      setUploadControlState('running');
      await uploadFilesToClient(fileList, preserveDirectories, options);
    } catch (error) {
      toast(`Không thể ghi vào ổ máy này: ${error.message || error}`);
    } finally {
      clearTransferState();
      $('#file-upload-progress')?.classList.add('hidden');
    }
    return;
  }
  if (activeArchiveJob) {
    toast('Hãy chờ quá trình nén thư mục hoàn tất hoặc huỷ tiến trình trước khi tải lên.');
    return;
  }
  if (activeUploadSession) {
    toast('Một quá trình tải lên khác đang chạy.');
    return;
  }
  const files = [...fileList];
  const explicitDirectories = [...(options.directories || [])];
  if (!files.length && !explicitDirectories.length) {
    if (preserveDirectories) toast('Thư mục đã chọn không chứa nội dung để tải lên.');
    return;
  }
  const button = $(preserveDirectories ? '#folder-upload-button' : '#file-upload-button');
  if (!button) return;
  const targetPath = options.targetPath ?? state.filePath ?? '';
  const totalBytes = files.reduce((total, file) => total + file.size, 0);
  let uploadedBytes = 0;
  const originalLabel = button.textContent;
  const session = { request: null, paused: false, cancelled: false, completed: false, unloading: false, resume: null, currentFile: '', lastMessage: '', lastPercent: 0 };
  activeUploadSession = session;
  const uploadControls = ['#file-upload-button', '#folder-upload-button', '#file-upload-input', '#folder-upload-input'].map($).filter(Boolean);
  uploadControls.forEach((control) => { control.disabled = true; });
  setUploadControlState('running');
  const itemCount = files.length + explicitDirectories.length;
  showUploadProgress(`Đang chuẩn bị tải lên ${itemCount} mục…`, 0);
  try {
    if (preserveDirectories || explicitDirectories.length) await prepareUploadDirectories(files, targetPath, session, explicitDirectories);
    for (let index = 0; index < files.length; index += 1) {
      await waitForUpload(session);
      button.textContent = `Đang tải ${index + 1}/${files.length}…`;
      const relativeParts = preserveDirectories ? String(uploadRelativePath(files[index]) || '').split('/').filter(Boolean) : [];
      relativeParts.pop();
      const destinationPath = joinedFilePath(targetPath, ...relativeParts);
      session.currentFile = uploadRelativePath(files[index]) || files[index].name;
      let uploaded = false;
      let overwrite = false;
      while (!uploaded) {
        await waitForUpload(session);
        const formData = new FormData();
        formData.append('path', destinationPath);
        formData.append('file', files[index]);
        if (overwrite) formData.append('overwrite', 'true');
        try {
          await uploadFile(formData, (loaded, requestTotal) => {
            const currentFileBytes = requestTotal > 0 ? (loaded / requestTotal) * files[index].size : 0;
            const percent = totalBytes > 0 ? ((uploadedBytes + currentFileBytes) / totalBytes) * 100 : ((index + 1) / files.length) * 100;
            showUploadProgress(`Đang tải ${index + 1}/${files.length}: ${session.currentFile}`, percent);
          }, session);
          uploaded = true;
        } catch (error) {
          if (error.code === 'UPLOAD_PAUSED') continue;
          if (error.status === 409 && !overwrite && await confirmAction({ title: 'Tệp đã tồn tại', message: `“${files[index].name}” đã tồn tại tại thư mục đích.`, detail: 'Bản hiện tại sẽ được lưu vào lịch sử phiên bản trước khi ghi đè.', confirmText: 'Ghi đè tệp', tone: 'warning' })) {
            overwrite = true;
            continue;
          }
          throw error;
        }
      }
      uploadedBytes += files[index].size;
      showUploadProgress(`Đã tải ${index + 1}/${files.length} tệp`, totalBytes > 0 ? (uploadedBytes / totalBytes) * 100 : ((index + 1) / files.length) * 100);
    }
    session.completed = true;
    const targetLabel = targetPath || 'thư mục gốc';
    if (files.length) {
      toast(preserveDirectories
        ? `Đã tải lên ${files.length} tệp và ${explicitDirectories.length} thư mục vào “${targetLabel}”.`
        : `Đã tải lên ${files.length} tệp vào “${targetLabel}”.`, 'success');
    } else {
      toast(`Đã tạo ${explicitDirectories.length} thư mục trong “${targetLabel}”.`, 'success');
    }
    if (isMounted('files')) await loadFiles();
  } catch (error) {
    if (error.code === 'UPLOAD_CANCELLED') toast('Đã huỷ quá trình tải lên.', 'success');
    else toast(error.message);
  } finally {
    if (activeUploadSession === session) activeUploadSession = null;
    if (!session.unloading) clearTransferState();
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = originalLabel;
      uploadControls.forEach((control) => { if (control.isConnected) control.disabled = false; });
      const panel = $('#file-upload-progress');
      if (panel) panel.classList.add('hidden');
    }
  }
}

function renderShareUsers() {
  const list = $('#share-user-list');
  if (!list) return;
  const query = ($('#share-user-search')?.value || '').trim().toLocaleLowerCase('vi');
  const users = shareUsers.filter((user) => `${user.displayName} ${user.username}`.toLocaleLowerCase('vi').includes(query));
  list.innerHTML = users.length ? users.map((user) => `<label class="share-user-option">
    <input type="checkbox" value="${Number(user.id)}" ${shareRecipientSelection.has(Number(user.id)) ? 'checked' : ''}>
    <span class="share-user-avatar">${escapeHtml(initials(user.displayName))}</span>
    <span><strong>${escapeHtml(user.displayName)}</strong><small>@${escapeHtml(user.username)}</small></span>
  </label>`).join('') : `<div class="share-user-empty">${query ? 'Không tìm thấy tài khoản phù hợp.' : 'Không có tài khoản nào để chia sẻ.'}</div>`;
  $('#share-recipient-count').textContent = `${shareRecipientSelection.size} đã chọn`;
}

async function loadShareUsers() {
  const list = $('#share-user-list');
  if (list) list.innerHTML = '<div class="share-user-empty">Đang tải danh sách tài khoản…</div>';
  try {
    const data = await api('/api/chat/users');
    shareUsers = Array.isArray(data.users) ? data.users : [];
    renderShareUsers();
  } catch (error) {
    shareUsers = [];
    if (list) list.innerHTML = `<div class="share-user-empty">${escapeHtml(error.message)}</div>`;
  }
}

function syncShareAccessScope() {
  const privateShare = $('#share-access-scope')?.value === 'users';
  $('#share-recipient-section')?.classList.toggle('hidden', !privateShare);
  $('#share-access-help').textContent = privateShare
    ? 'Chỉ các tài khoản được chọn mới mở và tải được nội dung. Người nhận chưa đăng nhập sẽ được chuyển tới trang đăng nhập.'
    : 'Bất kỳ ai nhận được link đều có thể xem thông tin công khai và tải nội dung cho đến khi link hết hạn hoặc bị thu hồi.';
  $('#create-share-button').textContent = privateShare ? 'Tạo link riêng tư' : 'Tạo link công khai';
}

function openShareModal(path) {
  const file = state.files.find((item) => item.path === path);
  if (!file) return;
  shareRecipientSelection = new Set();
  $('#share-file-path').value = path;
  $('#share-file-name').textContent = file.name;
  $('#share-access-scope').value = 'public';
  $('#share-expiry').value = '168';
  $('#share-user-search').value = '';
  $('#share-url').value = '';
  $('#open-share-link-button').href = '#';
  $('#share-result').classList.add('hidden');
  $('#share-expiry-text').textContent = '';
  $('#revoke-share-link-button').dataset.shareToken = '';
  $('#share-modal').classList.remove('hidden');
  syncShareAccessScope();
  if (typeof window.resetPrivateDriveShareOptions === 'function') window.resetPrivateDriveShareOptions(file);
  void loadShareUsers();
}

function closeShareModal() { $('#share-modal').classList.add('hidden'); }

async function saveShare(event) {
  event.preventDefault();
  const button = $('#create-share-button');
  const accessScope = $('#share-access-scope').value;
  const recipientUserIds = [...shareRecipientSelection];
  if (accessScope === 'users' && !recipientUserIds.length) {
    toast('Hãy chọn ít nhất một tài khoản được phép truy cập.');
    $('#share-user-search').focus();
    return;
  }
  button.disabled = true;
  try {
    const payload = {
      path: $('#share-file-path').value,
      expiresInHours: Number($('#share-expiry').value),
      accessScope,
      recipientUserIds
    };
    const data = await api('/api/file-shares', { method: 'POST', body: JSON.stringify(payload) });
    if (typeof window.savePrivateDriveShareOptions === 'function') await window.savePrivateDriveShareOptions(data.token);
    const shareUrl = new URL(data.sharePath, window.location.origin).toString();
    const privateShare = data.accessScope === 'users';
    $('#share-url-label').textContent = privateShare ? 'Link dành cho tài khoản được chỉ định' : 'Link công khai';
    $('#share-url').value = shareUrl;
    $('#open-share-link-button').href = shareUrl;
    $('#share-expiry-text').textContent = privateShare
      ? `${Number(data.recipientCount) || recipientUserIds.length} người nhận${data.recipientNames ? `: ${data.recipientNames}` : ''} · Hết hạn ${dateTime(data.expiresAt)}`
      : `Bất kỳ ai có link đều truy cập được · Hết hạn ${dateTime(data.expiresAt)}`;
    $('#revoke-share-link-button').dataset.shareToken = data.token;
    $('#share-result').classList.remove('hidden');
    button.textContent = 'Tạo link mới';
    if (fileInfoState?.path === $('#share-file-path').value && !$('#file-info-modal').classList.contains('hidden')) await loadFileInfo(fileInfoState.path, true);
    if (!$('#file-share-history-modal')?.classList.contains('hidden')) await loadFileShareHistory(true);
    toast(privateShare ? 'Đã tạo link riêng tư.' : 'Đã tạo link công khai.', 'success');
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
}

async function copyShareLink() {
  const input = $('#share-url');
  if (!input.value) return;
  try {
    await writeClipboardText(input.value);
    toast('Đã sao chép link chia sẻ.', 'success');
  } catch (_) {
    toast('Không thể sao chép link. Hãy chọn URL và sao chép thủ công.');
    input.focus();
    input.select();
  }
}

async function revokeShareLink() {
  const button = $('#revoke-share-link-button');
  const token = button.dataset.shareToken;
  if (!token || !await confirmAction({ title: 'Thu hồi link chia sẻ', message: 'Link này sẽ ngừng hoạt động ngay lập tức.', confirmText: 'Thu hồi link', tone: 'danger' })) return;
  button.disabled = true;
  try {
    await api(`/api/file-shares?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
    $('#share-result').classList.add('hidden');
    $('#share-url').value = '';
    $('#open-share-link-button').href = '#';
    button.dataset.shareToken = '';
    if (fileInfoState?.path && !$('#file-info-modal').classList.contains('hidden')) await loadFileInfo(fileInfoState.path, true);
    if (!$('#file-share-history-modal')?.classList.contains('hidden')) await loadFileShareHistory(true);
    toast('Đã thu hồi link chia sẻ.', 'success');
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
}

function siteAccessPills(siteKeys = [], role = '') {
  if (role === 'admin') return '<span class="state-pill active-pill">Tất cả site</span>';
  if (!siteKeys.length) return '<span class="table-secondary">Chưa được cấp</span>';
  return siteKeys.map((siteKey) => `<span class="state-pill active-pill">${escapeHtml(siteKey)}</span>`).join(' ');
}

function renderMembers() {
  if (!isMounted('members')) return;
  const query = ($('#member-search')?.value || '').trim().toLocaleLowerCase('vi');
  const members = state.members.filter((member) => [member.displayName, member.username, member.hometown, member.education, member.description]
    .some((value) => String(value || '').toLocaleLowerCase('vi').includes(query)));
  $('#members-grid').innerHTML = members.length ? members.map((member) => `<button class="member-card" type="button" data-view-profile="${member.id}" aria-label="Xem hồ sơ ${escapeHtml(member.displayName)}">
    <span class="member-avatar ${member.avatarUrl ? 'has-image' : ''}">${avatarMarkup(member.displayName, member.avatarUrl)}</span>
    <span class="member-card-copy"><span class="member-card-heading"><strong>${escapeHtml(member.displayName)}</strong>${rolePill(member.role)}</span><small>@${escapeHtml(member.username)}</small><span class="member-card-description">${escapeHtml(member.description || 'Thành viên chưa bổ sung lời giới thiệu.')}</span><span class="member-card-meta">${member.hometown ? `⌖ ${escapeHtml(member.hometown)}` : '⌖ Chưa cập nhật quê quán'}${member.friendshipStatus === 'friend' ? ' · ✓ Bạn bè' : member.friendshipStatus === 'pending_sent' ? ' · Đã gửi lời mời' : member.friendshipStatus === 'pending_received' ? ' · Có lời mời mới' : ''}</span></span>
    <span class="member-card-arrow" aria-hidden="true">→</span>
  </button>`).join('') : `<p class="empty-state members-empty">${query ? 'Không tìm thấy thành viên phù hợp.' : 'Chưa có thành viên đang hoạt động.'}</p>`;
}

async function loadMembers() {
  const data = await api('/api/profiles');
  if (!isMounted('members')) return;
  state.members = data.items || [];
  renderMembers();
}

function renderProfile(profile) {
  if (!isMounted('profile')) return;
  const ownProfile = Number(profile.id) === Number(state.user.id);
  state.profile = profile;
  $('#page-title').textContent = ownProfile ? 'Hồ sơ của tôi' : `Hồ sơ ${profile.displayName}`;
  $('#profile-page-title').textContent = ownProfile ? 'Hồ sơ của tôi' : `Hồ sơ của ${profile.displayName}`;
  $('#profile-page-subtitle').textContent = ownProfile ? 'Bổ sung thông tin để đồng đội hiểu hơn về bạn.' : 'Thông tin cá nhân được thành viên chia sẻ trong đội ngũ.';
  setAvatarElement($('#profile-avatar'), profile.displayName, profile.avatarUrl);
  const cover = $('#profile-cover');
  const coverImage = $('#profile-cover-image');
  cover.classList.toggle('has-image', Boolean(profile.coverUrl));
  if (profile.coverUrl) { coverImage.src = profile.coverUrl; coverImage.classList.remove('hidden'); }
  else { coverImage.removeAttribute('src'); coverImage.classList.add('hidden'); }
  $('#profile-name').textContent = profile.displayName;
  $('#profile-username').textContent = `@${profile.username}`;
  $('#profile-role').className = `role-pill role-${profile.role}`;
  $('#profile-role').textContent = roleLabel(profile.role);
  $('#profile-description').textContent = profile.description || 'Thành viên chưa bổ sung lời giới thiệu.';
  $('#profile-date-of-birth').textContent = dateOnly(profile.dateOfBirth);
  $('#profile-hometown').textContent = profile.hometown || 'Chưa cập nhật';
  $('#profile-education').textContent = profile.education || 'Chưa cập nhật';
  $('#profile-created-at').textContent = dateTime(profile.createdAt);
  const messageButton = $('#profile-message-button');
  const friendButton = $('#profile-friend-button');
  messageButton.classList.toggle('hidden', ownProfile);
  if (!ownProfile) messageButton.dataset.messageUser = profile.id;
  else delete messageButton.dataset.messageUser;
  friendButton.className = 'button button-secondary profile-action-button';
  friendButton.disabled = false;
  delete friendButton.dataset.sendFriendRequest;
  delete friendButton.dataset.acceptFriendRequest;
  delete friendButton.dataset.cancelFriendRequest;
  friendButton.classList.toggle('hidden', ownProfile);
  if (!ownProfile) {
    const status = profile.friendshipStatus || 'none';
    if (status === 'friend') {
      friendButton.innerHTML = `${profileFriendIcon('friend')}<span>Đã là bạn bè</span>`;
      friendButton.disabled = true;
    } else if (status === 'pending_sent') {
      friendButton.innerHTML = `${profileFriendIcon('cancel')}<span>Huỷ lời mời</span>`;
      friendButton.classList.add('button-danger');
      friendButton.dataset.cancelFriendRequest = profile.friendshipRequestId;
    } else if (status === 'pending_received') {
      friendButton.innerHTML = `${profileFriendIcon('accept')}<span>Chấp nhận lời mời</span>`;
      friendButton.dataset.acceptFriendRequest = profile.friendshipRequestId;
    } else {
      friendButton.innerHTML = `${profileFriendIcon('add')}<span>Kết bạn</span>`;
      friendButton.dataset.sendFriendRequest = profile.id;
    }
  }
  $('#profile-workspace')?.classList.toggle('is-own-profile', ownProfile);
  $('#profile-cover-actions')?.classList.toggle('hidden', !ownProfile);
  $('#profile-avatar-actions')?.classList.toggle('hidden', !ownProfile);
  $('#profile-cover-remove')?.classList.toggle('hidden', !ownProfile || !profile.coverUrl);
  $('#profile-avatar-remove')?.classList.toggle('hidden', !ownProfile || !profile.avatarUrl);
  $('#profile-settings-stack')?.classList.toggle('hidden', !ownProfile);
  $('#profile-form').classList.toggle('hidden', !ownProfile);
  $('#profile-password-form').classList.toggle('hidden', !ownProfile);
  if (ownProfile) {
    state.user.avatarUrl = profile.avatarUrl || '';
    state.user.coverUrl = profile.coverUrl || '';
    syncCurrentUserAvatar();
    const today = new Date().toISOString().slice(0, 10);
    $('#profile-display-name-input').value = profile.displayName || '';
    $('#profile-date-of-birth-input').value = profile.dateOfBirth || '';
    $('#profile-date-of-birth-input').max = today;
    $('#profile-hometown-input').value = profile.hometown || '';
    $('#profile-education-input').value = profile.education || '';
    $('#profile-description-input').value = profile.description || '';
  }
}

async function loadProfile() {
  const profileId = Number(state.profileId) || Number(state.user.id);
  const data = await api(`/api/profiles/${profileId}`);
  if (!isMounted('profile') || profileId !== Number(state.profileId)) return;
  renderProfile(data.profile);
}

async function saveProfile(event) {
  event.preventDefault();
  const button = $('#save-profile-button');
  const payload = {
    displayName: $('#profile-display-name-input').value.trim(),
    dateOfBirth: $('#profile-date-of-birth-input').value,
    hometown: $('#profile-hometown-input').value.trim(),
    education: $('#profile-education-input').value.trim(),
    description: $('#profile-description-input').value.trim()
  };
  button.disabled = true;
  try {
    const data = await api('/api/profile', { method: 'PUT', body: JSON.stringify(payload) });
    state.user.displayName = data.profile.displayName;
    $('#sidebar-name').textContent = state.user.displayName;
    state.user.avatarUrl = data.profile.avatarUrl || state.user.avatarUrl || '';
    state.user.coverUrl = data.profile.coverUrl || state.user.coverUrl || '';
    syncCurrentUserAvatar();
    renderProfile(data.profile);
    toast('Đã cập nhật hồ sơ cá nhân.', 'success');
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
}

function setProfileMediaBusy(busy) {
  profileMediaBusy = busy;
  $$('[data-profile-media-select], [data-profile-media-remove]').forEach((button) => { button.disabled = busy; });
  $('#profile-cover')?.classList.toggle('is-uploading', busy);
  $('#profile-avatar')?.classList.toggle('is-uploading', busy);
}

function profileMediaInput(kind) {
  return kind === 'avatar' ? $('#profile-avatar-input') : kind === 'cover' ? $('#profile-cover-input') : null;
}

function selectProfileMedia(kind) {
  if (profileMediaBusy || Number(state.profile?.id) !== Number(state.user?.id)) return;
  const input = profileMediaInput(kind);
  if (!input) return;
  input.value = '';
  input.click();
}

async function uploadProfileMedia(kind, file) {
  if (!file || profileMediaBusy || !['avatar', 'cover'].includes(kind)) return;
  const limit = kind === 'avatar' ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    toast('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.');
    return;
  }
  if (!file.size || file.size > limit) {
    toast(kind === 'avatar' ? 'Ảnh đại diện phải nhỏ hơn hoặc bằng 4 MB.' : 'Ảnh bìa phải nhỏ hơn hoặc bằng 8 MB.');
    return;
  }
  const body = new FormData();
  body.append('kind', kind);
  body.append('file', file, file.name);
  setProfileMediaBusy(true);
  try {
    const data = await api('/api/profile/media', { method: 'POST', body });
    if (!state.profile || Number(state.profile.id) !== Number(state.user.id)) return;
    state.profile[`${kind}Url`] = data.url || '';
    state.user[`${kind}Url`] = data.url || '';
    renderProfile(state.profile);
    toast(kind === 'avatar' ? 'Đã cập nhật ảnh đại diện.' : 'Đã cập nhật ảnh bìa.', 'success');
  } catch (error) {
    toast(error.message);
  } finally {
    setProfileMediaBusy(false);
  }
}

async function removeProfileMedia(kind) {
  if (profileMediaBusy || !['avatar', 'cover'].includes(kind) ||
      Number(state.profile?.id) !== Number(state.user?.id)) return;
  setProfileMediaBusy(true);
  try {
    await api(`/api/profile/media/${kind}`, { method: 'DELETE' });
    state.profile[`${kind}Url`] = '';
    state.user[`${kind}Url`] = '';
    renderProfile(state.profile);
    toast(kind === 'avatar' ? 'Đã xóa ảnh đại diện.' : 'Đã xóa ảnh bìa.', 'success');
  } catch (error) {
    toast(error.message);
  } finally {
    setProfileMediaBusy(false);
  }
}

async function changeOwnPassword(event) {
  event.preventDefault();
  const form = event.target;
  const button = $('#change-password-button');
  const currentPassword = $('#profile-current-password').value;
  const newPassword = $('#profile-new-password').value;
  const confirmPassword = $('#profile-confirm-password').value;

  if (newPassword.length < 8) {
    toast('Mật khẩu mới phải có ít nhất 8 ký tự.');
    $('#profile-new-password').focus();
    return;
  }
  if (newPassword !== confirmPassword) {
    toast('Xác nhận mật khẩu mới không khớp.');
    $('#profile-confirm-password').focus();
    return;
  }
  if (currentPassword === newPassword) {
    toast('Mật khẩu mới phải khác mật khẩu hiện tại.');
    $('#profile-new-password').focus();
    return;
  }

  button.disabled = true;
  try {
    await api('/api/profile/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword })
    });
    form.reset();
    toast('Đã đổi mật khẩu thành công.', 'success');
  } catch (error) {
    toast(error.message);
    if (error.message.includes('hiện tại không đúng')) $('#profile-current-password').focus();
  } finally {
    button.disabled = false;
  }
}

function openMemberProfile(id) {
  const profileId = Number(id);
  if (!Number.isSafeInteger(profileId) || profileId <= 0) return;
  closeFriendsSidebar();
  navigate('profile', { profileId });
}

function renderSites() {
  if (!isMounted('users')) return;
  $('#sites-list').innerHTML = state.sites.length ? state.sites.map((site) => `<article class="site-card"><span class="site-card-icon" aria-hidden="true">↗</span><div class="site-card-content"><div class="site-card-title"><strong>${escapeHtml(site.displayName)}</strong><span class="state-pill ${site.active ? 'active-pill' : 'inactive-pill'}">${site.active ? 'Đang hoạt động' : 'Đã tắt'}</span></div><code>${escapeHtml(site.siteKey)}</code>${site.url ? `<a class="site-card-url" href="${escapeHtml(site.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(site.url)} <span aria-hidden="true">↗</span></a>` : '<span class="site-card-url muted-url">Chưa có địa chỉ truy cập</span>'}</div><div class="site-card-actions"><button class="button button-small button-secondary" data-edit-site="${site.id}">Sửa</button><button class="button button-small button-danger" data-delete-site="${site.id}">Xoá</button></div></article>`).join('') : '<p class="empty-state">Chưa có site. Thêm site đầu tiên để bắt đầu cấp quyền.</p>';
}

async function loadAccessControl() {
  const [usersData, sitesData] = await Promise.all([api('/api/users'), api('/api/sites')]);
  if (!isMounted('users')) return;
  state.users = Array.isArray(usersData?.items) ? usersData.items : [];
  state.sites = Array.isArray(sitesData?.items) ? sitesData.items : [];
  $('#user-total').textContent = state.users.length;
  $('#user-admin-count').textContent = state.users.filter((user) => user.role === 'admin').length;
  $('#user-active-count').textContent = state.users.filter((user) => user.active).length;
  $('#users-table').innerHTML = state.users.length ? state.users.map((user) => `<tr><td>${user.active ? `<button class="table-profile-link" type="button" data-view-profile="${user.id}"><span class="table-primary">${escapeHtml(user.displayName)}</span><span class="table-secondary">@${escapeHtml(user.username)}</span></button>` : `<span class="table-primary">${escapeHtml(user.displayName)}</span><span class="table-secondary">@${escapeHtml(user.username)}</span>`}</td><td>${rolePill(user.role)}</td><td>${siteAccessPills(user.siteKeys, user.role)}</td><td><span class="state-pill ${user.active ? 'active-pill' : 'inactive-pill'}">${user.active ? 'Đang hoạt động' : 'Đã khoá'}</span></td><td>${dateTime(user.createdAt)}</td><td class="actions"><div class="action-group">${user.active && user.id !== state.user.id ? `<button class="button button-small button-secondary user-message-button" type="button" data-message-user="${user.id}" title="Nhắn tin với ${escapeHtml(user.displayName)}" aria-label="Nhắn tin với ${escapeHtml(user.displayName)}">✉</button>` : ''}<button class="button button-small button-secondary" data-edit-user="${user.id}">Sửa</button>${user.id !== state.user.id ? `<button class="button button-small button-danger" data-delete-user="${user.id}">Xoá</button>` : ''}</div></td></tr>`).join('') : '<tr><td colspan="6" class="empty-state">Chưa có người dùng.</td></tr>';
  renderSites();
}

function auditCategory(action = '') {
  const value = String(action).toLowerCase();
  if (/(docker|stack|container|image|deploy|restart|rebuild|compose)/.test(value)) return 'infrastructure';
  if (/(user|site|role|session|token|security|allowlist|vault|password|auth|login)/.test(value)) return 'access';
  if (/(file|folder|share|upload|archive|drive|trash)/.test(value)) return 'storage';
  return 'system';
}

function auditCategoryLabel(category) {
  return category === 'infrastructure' ? 'Infrastructure' : category === 'access' ? 'Access & Security' : category === 'storage' ? 'Storage' : 'System';
}

function filteredAuditEvents() {
  const query = ($('#audit-search')?.value || '').trim().toLowerCase();
  const category = $('#audit-category-filter')?.value || 'all';
  const actor = $('#audit-actor-filter')?.value || 'all';
  return state.auditEvents.filter((event) => {
    const matchesQuery = !query || [event.actor, event.action, event.target, JSON.stringify(event.details || {})].some((value) => String(value || '').toLowerCase().includes(query));
    return matchesQuery && (category === 'all' || auditCategory(event.action) === category) && (actor === 'all' || event.actor === actor);
  });
}

function renderAudit() {
  if (!isMounted('activity')) return;
  const events = filteredAuditEvents();
  const categories = new Set(state.auditEvents.map((event) => auditCategory(event.action)));
  $('#audit-count').textContent = String(state.auditEvents.length);
  $('#audit-visible-count').textContent = String(events.length);
  $('#audit-actor-count').textContent = String(new Set(state.auditEvents.map((event) => event.actor)).size);
  $('#audit-category-count').textContent = String(categories.size);
  $('#audit-table-body').innerHTML = events.length ? events.map((event) => {
    const category = auditCategory(event.action);
    return `<tr><td>${escapeHtml(dateTime(event.createdAt))}</td><td>${escapeHtml(event.actor)}</td><td><span class="audit-category ${category}">${auditCategoryLabel(category)}</span></td><td><span class="audit-table-action">${escapeHtml(event.action)}</span></td><td><span class="audit-target" title="${escapeHtml(event.target)}">${escapeHtml(event.target)}</span></td><td><button class="audit-open-button" type="button" data-audit-event-id="${event.id}">Inspect</button></td></tr>`;
  }).join('') : '<tr><td colspan="6" class="empty-state">Không có event phù hợp với bộ lọc.</td></tr>';
}

function closeAuditDetail() {
  $('#audit-detail-backdrop')?.classList.remove('is-open');
  const drawer = $('#audit-detail-drawer');
  drawer?.classList.remove('is-open');
  drawer?.setAttribute('aria-hidden', 'true');
}

function openAuditDetail(id) {
  const event = state.auditEvents.find((item) => Number(item.id) === Number(id));
  if (!event || !isMounted('activity')) return;
  const category = auditCategory(event.action);
  $('#audit-detail-title').textContent = event.action;
  $('#audit-detail-metadata').innerHTML = [
    ['Actor', event.actor], ['Category', auditCategoryLabel(category)], ['Target', event.target], ['Created at', dateTime(event.createdAt)], ['Event ID', String(event.id)]
  ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || '–')}</dd></div>`).join('');
  const json = JSON.stringify(event.details || {}, null, 2);
  $('#audit-detail-json').textContent = json;
  $('#audit-detail-drawer').dataset.auditEventId = String(event.id);
  $('#audit-detail-backdrop').classList.add('is-open');
  $('#audit-detail-drawer').classList.add('is-open');
  $('#audit-detail-drawer').setAttribute('aria-hidden', 'false');
}

async function loadAudit() {
  const data = await api('/api/audit');
  if (!isMounted('activity')) return;
  state.auditEvents = data.items || [];
  const actorFilter = $('#audit-actor-filter');
  const selected = actorFilter.value || 'all';
  const actors = [...new Set(state.auditEvents.map((event) => event.actor))].sort((left, right) => left.localeCompare(right, 'vi'));
  actorFilter.innerHTML = '<option value="all">Tất cả actors</option>' + actors.map((actor) => `<option value="${escapeHtml(actor)}">${escapeHtml(actor)}</option>`).join('');
  actorFilter.value = actors.includes(selected) ? selected : 'all';
  renderAudit();
}


async function openNewUserModal(button = null) {
  if (state.user?.role !== 'admin') return;
  if (button) button.disabled = true;
  try {
    const sitesData = await api('/api/sites');
    state.sites = sitesData.items || [];
    openUserModal();
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) button.disabled = false;
  }
}

function openUserModal(user = null) {
  const editing = Boolean(user);
  $('#user-modal-title').textContent = editing ? `Chỉnh sửa ${user.username}` : 'Thêm người dùng';
  $('#user-id').value = user?.id || '';
  $('#user-username').value = user?.username || '';
  $('#user-username').disabled = editing;
  $('#user-display-name').value = user?.displayName || '';
  $('#user-role').value = user?.role || 'viewer';
  $('#user-active').checked = user?.active ?? true;
  $('#user-date-of-birth').value = user?.dateOfBirth || '';
  $('#user-date-of-birth').max = new Date().toISOString().slice(0, 10);
  $('#user-hometown').value = user?.hometown || '';
  $('#user-education').value = user?.education || '';
  $('#user-description').value = user?.description || '';
  $('#user-password').value = '';
  $('#user-password').required = !editing;
  $('#password-label').firstChild.textContent = editing ? 'Mật khẩu mới (không đổi nếu để trống)' : 'Mật khẩu';
  $('#password-help').textContent = editing ? 'Để trống nếu không muốn đổi mật khẩu.' : 'Mật khẩu sẽ được băm trước khi lưu.';
  const selectedSiteKeys = new Set(user?.siteKeys || []);
  $('#user-site-accesses').innerHTML = state.sites.length ? state.sites.filter((site) => site.active).map((site) => `<label class="site-access-choice"><input type="checkbox" data-user-site-access value="${escapeHtml(site.siteKey)}" ${selectedSiteKeys.has(site.siteKey) ? 'checked' : ''} /><span>${escapeHtml(site.displayName)}</span><small>${escapeHtml(site.siteKey)}</small></label>`).join('') : '<p class="field-help">Chưa có site hoạt động để cấp quyền.</p>';
  $('#user-modal').classList.remove('hidden');
  setTimeout(() => (editing ? $('#user-display-name') : $('#user-username')).focus(), 20);
}

function closeUserModal() { $('#user-modal').classList.add('hidden'); }

async function saveUser(event) {
  event.preventDefault();
  const id = $('#user-id').value;
  const payload = { displayName: $('#user-display-name').value.trim(), role: $('#user-role').value, active: $('#user-active').checked, password: $('#user-password').value, dateOfBirth: $('#user-date-of-birth').value, hometown: $('#user-hometown').value.trim(), education: $('#user-education').value.trim(), description: $('#user-description').value.trim(), siteKeys: $$('[data-user-site-access]:checked').map((input) => input.value) };
  if (!id) payload.username = $('#user-username').value.trim();
  try {
    const button = $('#save-user-button'); button.disabled = true;
    const data = await api(id ? `/api/users/${id}` : '/api/users', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    if (Number(id) === Number(state.user.id)) {
      state.user.displayName = data.user.displayName;
      $('#sidebar-name').textContent = state.user.displayName;
      $('#sidebar-avatar').textContent = initials(state.user.displayName);
    }
    toast(id ? 'Đã cập nhật người dùng.' : 'Đã tạo người dùng mới.', 'success');
    closeUserModal();
    if (isMounted('users')) await loadAccessControl();
    else if (isMounted('members')) await loadMembers();
  } catch (error) { toast(error.message); } finally { $('#save-user-button').disabled = false; }
}

async function deleteUser(id) {
  const user = state.users.find((item) => item.id === id);
  if (!user || !await confirmAction({ title: 'Xoá tài khoản người dùng', message: `Bạn có chắc muốn xoá tài khoản “${user.username}”?`, detail: 'Người dùng sẽ mất quyền truy cập vào Remotee.', confirmText: 'Xoá tài khoản', tone: 'danger' })) return;
  try { await api(`/api/users/${id}`, { method: 'DELETE' }); toast('Đã xoá người dùng.', 'success'); await loadAccessControl(); } catch (error) { toast(error.message); }
}

function openSiteModal(site = null) {
  const editing = Boolean(site);
  $('#site-modal-title').textContent = editing ? `Chỉnh sửa ${site.siteKey}` : 'Thêm site';
  $('#site-id').value = site?.id || '';
  $('#site-key').value = site?.siteKey || '';
  $('#site-key').disabled = editing;
  $('#site-display-name').value = site?.displayName || '';
  $('#site-url').value = site?.url || '';
  $('#site-active').checked = site?.active ?? true;
  $('#site-modal').classList.remove('hidden');
  setTimeout(() => (editing ? $('#site-display-name') : $('#site-key')).focus(), 20);
}

function closeSiteModal() { $('#site-modal').classList.add('hidden'); }

async function saveSite(event) {
  event.preventDefault();
  const id = $('#site-id').value;
  const payload = { displayName: $('#site-display-name').value.trim(), url: $('#site-url').value.trim(), active: $('#site-active').checked };
  if (!id) payload.siteKey = $('#site-key').value.trim();
  try {
    const button = $('#save-site-button'); button.disabled = true;
    await api(id ? `/api/sites/${id}` : '/api/sites', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    toast(id ? 'Đã cập nhật site.' : 'Đã thêm site.', 'success');
    closeSiteModal();
    await loadAccessControl();
  } catch (error) { toast(error.message); } finally { $('#save-site-button').disabled = false; }
}

async function deleteSite(id) {
  const site = state.sites.find((item) => item.id === id);
  if (!site || !await confirmAction({ title: 'Xoá site', message: `Bạn có chắc muốn xoá site “${site.displayName}”?`, detail: 'Mọi quyền truy cập gắn với site này cũng sẽ bị thu hồi.', confirmText: 'Xoá site', tone: 'danger' })) return;
  try { await api(`/api/sites/${id}`, { method: 'DELETE' }); toast('Đã xoá site.', 'success'); await loadAccessControl(); } catch (error) { toast(error.message); }
}

async function login(event) {
  event.preventDefault();
  const button = $('#login-submit'); button.disabled = true; button.textContent = 'Đang đăng nhập…';
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: $('#login-username').value.trim(), password: $('#login-password').value }) });
    saveLoginPreference();
    await showApp(data.user);
  } catch (error) { toast(error.message, 'error', { title: 'Đăng nhập thất bại' }); } finally { button.disabled = false; button.innerHTML = 'Đăng nhập <span>→</span>'; }
}

async function logout() {
  await persistVideoProgress({ force: true });
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* Local logout is still safe. */ }
  window.location.replace('/login');
}

document.addEventListener('click', async (event) => {
  const auditEventButton = event.target.closest('[data-audit-event-id]');
  if (auditEventButton) openAuditDetail(Number(auditEventButton.dataset.auditEventId));
  if (event.target.closest('#audit-detail-close') || event.target.closest('#audit-detail-backdrop')) closeAuditDetail();
  if (event.target.closest('#audit-refresh-button')) loadAudit().catch((error) => toast(error.message));
  if (event.target.closest('#audit-copy-details')) writeClipboardText($('#audit-detail-json')?.textContent || '{}').then(() => toast('Đã sao chép audit details.', 'success')).catch(() => toast('Không thể sao chép audit details.'));
  const opensFriendsSidebar = Boolean(event.target.closest('[data-open-friends-sidebar]'));
  const isFriendsInteraction = Boolean(event.target.closest('#friends-sidebar')) || opensFriendsSidebar;
  const isFriendsQuickInteraction = Boolean(event.target.closest('#friends-quick-center'));
  if (event.target.closest('#friends-sidebar-close')) closeFriendsSidebar();
  if (opensFriendsSidebar) {
    closeFriendsQuickPanel();
    setFriendsSidebarOpen(true);
  }
  const sendFriend = event.target.closest('[data-send-friend-request]');
  if (sendFriend) sendFriendRequest(Number(sendFriend.dataset.sendFriendRequest), sendFriend);
  const acceptFriend = event.target.closest('[data-accept-friend-request]');
  if (acceptFriend) acceptFriendRequest(Number(acceptFriend.dataset.acceptFriendRequest), acceptFriend);
  const deleteFriend = event.target.closest('[data-delete-friend-request]');
  if (deleteFriend) deleteFriendRequest(Number(deleteFriend.dataset.deleteFriendRequest), deleteFriend);
  const cancelFriend = event.target.closest('[data-cancel-friend-request]');
  if (cancelFriend) deleteFriendRequest(Number(cancelFriend.dataset.cancelFriendRequest), cancelFriend, true);
  const dismissAcceptance = event.target.closest('[data-dismiss-friend-acceptance]');
  if (dismissAcceptance) dismissFriendAcceptance(Number(dismissAcceptance.dataset.dismissFriendAcceptance), dismissAcceptance);
  if (state.friendsSidebarOpen && !isFriendsInteraction) closeFriendsSidebar();
  if (friendsQuickOpen && !isFriendsQuickInteraction) closeFriendsQuickPanel();
  const isNotificationInteraction = Boolean(event.target.closest('#notification-center'));
  if (event.target.closest('#notification-button')) toggleNotificationPanel();
  const pinnedNotification = event.target.closest('[data-notification-pin]');
  if (pinnedNotification) togglePinnedNotification(pinnedNotification.dataset.notificationPin);
  const chatNotification = event.target.closest('[data-chat-notification]');
  if (chatNotification) {
    const item = state.notifications.find((notification) => notification.type === 'chat' && Number(notification.conversationId) === Number(chatNotification.dataset.chatNotification));
    if (item) item.read = true;
    persistNotifications();
    renderNotifications();
    closeNotificationPanel();
    openChatPip(Number(chatNotification.dataset.chatNotification));
  }
  if (event.target.closest('#notification-show-all')) {
    state.notificationShowAll = !state.notificationShowAll;
    renderNotifications();
  }
  if (state.notificationOpen && !isNotificationInteraction) closeNotificationPanel();
  const dashboardStack = event.target.closest('[data-dashboard-stack-id]');
  if (dashboardStack) { event.preventDefault(); await openDashboardStack(Number(dashboardStack.dataset.dashboardStackId)); return; }
  const nav = event.target.closest('[data-screen]');
  if (nav) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(nav.dataset.screen);
  }
  const profileMediaSelect = event.target.closest('[data-profile-media-select]');
  if (profileMediaSelect) selectProfileMedia(profileMediaSelect.dataset.profileMediaSelect);
  const profileMediaRemove = event.target.closest('[data-profile-media-remove]');
  if (profileMediaRemove) void removeProfileMedia(profileMediaRemove.dataset.profileMediaRemove);
  const settingsSectionLink = event.target.closest('[data-settings-section-link]');
  if (settingsSectionLink) {
    event.preventDefault();
    const sectionId = settingsSectionLink.dataset.settingsSectionLink;
    const target = document.getElementById(sectionId);
    if (target) {
      setActiveSettingsSection(sectionId);
      target.scrollIntoView({ behavior: uiSettings.reduceMotion ? 'auto' : 'smooth', block: 'start' });
      const url = new URL(window.location.href);
      url.hash = sectionId;
      window.history.replaceState(window.history.state, '', url);
      if (window.innerWidth <= 1120) settingsSectionLink.scrollIntoView({ behavior: uiSettings.reduceMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
    }
  }
  const accentButton = event.target.closest('[data-setting-accent]');
  if (accentButton) {
    updateUiSetting('accent', accentButton.dataset.settingAccent, false,
      `Đã lưu màu ${accentButton.getAttribute('aria-label') || ''} vào database`.trim());
  }
  if (event.target.closest('#settings-reset-local')) resetLocalSettings();
  if (event.target.closest('#security-refresh-center')) loadSecurityCenter().catch(e=>toast(e.message));
  if (event.target.closest('#security-open-token-form')) openSecurityTokenForm();
  if (event.target.closest('#security-open-allowlist-form')) { $('#security-allowlist-form').reset(); $('#security-allowlist-modal').classList.remove('hidden'); $('#security-allowlist-cidr').focus(); }
  if (event.target.closest('#security-open-vault-form')) { $('#security-vault-form').reset(); $('#security-vault-modal').classList.remove('hidden'); $('#security-vault-name').focus(); }
  if (event.target.closest('#security-read-notifications')) { api('/api/security/notifications/read',{method:'POST'}).then(loadSecurityCenter).catch(e=>toast(e.message)); }
  if (event.target.closest('#security-revoke-other-sessions') && await confirmAction({ title: 'Đăng xuất thiết bị khác', message: 'Đăng xuất tất cả phiên đăng nhập trên các thiết bị khác?', confirmText: 'Đăng xuất thiết bị khác', tone: 'warning' })) { api('/api/security/sessions/revoke-others',{method:'POST'}).then(loadSecurityCenter).catch(e=>toast(e.message)); }
  if (event.target.closest('#security-verify-audit')) api('/api/security/audit-integrity').then((data)=>{ renderSecurityAudit(data); renderSecurityPosture(); }).catch(e=>toast(e.message));
  const revokeSecuritySession=event.target.closest('[data-security-revoke-session]'); if(revokeSecuritySession&&await confirmAction({ title: 'Thu hồi phiên đăng nhập', message: 'Phiên đăng nhập này sẽ bị vô hiệu hoá ngay lập tức.', confirmText: 'Thu hồi phiên', tone: 'danger' })) api(`/api/security/sessions?sessionId=${encodeURIComponent(revokeSecuritySession.dataset.securityRevokeSession)}`,{method:'DELETE'}).then(loadSecurityCenter).catch(e=>toast(e.message));
  const revokeSecurityToken=event.target.closest('[data-security-revoke-token]'); if(revokeSecurityToken&&await confirmAction({ title: 'Thu hồi API token', message: 'Các ứng dụng đang dùng token này sẽ không thể tiếp tục xác thực.', confirmText: 'Thu hồi token', tone: 'danger' })) api(`/api/security/tokens/${revokeSecurityToken.dataset.securityRevokeToken}`,{method:'DELETE'}).then(loadSecurityCenter).catch(e=>toast(e.message));
  const deleteAllowlist=event.target.closest('[data-security-delete-allowlist]'); if(deleteAllowlist&&await confirmAction({ title: 'Xoá CIDR khỏi allowlist', message: 'Địa chỉ mạng này sẽ không còn được phép truy cập theo chính sách allowlist.', confirmText: 'Xoá CIDR', tone: 'danger' })) api(`/api/security/allowlist/${deleteAllowlist.dataset.securityDeleteAllowlist}`,{method:'DELETE'}).then(loadSecurityCenter).catch(e=>toast(e.message));
  const deleteSecret=event.target.closest('[data-security-delete-secret]'); if(deleteSecret&&await confirmAction({ title: 'Xoá secret khỏi Vault', message: 'Secret này sẽ bị xoá vĩnh viễn khỏi kho bảo mật.', detail: 'Các dịch vụ đang tham chiếu secret có thể ngừng hoạt động.', confirmText: 'Xoá secret', tone: 'danger' })) api(`/api/security/vault/${deleteSecret.dataset.securityDeleteSecret}`,{method:'DELETE'}).then(loadSecurityCenter).catch(e=>toast(e.message));
  if(event.target.closest('#security-copy-token')) writeClipboardText($('#security-token-raw').value).then(()=>toast('Đã sao chép token.','success')).catch(()=>toast('Không thể sao chép token.'));
  if(event.target.matches('[data-close-security-reauth]')||event.target===$('#security-reauth-modal')) closeSecurityReauth(true);
  if(event.target.matches('[data-close-security-token]')||event.target===$('#security-token-modal')) closeSecurityModal('security-token-modal');
  if(event.target.matches('[data-close-security-allowlist]')||event.target===$('#security-allowlist-modal')) closeSecurityModal('security-allowlist-modal');
  if(event.target.matches('[data-close-security-vault]')||event.target===$('#security-vault-modal')) closeSecurityModal('security-vault-modal');
  if (event.target.closest('#pause-upload-button')) pauseUpload();
  if (event.target.closest('#resume-upload-button')) resumeUpload();
  if (event.target.closest('#cancel-upload-button')) { if (activeArchiveJob) cancelArchiveDownload(); else cancelUpload(); }
  if (event.target.closest('#dismiss-transfer-button')) dismissTransferState();
  const fileViewButton = event.target.closest('[data-file-view]');
  if (fileViewButton) setFileViewMode(fileViewButton.dataset.fileView);
  const fileLoadMore = event.target.closest('[data-file-load-more]');
  if (fileLoadMore && !fileLoadMore.disabled) {
    fileLoadMore.disabled = true;
    fileLoadMore.setAttribute('aria-busy', 'true');
    loadFiles(state.filePath, { append: true })
      .catch((error) => toast(error.message))
      .finally(() => {
        if (fileLoadMore.isConnected) {
          fileLoadMore.disabled = false;
          fileLoadMore.removeAttribute('aria-busy');
        }
      });
  }
  const fileMenuToggle = event.target.closest('[data-file-menu-toggle]');
  const isFileMenuInteraction = Boolean(event.target.closest('#file-context-menu'));
  if (fileMenuToggle) openFileActionMenu(fileMenuToggle);
  else if (!isFileMenuInteraction) closeFileActionMenu();
  const filePreview = event.target.closest('[data-file-preview]');
  if (filePreview) openFilePreview(filePreview.dataset.filePreview, filePreview.dataset.filePreviewPath);
  const fileInfo = event.target.closest('[data-file-info]');
  if (fileInfo) openFileInfo(fileInfo.dataset.fileInfo);
  const fileArchive = event.target.closest('[data-file-archive]');
  if (fileArchive) startFolderDownload(fileArchive.dataset.fileArchive);
  const fileDownload = event.target.closest('[data-file-download]');
  if (fileDownload) { trackBrowserDownload(fileDownload.dataset.fileDownload); window.setTimeout(closeFileActionMenu, 0); }
  const clientFileDownload = event.target.closest('[data-client-file-download]');
  if (clientFileDownload) downloadClientFile(clientFileDownload.dataset.clientFileDownload);
  const fileOpen = event.target.closest('[data-file-open]');
  if (fileOpen) { openDirectory(fileOpen.dataset.fileOpen); closeFileActionMenu(); }
  if (event.target.closest('#refresh-file-volumes')) {
    loadFileVolumes().then(() => toast('Đã quét lại các ổ đĩa.', 'success'));
  }
  if (event.target.closest('#connect-client-drive')) connectClientDrive();
  if (event.target.closest('#file-share-history-button')) openFileShareHistory();
  if (event.target.closest('#file-share-history-refresh')) loadFileShareHistory();
  const copyHistoryShare = event.target.closest('[data-file-share-history-copy]');
  if (copyHistoryShare) copyFileShareHistoryLink(copyHistoryShare.dataset.fileShareHistoryCopy);
  const revokeHistoryShare = event.target.closest('[data-file-share-history-revoke]');
  if (revokeHistoryShare) revokeFileShareHistoryLink(revokeHistoryShare.dataset.fileShareHistoryRevoke);
  if (event.target.closest('#file-paste-button')) pasteFileClipboard();
  if (event.target.closest('#file-clear-clipboard-button')) clearFileClipboard();
  if (event.target.closest('#file-up-button')) openDirectory(parentDirectory(state.filePath));
  if (event.target.closest('#file-new-folder-button')) openFileModal('folder');
  if (event.target.closest('#folder-upload-button')) $('#folder-upload-input').click();
  if (event.target.closest('#file-upload-button')) $('#file-upload-input').click();
  if (event.target.closest('[data-close-file-move-picker]')) { closeFileMovePicker(); return; }
  const movePickerOpen = event.target.closest('[data-file-move-picker-open]');
  if (movePickerOpen) { await loadFileMovePickerDirectory(movePickerOpen.dataset.fileMovePickerOpen || ''); return; }
  if (event.target.closest('#file-move-picker-root')) { await loadFileMovePickerDirectory(''); return; }
  if (event.target.closest('#file-move-picker-up')) { await loadFileMovePickerDirectory(parentDirectory(fileMovePickerState.path)); return; }
  if (event.target.closest('#file-move-picker-confirm')) { await confirmFileMovePicker(); return; }
  const fileCopy = event.target.closest('[data-file-copy]');
  if (fileCopy) setFileClipboard(fileCopy.dataset.fileCopy, 'copy');
  const fileMove = event.target.closest('[data-file-move]');
  if (fileMove) moveFileToDestination(fileMove.dataset.fileMove);
  const fileCut = event.target.closest('[data-file-cut]');
  if (fileCut) setFileClipboard(fileCut.dataset.fileCut, 'move');
  const fileRename = event.target.closest('[data-file-rename]');
  if (fileRename) { openFileModal('rename', state.files.find((file) => file.path === fileRename.dataset.fileRename)); closeFileActionMenu(); }
  const fileDelete = event.target.closest('[data-file-delete]');
  if (fileDelete) { deleteFile(fileDelete.dataset.fileDelete); closeFileActionMenu(); }
  const fileShare = event.target.closest('[data-file-share]');
  if (fileShare) { openShareModal(fileShare.dataset.fileShare); closeFileActionMenu(); }
  if (event.target.closest('#file-info-create-share')) createFileInfoShare();
  const copyInfoShare = event.target.closest('[data-file-info-copy-share]');
  if (copyInfoShare) copyFileInfoShare(copyInfoShare.dataset.fileInfoCopyShare);
  const revokeInfoShare = event.target.closest('[data-file-info-revoke-share]');
  if (revokeInfoShare) revokeFileInfoShare(revokeInfoShare.dataset.fileInfoRevokeShare);
  if (event.target.closest('#copy-share-link-button')) copyShareLink();
  if (event.target.closest('#revoke-share-link-button')) revokeShareLink();
  const dockerView = event.target.closest('[data-docker-view]');
  if (dockerView) setDockerView(dockerView.dataset.dockerView);
  const stackFilter = event.target.closest('[data-stack-filter]');
  if (stackFilter) setStackHealthFilter(stackFilter.dataset.stackFilter);
  if (event.target.closest('#add-stack-button')) openStackEditor();
  const stackOpen = event.target.closest('[data-stack-open]');
  if (stackOpen) openStackDetail(Number(stackOpen.dataset.stackOpen));
  const stackProjectOpen = event.target.closest('[data-stack-project-open]');
  if (stackProjectOpen) {
    const managed = state.stacks.find((stack) => stack.key === stackProjectOpen.dataset.stackProjectOpen);
    if (managed) openStackDetail(Number(managed.id));
    else { setDockerView('stacks'); toast('Project này được phát hiện nhưng chưa được nhập vào Remotee.'); }
  }
  const stackImport = event.target.closest('[data-stack-import-project]');
  if (stackImport) importDiscoveredStack(stackImport.dataset.stackImportProject, stackImport);
  const stackAction = event.target.closest('[data-stack-action]');
  if (stackAction) operateStack(Number(stackAction.dataset.stackId), stackAction.dataset.stackAction);
  const stackEdit = event.target.closest('[data-stack-edit]');
  if (stackEdit) openStackEditor(Number(stackEdit.dataset.stackEdit));
  const stackDetailTab = event.target.closest('[data-stack-detail-tab]');
  if (stackDetailTab) selectStackDetailTab(stackDetailTab.dataset.stackDetailTab);
  if (event.target.closest('#stack-refresh-logs')) loadStackLogs();
  const stackRollback = event.target.closest('[data-stack-rollback]');
  if (stackRollback) rollbackStack(Number(stackRollback.dataset.stackId), Number(stackRollback.dataset.stackRollback));
  if (event.target.closest('#stack-delete-button')) deleteStack(Number($('#stack-delete-button').dataset.stackId));
  const stackEditorMode = event.target.closest('[data-stack-editor-mode]');
  if (stackEditorMode) setStackEditorMode(stackEditorMode.dataset.stackEditorMode);
  if (event.target.closest('#stack-import-compose')) $('#stack-compose-file').click();
  if (event.target.closest('#stack-generate-compose')) generateStackFromWizard();
  if (event.target.closest('#stack-add-secret')) addStackSecretRow();
  const removeStackSecret = event.target.closest('[data-stack-remove-secret]');
  if (removeStackSecret) removeStackSecret.closest('.stack-secret-row')?.remove();
  const containerAction = event.target.closest('[data-container-action]'); if (containerAction) operateContainer(containerAction.dataset.containerId, containerAction.dataset.containerAction);
  if (event.target.closest('#add-container-button')) openContainerModal();
  if (event.target.closest('#add-image-button')) openImageModal();
  const imageAction = event.target.closest('[data-image-action]');
  if (imageAction) {
    const image = state.images.find((item) => item.id === imageAction.dataset.imageId);
    if (imageAction.dataset.imageAction === 'tag' && image) openImageModal(image);
    if (imageAction.dataset.imageAction === 'remove') deleteImage(imageAction.dataset.imageId);
  }
  const addUserButton = event.target.closest('#add-user-button');
  if (addUserButton) openNewUserModal(addUserButton);
  const viewProfile = event.target.closest('[data-view-profile]'); if (viewProfile) { if (viewProfile.closest('#friends-quick-panel')) closeFriendsQuickPanel(); openMemberProfile(viewProfile.dataset.viewProfile); }
  const messageUser = event.target.closest('[data-message-user]');
  if (messageUser) {
    if (messageUser.closest('#friends-sidebar')) closeFriendsSidebar();
    if (messageUser.closest('#friends-quick-panel')) closeFriendsQuickPanel();
    startDirectChat(Number(messageUser.dataset.messageUser));
  }
  const edit = event.target.closest('[data-edit-user]'); if (edit) openUserModal(state.users.find((user) => String(user.id) === edit.dataset.editUser));
  const remove = event.target.closest('[data-delete-user]'); if (remove) deleteUser(Number(remove.dataset.deleteUser));
  if (event.target.closest('#add-site-button')) openSiteModal();
  const editSite = event.target.closest('[data-edit-site]'); if (editSite) openSiteModal(state.sites.find((site) => String(site.id) === editSite.dataset.editSite));
  const removeSite = event.target.closest('[data-delete-site]'); if (removeSite) deleteSite(Number(removeSite.dataset.deleteSite));
  if (event.target.matches('[data-close-modal]') || event.target === $('#user-modal')) closeUserModal();
  if (event.target.matches('[data-close-site-modal]') || event.target === $('#site-modal')) closeSiteModal();
  if (event.target.matches('[data-close-stack-editor]') || event.target === $('#stack-editor-modal')) closeStackEditor();
  if (event.target.matches('[data-close-stack-detail]') || event.target === $('#stack-detail-modal')) closeStackDetail();
  if (event.target.matches('[data-close-container-modal]') || event.target === $('#container-modal')) closeContainerModal();
  if (event.target.matches('[data-close-image-modal]') || event.target === $('#image-modal')) closeImageModal();
  if (event.target.matches('[data-close-file-modal]') || event.target === $('#file-modal')) closeFileModal();
  if (event.target.closest('#file-text-save')) saveTextEditor();
  if (event.target.matches('[data-close-file-text]') || event.target === $('#file-text-modal')) closeTextEditor();
  if (event.target.matches('[data-close-file-image]') || event.target === $('#file-image-viewer-modal')) closeImageViewer();
  if (event.target.matches('[data-close-file-video]')) void closeVideoViewer();
  else if (event.target === $('#file-video-viewer-modal')) minimizeVideoViewer();
  if (event.target.closest('[data-image-zoom-out]')) zoomImageViewer(0.8);
  if (event.target.closest('[data-image-zoom-in]')) zoomImageViewer(1.25);
  if (event.target.closest('[data-image-fit]')) fitImageViewer();
  if (event.target.closest('#file-video-resume-continue')) { void resumeVideoFromSavedPosition(); return; }
  if (event.target.closest('#file-video-resume-restart')) { void restartVideoFromBeginning(); return; }
  if (event.target.closest('#file-video-play')) toggleVideoPlayback();
  const videoSeek = event.target.closest('[data-video-seek]');
  if (videoSeek) seekVideo(Number(videoSeek.dataset.videoSeek));
  if (event.target.closest('#file-video-mute')) { const video = $('#file-video-player'); video.muted = !video.muted; updateVideoControls(); }
  if (event.target.closest('#file-video-pip')) void toggleVideoPictureInPicture();
  if (event.target.closest('#file-video-fullscreen')) toggleVideoFullscreen();
  if (event.target.matches('[data-close-file-info-modal]') || event.target === $('#file-info-modal')) closeFileInfoModal();
  if (event.target.matches('[data-close-file-share-history]') || event.target === $('#file-share-history-modal')) closeFileShareHistory();
  if (event.target.matches('[data-close-share-modal]') || event.target === $('#share-modal')) closeShareModal();
});

document.addEventListener('dragstart', beginServerFileDrag);
document.addEventListener('dragend', endServerFileDrag);

document.addEventListener('dragenter', (event) => {
  const mode = fileTransferMode(event.dataTransfer);
  if (!isMounted('files') || !mode) return;
  const targetElement = dragPointElement(event);
  if (!targetElement?.closest('.files-workspace')) return;
  event.preventDefault();
  fileDropDepth += 1;
  showFileDropOverlay(fileDropTarget(event), mode, activeServerFileDrag);
});

document.addEventListener('dragover', (event) => {
  const mode = fileTransferMode(event.dataTransfer);
  if (!isMounted('files') || !mode) return;
  const targetElement = dragPointElement(event);
  if (!targetElement?.closest('.files-workspace')) return;
  event.preventDefault();
  const target = fileDropTarget(event);
  const moveStatus = mode === 'move' ? internalFileMoveStatus(activeServerFileDrag, target.path) : null;
  if (event.dataTransfer) event.dataTransfer.dropEffect = mode === 'move'
    ? moveStatus?.allowed ? 'move' : 'none'
    : state.filePermissions?.canModify ? 'copy' : 'none';
  showFileDropOverlay(target, mode, activeServerFileDrag);
});

document.addEventListener('dragleave', (event) => {
  if (!isMounted('files') || !fileTransferMode(event.dataTransfer)) return;
  const targetElement = dragEventElement(event);
  if (!targetElement?.closest('.files-workspace')) return;
  fileDropDepth = Math.max(0, fileDropDepth - 1);
  if (fileDropDepth === 0) hideFileDropOverlay();
});

document.addEventListener('drop', (event) => {
  const mode = fileTransferMode(event.dataTransfer);
  if (!isMounted('files') || !mode) return;
  const targetElement = dragPointElement(event);
  if (!targetElement?.closest('.files-workspace')) return;
  event.preventDefault();
  event.stopPropagation();
  if (mode === 'move') void handleInternalFileDrop(event);
  else void handleExternalFileDrop(event);
});

document.addEventListener('dblclick', (event) => {
  if (event.target.closest('button, a, input, select, textarea')) return;
  const directoryRow = event.target.closest('[data-file-directory]');
  if (directoryRow) openDirectory(directoryRow.dataset.fileDirectory);
});

document.addEventListener('input', (event) => {
  if (event.target.matches('#audit-search')) renderAudit();
  if (event.target.matches('#stack-search')) renderStacks();
  if (event.target.matches('#container-search')) renderContainers();
  if (event.target.matches('#image-search')) renderImages();
  if (event.target.matches('#member-search')) renderMembers();
  if (event.target.matches('#friends-search')) renderFriends();
  if (event.target.matches('#file-share-history-search')) renderFileShareHistory();
  if (event.target.matches('#file-text-content')) updateTextEditorStats();
  if (event.target.matches('#file-video-timeline')) {
    const video = $('#file-video-player');
    dismissVideoResumePrompt();
    if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = (Number(event.target.value) / 1000) * video.duration;
    updateVideoControls();
  }
  if (event.target.matches('#file-video-volume')) {
    const video = $('#file-video-player');
    video.volume = Number(event.target.value);
    video.muted = video.volume === 0;
    updateVideoControls();
  }
  if (event.target.matches('#settings-warning-threshold')) $('#settings-warning-value').textContent = `${event.target.value}%`;
  if (event.target.matches('#settings-critical-threshold')) $('#settings-critical-value').textContent = `${event.target.value}%`;
});

document.addEventListener('submit', (event) => {
  if (event.target.matches('#security-reauth-form')) { submitSecurityReauth(event); return; }
  if (event.target.matches('#security-token-form')) { submitSecurityToken(event); return; }
  if (event.target.matches('#security-allowlist-form')) { submitSecurityAllowlist(event); return; }
  if (event.target.matches('#security-vault-form')) { submitSecurityVault(event); return; }
  if (event.target.matches('#profile-form')) saveProfile(event);
  if (event.target.matches('#profile-password-form')) changeOwnPassword(event);
});

document.addEventListener('change', async (event) => {
  if (event.target.matches('#audit-category-filter, #audit-actor-filter')) { renderAudit(); return; }
  if (event.target.matches('#file-share-history-status')) {
    renderFileShareHistory();
    return;
  }
  if (event.target.matches('#share-access-scope')) {
    syncShareAccessScope();
    return;
  }
  if (event.target.matches('#share-user-list input[type="checkbox"]')) {
    const userId = Number(event.target.value);
    if (event.target.checked) shareRecipientSelection.add(userId);
    else shareRecipientSelection.delete(userId);
    $('#share-recipient-count').textContent = `${shareRecipientSelection.size} đã chọn`;
    return;
  }
  if (event.target.matches('#file-volume-select')) {
    await selectFileVolume(event.target.value);
    return;
  }
  if (event.target.matches('#stack-compose-file')) { await importStackComposeFile(event.target.files?.[0]); event.target.value = ''; return; }
  if (event.target.matches('#profile-avatar-input')) { await uploadProfileMedia('avatar', event.target.files?.[0]); event.target.value = ''; return; }
  if (event.target.matches('#profile-cover-input')) { await uploadProfileMedia('cover', event.target.files?.[0]); event.target.value = ''; return; }
  if (event.target.matches('#file-video-speed')) { $('#file-video-player').playbackRate = Number(event.target.value) || 1; return; }
  if (event.target.matches('#file-video-resolution')) { applyVideoDisplayHeight(event.target.value); return; }
  if (event.target.matches('[data-language-select]')) {
    updateUiSetting('language', event.target.value, false, 'Đã lưu ngôn ngữ giao diện vào database');
    return;
  }
  if (event.target.matches('[data-setting-theme]')) {
    uiSettings.themeMode = event.target.value;
    persistUiSettings();
    applyUiSettings();
    syncSettingsControls();
    const label = event.target.value === 'system' ? 'hệ thống' : event.target.value === 'dark' ? 'tối' : 'sáng';
    scheduleUserPreferencesSave(`Đã lưu chế độ ${label} vào database`);
    return;
  }
  if (event.target.matches('#settings-density')) { updateUiSetting('density', event.target.value, false, 'Đã lưu mật độ giao diện vào database'); return; }
  if (event.target.matches('#settings-font-size')) { updateUiSetting('fontSize', event.target.value, false, 'Đã lưu cỡ chữ hiển thị vào database'); return; }
  if (event.target.matches('#settings-reduce-motion')) { updateUiSetting('reduceMotion', event.target.checked, false, 'Đã lưu tùy chọn chuyển động vào database'); return; }
  if (event.target.matches('#settings-show-contacts')) { updateUiSetting('showContacts', event.target.checked, false, 'Đã lưu tùy chọn liên hệ vào database'); return; }
  if (event.target.matches('#settings-dashboard-refresh')) { updateUiSetting('dashboardRefreshSeconds', Number(event.target.value), true, 'Đã lưu nhịp Dashboard vào database'); return; }
  if (event.target.matches('#settings-health-refresh')) { updateUiSetting('healthRefreshSeconds', Number(event.target.value), true, 'Đã lưu nhịp kiểm tra sức khỏe vào database'); return; }
  if (event.target.matches('#settings-warning-threshold')) {
    const warning = Number(event.target.value);
    const critical = Math.max(uiSettings.criticalThreshold, warning + 1);
    uiSettings = normalizeUiSettings({ ...uiSettings, warningThreshold: warning, criticalThreshold: critical });
    persistUiSettings(); applyUiSettings(); syncSettingsControls();
    scheduleUserPreferencesSave('Đã lưu ngưỡng cảnh báo vào database'); return;
  }
  if (event.target.matches('#settings-critical-threshold')) {
    const critical = Number(event.target.value);
    const warning = Math.min(uiSettings.warningThreshold, critical - 1);
    uiSettings = normalizeUiSettings({ ...uiSettings, warningThreshold: warning, criticalThreshold: critical });
    persistUiSettings(); applyUiSettings(); syncSettingsControls();
    scheduleUserPreferencesSave('Đã lưu ngưỡng nguy cấp vào database'); return;
  }
  if (event.target.matches('#activity-visibility-toggle')) {
    await updateActivityVisibility(event.target.checked);
    return;
  }
  const folderUpload = event.target.matches('#folder-upload-input');
  if (!folderUpload && !event.target.matches('#file-upload-input')) return;
  await uploadFiles(event.target.files, folderUpload);
  event.target.value = '';
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#file-move-picker-modal')?.classList.contains('hidden')) { event.preventDefault(); closeFileMovePicker(); return; }
  const textModalOpen = !$('#file-text-modal')?.classList.contains('hidden');
  const imageModalOpen = !$('#file-image-viewer-modal')?.classList.contains('hidden');
  const videoModalOpen = !$('#file-video-viewer-modal')?.classList.contains('hidden');
  if (textModalOpen && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveTextEditor(); return; }
  if (textModalOpen && event.target === $('#file-text-content') && event.key === 'Tab') {
    event.preventDefault();
    const textarea = event.target;
    const start = textarea.selectionStart;
    textarea.setRangeText('  ', start, textarea.selectionEnd, 'end');
    updateTextEditorStats();
    return;
  }
  if (event.key === 'Escape' && textModalOpen) { event.preventDefault(); closeTextEditor(); return; }
  if (event.key === 'Escape' && imageModalOpen) { event.preventDefault(); closeImageViewer(); return; }
  if (event.key === 'Escape' && videoModalOpen && videoPlayerIsFullscreen()) { event.preventDefault(); toggleVideoFullscreen(); return; }
  if (event.key === 'Escape' && videoModalOpen && videoPlayerIsInlinePictureInPicture()) { event.preventDefault(); void closeVideoViewer(); return; }
  if (event.key === 'Escape' && videoModalOpen) { event.preventDefault(); minimizeVideoViewer(); return; }
  if (videoModalOpen && !event.target.closest('input, select, textarea')) {
    if (event.code === 'Space') { event.preventDefault(); toggleVideoPlayback(); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); seekVideo(-10); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); seekVideo(10); return; }
  }
  if (imageModalOpen && (event.key === '+' || event.key === '=')) { event.preventDefault(); zoomImageViewer(1.25); return; }
  if (imageModalOpen && event.key === '-') { event.preventDefault(); zoomImageViewer(0.8); return; }
  if (imageModalOpen && event.key === '0') { event.preventDefault(); fitImageViewer(); return; }
  const fileMenu = $('#file-context-menu');
  if (event.key === 'Escape' && fileMenu && !fileMenu.classList.contains('hidden')) {
    closeFileActionMenu();
  }
  if (event.key === 'Escape' && state.friendsSidebarOpen) {
    closeFriendsSidebar();
    $('#friends-sidebar-button')?.focus();
  }
  if (event.key === 'Escape' && friendsQuickOpen) {
    closeFriendsQuickPanel();
    $('#friends-sidebar-button')?.focus();
  }
  if (event.key === 'Escape' && state.notificationOpen) {
    closeNotificationPanel();
    $('#notification-button')?.focus();
  }
});

$('#login-form').addEventListener('submit', login);
$('#login-remember').addEventListener('change', () => {
  if (!$('#login-remember').checked) saveLoginPreference();
});
$('#logout-button').addEventListener('click', logout);
$('#refresh-button')?.addEventListener('click', refreshScreen);
$('#friends-sidebar-button')?.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  toggleFriendsQuickPanel();
}, { capture: true });
$('#friends-sidebar-backdrop')?.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  closeFriendsSidebar();
});
$('#theme-toggle').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
$('#user-form').addEventListener('submit', saveUser);
$('#site-form').addEventListener('submit', saveSite);
$('#stack-editor-form').addEventListener('submit', saveStack);
$('#container-form').addEventListener('submit', saveContainer);
$('#image-form').addEventListener('submit', saveImage);
$('#file-form').addEventListener('submit', saveFile);
$('#share-form').addEventListener('submit', saveShare);

const fileImagePreview = $('#file-image-preview');
const fileImageStage = $('#file-image-stage');
fileImagePreview.addEventListener('load', () => {
  fileImageStage.classList.remove('is-loading');
  $('#file-image-details').textContent = `${fileImagePreview.naturalWidth.toLocaleString('vi-VN')} × ${fileImagePreview.naturalHeight.toLocaleString('vi-VN')} px`;
  fitImageViewer();
});
fileImagePreview.addEventListener('error', () => {
  fileImageStage.classList.remove('is-loading');
  $('#file-image-details').textContent = 'Không thể hiển thị ảnh';
  toast('Trình duyệt không hỗ trợ định dạng ảnh này hoặc tệp bị lỗi.');
});
fileImageStage.addEventListener('wheel', (event) => {
  if ($('#file-image-viewer-modal').classList.contains('hidden')) return;
  event.preventDefault();
  zoomImageViewer(event.deltaY < 0 ? 1.12 : 0.89, event.clientX, event.clientY);
}, { passive: false });
fileImageStage.addEventListener('dblclick', (event) => { event.preventDefault(); fitImageViewer(); });
fileImageStage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target !== fileImagePreview) return;
  imageViewerState.dragging = true;
  imageViewerState.pointerId = event.pointerId;
  imageViewerState.startX = event.clientX;
  imageViewerState.startY = event.clientY;
  imageViewerState.originX = imageViewerState.x;
  imageViewerState.originY = imageViewerState.y;
  fileImageStage.setPointerCapture?.(event.pointerId);
  fileImageStage.classList.add('is-dragging');
});
fileImageStage.addEventListener('pointermove', (event) => {
  if (!imageViewerState.dragging || imageViewerState.pointerId !== event.pointerId) return;
  imageViewerState.x = imageViewerState.originX + event.clientX - imageViewerState.startX;
  imageViewerState.y = imageViewerState.originY + event.clientY - imageViewerState.startY;
  applyImageViewerTransform();
});
const stopImageDragging = (event) => {
  if (!imageViewerState.dragging || (event.pointerId !== undefined && imageViewerState.pointerId !== event.pointerId)) return;
  imageViewerState.dragging = false;
  imageViewerState.pointerId = null;
  fileImageStage.classList.remove('is-dragging');
};
fileImageStage.addEventListener('pointerup', stopImageDragging);
fileImageStage.addEventListener('pointercancel', stopImageDragging);

const fileVideoPlayer = $('#file-video-player');
['timeupdate', 'play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange'].forEach((eventName) => fileVideoPlayer.addEventListener(eventName, updateVideoControls));
fileVideoPlayer.addEventListener('timeupdate', scheduleVideoProgressSave);
fileVideoPlayer.addEventListener('pause', () => { if (!fileVideoPlayer.ended) void persistVideoProgress({ force: true }); });
fileVideoPlayer.addEventListener('seeked', () => void persistVideoProgress({ force: true }));
fileVideoPlayer.addEventListener('ended', () => void persistVideoProgress({ force: true }));
fileVideoPlayer.addEventListener('loadedmetadata', () => {
  $('#file-video-loading').classList.add('hidden');
  updateVideoControls();
  syncVideoPictureInPictureUi();
  if (videoProgressState) {
    videoProgressState.metadataReady = true;
    videoProgressState.durationSeconds = Number(fileVideoPlayer.duration) || videoProgressState.durationSeconds;
    maybeShowVideoResumePrompt();
  }
});
fileVideoPlayer.addEventListener('canplay', () => $('#file-video-loading').classList.add('hidden'));
fileVideoPlayer.addEventListener('waiting', () => $('#file-video-loading').classList.remove('hidden'));
fileVideoPlayer.addEventListener('playing', () => $('#file-video-loading').classList.add('hidden'));
fileVideoPlayer.addEventListener('error', () => {
  $('#file-video-loading').classList.add('hidden');
  syncVideoPictureInPictureUi();
  toast('Không thể phát video. Codec của tệp có thể không được trình duyệt hỗ trợ.');
});
fileVideoPlayer.addEventListener('enterpictureinpicture', () => {
  videoViewerPipMinimized = true;
  $('#file-video-viewer-modal')?.classList.add('is-pip-minimized');
  syncVideoPictureInPictureUi();
  toast('Video đang tiếp tục phát ở cửa sổ Picture-in-Picture.', 'success');
});
fileVideoPlayer.addEventListener('leavepictureinpicture', () => {
  const shouldClose = videoViewerPipMinimized && !videoViewerClosing && Boolean(fileVideoPlayer.currentSrc);
  videoViewerPipMinimized = false;
  $('#file-video-viewer-modal')?.classList.remove('is-pip-minimized');
  if (shouldClose) {
    void closeVideoViewer();
    return;
  }
  syncVideoPictureInPictureUi();
});
fileVideoPlayer.addEventListener('click', toggleVideoPlayback);
syncVideoPictureInPictureUi();

// Operational screens keep native scrolling; elastic page overscroll is intentionally disabled.
window.addEventListener('resize', () => { closeFileActionMenu(); if (!$('#file-image-viewer-modal').classList.contains('hidden')) fitImageViewer(); });
document.addEventListener('fullscreenchange', syncVideoFullscreenUi);
document.addEventListener('webkitfullscreenchange', syncVideoFullscreenUi);
document.addEventListener('scroll', closeFileActionMenu, true);
window.addEventListener('beforeunload', (event) => {
  void persistVideoProgress({ force: true, keepalive: true });
  if (textDocumentDirty()) { event.preventDefault(); event.returnValue = ''; return; }
  const session = activeUploadSession;
  if (!session || session.completed || session.cancelled) return;
  session.unloading = true;
  persistUploadState(session, 'interrupted');
  event.preventDefault();
  event.returnValue = '';
  setTimeout(() => {
    if (activeUploadSession !== session) return;
    session.unloading = false;
    persistUploadState(session);
  }, 0);
});
window.addEventListener('pagehide', () => void persistVideoProgress({ force: true, keepalive: true }));
window.addEventListener('popstate', () => {
  if (!state.user) return;
  const requestedScreen = screenFromPath(window.location.pathname);
  if (requestedScreen && canOpenScreen(requestedScreen)) {
    const filePath = requestedScreen === 'files' ? filePathFromLocation() : '';
    if (requestedScreen === 'files' && isMounted('files')) {
      openDirectory(filePath, { history: 'none' });
      return;
    }
    const options = { history: 'none' };
    if (requestedScreen === 'profile') options.profileId = profileIdFromLocation() || state.user.id;
    if (requestedScreen === 'files') options.filePath = filePath;
    navigate(requestedScreen, options);
    return;
  }
  navigate('dashboard', { history: 'replace' });
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) void persistVideoProgress({ force: true });
});
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (uiSettings.themeMode === 'system') applyTheme(preferredTheme(), false);
});
window.RemoteeCommandBridge = {
  api,
  toast,
  isAuthenticated: () => Boolean(state.user),
  canOpenScreen: (screen) => canOpenScreen(screen),
  navigate: async (screen) => navigate(screen),
  refresh: async () => refreshScreen(),
  toggleTheme: () => $('#theme-toggle')?.click(),
  openContainer: async (name) => {
    await navigate('containers');
    const input = $('#container-search');
    if (input) {
      input.value = name || '';
      renderContainers();
      input.focus();
    }
  },
  containerAction: async (id, action, name = '') => {
    const data = await api(`/api/docker/containers/${encodeURIComponent(id)}/${encodeURIComponent(action)}`, { method: 'POST' });
    toast(data.message || `Đã ${action} container ${name || id.slice(0, 12)}.`, 'success');
    window.RemoteeCommandPalette?.clearCache?.();
    if (isMounted('containers')) await loadContainers();
    return true;
  },
  openFile: async (item) => {
    const path = normalizeFilePath(item?.path || '');
    if (item?.directory) {
      await navigate('files', { filePath: path, fileVolumeId: 'samba' });
      return true;
    }
    await navigate('files', { filePath: parentDirectory(path), fileVolumeId: 'samba' });
    if (!state.files.some((file) => file.path === path)) {
      state.files.push({
        name: item?.name || path.split('/').pop() || path,
        path,
        directory: false,
        size: Number(item?.size) || 0,
        modifiedAt: item?.modifiedAt || ''
      });
    }
    openFileInfo(path);
    return true;
  },
  shareFile: async (item) => {
    const path = normalizeFilePath(item?.path || '');
    if (!path) throw new Error('Không xác định được tệp hoặc thư mục cần chia sẻ.');
    if (!state.files.some((file) => file.path === path)) {
      state.files.push({
        name: item?.name || path.split('/').pop() || path,
        path,
        directory: Boolean(item?.directory),
        size: Number(item?.size) || 0,
        modifiedAt: item?.modifiedAt || ''
      });
    }
    openShareModal(path);
    return true;
  },
  openProfile: async (id) => navigate('profile', { profileId: Number(id) }),
  openConversation: async (id) => {
    await navigate('chat');
    if (typeof window.selectChatConversation === 'function') await window.selectChatConversation(Number(id));
    return true;
  },
  openAudit: async () => navigate('activity')
};

state.fileViewMode = preferredFileViewMode();
applyUiSettings();
restoreLoginPreference();

(async function bootstrap() {
  try { const data = await api('/api/auth/me'); await showApp(data.user); } catch (_) { showLogin(); }
})();
