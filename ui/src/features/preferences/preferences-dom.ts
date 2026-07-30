import type { UiPreferences } from '../settings/settings-api';
import { normalizePreferences, resolvedTheme } from '../settings/settings-model';

const accentPalettes = {
  blue: { primary: '#3d6df2', dark: '#2f59cf', soft: '#eaf0ff', softDark: '#1b315b' },
  indigo: { primary: '#5965d8', dark: '#4651bd', soft: '#eef0ff', softDark: '#292e58' },
  violet: { primary: '#8155d9', dark: '#6941bd', soft: '#f2ebff', softDark: '#342650' },
  emerald: { primary: '#0c9b78', dark: '#087b60', soft: '#e5f8f2', softDark: '#153d36' },
  amber: { primary: '#c77b16', dark: '#a5610d', soft: '#fff3df', softDark: '#44351d' },
  rose: { primary: '#cf526c', dark: '#b33e57', soft: '#ffedf1', softDark: '#482631' },
} as const;

export function applyPreferencesToDocument(value: UiPreferences): 'light' | 'dark' {
  const preferences = normalizePreferences(value);
  const theme = resolvedTheme(preferences);
  const palette = accentPalettes[preferences.accent];
  const root = document.documentElement;

  root.dataset.theme = theme;
  root.dataset.accent = preferences.accent;
  root.dataset.density = preferences.density;
  root.dataset.fontSize = preferences.fontSize;
  root.dataset.reduceMotion = String(preferences.reduceMotion);
  root.dataset.contacts = preferences.showContacts ? 'shown' : 'hidden';
  root.dataset.language = preferences.language;
  root.lang = preferences.language;
  root.style.colorScheme = theme;
  root.style.setProperty('--primary', palette.primary);
  root.style.setProperty('--primary-dark', palette.dark);
  root.style.setProperty('--primary-soft', theme === 'dark' ? palette.softDark : palette.soft);

  const themeColor = document.querySelector<HTMLMetaElement>('#theme-color');
  if (themeColor) themeColor.content = theme === 'dark' ? '#101827' : '#f4f7fb';

  window.RemoteeI18n?.setLanguage?.(preferences.language);
  if (!preferences.showContacts) window.RemoteeFriends?.closeSidebar?.();
  return theme;
}

export function broadcastPreferences(preferences: UiPreferences, source: string): void {
  window.dispatchEvent(new CustomEvent('remotee-ui-settings-change', {
    detail: { source, preferences: normalizePreferences(preferences) },
  }));
}
