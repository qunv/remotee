import type { UiPreferences } from '../settings/settings-api';
import { normalizePreferences, settingsDefaults } from '../settings/settings-model';

const preferencesStorageKey = 'remotee-ui-settings';
const preferencesOwnerStorageKey = 'remotee-ui-settings-owner';
const languageStorageKey = 'remotee-language';
const legacyThemeStorageKey = 'remotee-theme';
const preferenceMaxAgeSeconds = 365 * 24 * 60 * 60;

export function loadCachedPreferences(username: string): UiPreferences {
  try {
    const accountValue = window.localStorage.getItem(accountStorageKey(username));
    if (accountValue) return normalizePreferences(JSON.parse(accountValue) as Partial<UiPreferences>);

    const owner = window.localStorage.getItem(preferencesOwnerStorageKey);
    const sharedValue = !owner || owner === username ? window.localStorage.getItem(preferencesStorageKey) : null;
    if (sharedValue) return normalizePreferences(JSON.parse(sharedValue) as Partial<UiPreferences>);
  } catch {
    // Invalid or unavailable browser storage falls through to stable defaults.
  }

  const language = readStorage(languageStorageKey);
  const legacyTheme = readStorage(legacyThemeStorageKey) || readCookie(legacyThemeStorageKey);
  return normalizePreferences({
    ...settingsDefaults,
    language: language === 'en' ? 'en' : 'vi',
    themeMode: legacyTheme === 'light' || legacyTheme === 'dark' ? legacyTheme : 'system',
  });
}

export function persistCachedPreferences(username: string, preferences: UiPreferences): void {
  const normalized = normalizePreferences(preferences);
  try {
    const serialized = JSON.stringify(normalized);
    window.localStorage.setItem(preferencesStorageKey, serialized);
    window.localStorage.setItem(accountStorageKey(username), serialized);
    window.localStorage.setItem(preferencesOwnerStorageKey, username);
    window.localStorage.setItem(languageStorageKey, normalized.language);
    if (normalized.themeMode === 'light' || normalized.themeMode === 'dark') {
      window.localStorage.setItem(legacyThemeStorageKey, normalized.themeMode);
      writeCookie(legacyThemeStorageKey, normalized.themeMode);
    } else {
      window.localStorage.removeItem(legacyThemeStorageKey);
      writeCookie(legacyThemeStorageKey, '', 0);
    }
  } catch {
    // Browser caches are optional; PostgreSQL remains the authenticated source of truth.
  }
}

function accountStorageKey(username: string): string {
  return `${preferencesStorageKey}:${username}`;
}

function readStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function readCookie(name: string): string {
  const prefix = `${encodeURIComponent(name)}=`;
  const item = document.cookie.split('; ').find((cookie) => cookie.startsWith(prefix));
  return item ? decodeURIComponent(item.slice(prefix.length)) : '';
}

function writeCookie(name: string, value: string, maxAge = preferenceMaxAgeSeconds): void {
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}
