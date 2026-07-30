import { apiRequest } from '../../lib/api';

export type SettingsLanguage = 'vi' | 'en';
export type SettingsTheme = 'light' | 'dark' | 'system';
export type SettingsAccent = 'blue' | 'indigo' | 'violet' | 'emerald' | 'amber' | 'rose';
export type SettingsDensity = 'comfortable' | 'compact';
export type SettingsFontSize = 'standard' | 'large' | 'extra-large';

export interface UiPreferences {
  version: number;
  language: SettingsLanguage;
  themeMode: SettingsTheme;
  accent: SettingsAccent;
  density: SettingsDensity;
  fontSize: SettingsFontSize;
  reduceMotion: boolean;
  showContacts: boolean;
  dashboardRefreshSeconds: 3 | 5 | 10 | 30;
  healthRefreshSeconds: 5 | 10 | 30 | 60;
  warningThreshold: number;
  criticalThreshold: number;
}

export type SettingsChangeHandler = <K extends keyof UiPreferences>(key: K, value: UiPreferences[K], restartPolling?: boolean) => void;

export interface SettingsResponse {
  hasUserPreferences: boolean;
  preferences: UiPreferences;
}

export const settingsApi = {
  get: () => apiRequest<SettingsResponse>('/api/settings'),
  update: (preferences: UiPreferences) => apiRequest<{ preferences: UiPreferences; message: string }>('/api/settings/preferences', {
    method: 'PUT',
    body: JSON.stringify(preferences),
  }),
};
