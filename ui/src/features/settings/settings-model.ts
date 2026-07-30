import type { UiPreferences } from './settings-api';

export const settingsDefaults: UiPreferences = {
  version: 1,
  language: 'vi',
  themeMode: 'system',
  accent: 'blue',
  density: 'comfortable',
  fontSize: 'standard',
  reduceMotion: false,
  showContacts: true,
  dashboardRefreshSeconds: 5,
  healthRefreshSeconds: 10,
  warningThreshold: 75,
  criticalThreshold: 90,
};

const languages = new Set(['vi', 'en']);
const themes = new Set(['light', 'dark', 'system']);
const accents = new Set(['blue', 'indigo', 'violet', 'emerald', 'amber', 'rose']);
const densities = new Set(['comfortable', 'compact']);
const fontSizes = new Set(['standard', 'large', 'extra-large']);
const dashboardIntervals = new Set([3, 5, 10, 30]);
const healthIntervals = new Set([5, 10, 30, 60]);

export function normalizePreferences(value: Partial<UiPreferences> | null | undefined): UiPreferences {
  const candidate = { ...settingsDefaults, ...(value ?? {}) } as UiPreferences;
  const warning = clamp(Number(candidate.warningThreshold) || 75, 50, 89);
  const critical = clamp(Number(candidate.criticalThreshold) || 90, warning + 1, 99);
  return {
    version: 1,
    language: languages.has(candidate.language) ? candidate.language : 'vi',
    themeMode: themes.has(candidate.themeMode) ? candidate.themeMode : 'system',
    accent: accents.has(candidate.accent) ? candidate.accent : 'blue',
    density: densities.has(candidate.density) ? candidate.density : 'comfortable',
    fontSize: fontSizes.has(candidate.fontSize) ? candidate.fontSize : 'standard',
    reduceMotion: Boolean(candidate.reduceMotion),
    showContacts: candidate.showContacts !== false,
    dashboardRefreshSeconds: dashboardIntervals.has(Number(candidate.dashboardRefreshSeconds)) ? candidate.dashboardRefreshSeconds : 5,
    healthRefreshSeconds: healthIntervals.has(Number(candidate.healthRefreshSeconds)) ? candidate.healthRefreshSeconds : 10,
    warningThreshold: warning,
    criticalThreshold: critical,
  };
}

export function updatePreference<K extends keyof UiPreferences>(preferences: UiPreferences, key: K, value: UiPreferences[K]): UiPreferences {
  const next = { ...preferences, [key]: value };
  if (key === 'warningThreshold') next.criticalThreshold = Math.max(next.criticalThreshold, Number(value) + 1);
  if (key === 'criticalThreshold') next.warningThreshold = Math.min(next.warningThreshold, Number(value) - 1);
  return normalizePreferences(next);
}

export function preferencesEqual(left: UiPreferences, right: UiPreferences): boolean {
  return JSON.stringify(normalizePreferences(left)) === JSON.stringify(normalizePreferences(right));
}

export function resolvedTheme(preferences: UiPreferences): 'light' | 'dark' {
  if (preferences.themeMode === 'light' || preferences.themeMode === 'dark') return preferences.themeMode;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
