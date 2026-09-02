import { Moon, Search, Sun } from 'lucide-react';
import { ChatQuickCenter } from '../chat/components/ChatQuickCenter';
import { NotificationCenter, OperationsStatus } from '../notifications/NotificationCenter';
import { FriendsQuickCenter } from '../friends/components/FriendsQuickCenter';
import { useUiPreferences } from '../preferences/UiPreferencesProvider';
import { useI18n } from '../i18n/I18nProvider';
import type { ScreenName } from './navigation';
import { screenHeadings } from './navigation';

export function Topbar({ activeScreen, onOpenCommandPalette }: { activeScreen: ScreenName; onOpenCommandPalette: () => void }) {
  const heading = screenHeadings[activeScreen];
  const { t } = useI18n();
  const kicker = t(heading.kickerKey, {}, { defaultValue: heading.kicker });
  const title = t(heading.titleKey, {}, { defaultValue: heading.title });
  const uiPreferences = useUiPreferences();
  const dark = uiPreferences.resolvedTheme === 'dark';
  const hostname = window.location.hostname || 'remotee-server';
  const localEnvironment = ['localhost', '127.0.0.1', '::1'].includes(hostname) || hostname.endsWith('.local');
  const themeLabel = t(dark ? 'shell.lightMode' : 'shell.darkMode', {}, { defaultValue: dark ? 'Giao diện sáng' : 'Giao diện tối' });
  const commandLabel = t('shell.commandPlaceholder', {}, { defaultValue: 'Tìm kiếm hoặc chạy lệnh…' });

  return (
    <header className="topbar">
      <div className="topbar-context">
        <div className="environment-switcher" aria-label={t('shell.environmentServer', {}, { defaultValue: 'Môi trường và máy chủ hiện tại' })}>
          <span className="environment-indicator" aria-hidden="true" />
          <span className="environment-copy">
            <small id="workspace-environment">{t(localEnvironment ? 'shell.localEnvironment' : 'shell.productionEnvironment', {}, { defaultValue: localEnvironment ? 'Local' : 'Production' })}</small>
            <strong id="workspace-server" title={hostname}>{hostname}</strong>
          </span>
        </div>
        <span className="topbar-divider" aria-hidden="true" />
        <div className="topbar-title"><p id="page-kicker" className="eyebrow">{kicker}</p><h2 id="page-title">{title}</h2></div>
      </div>

      <button id="command-palette-trigger" className="command-palette-trigger" type="button" aria-haspopup="dialog" aria-controls="command-palette-backdrop" aria-label={commandLabel} onClick={() => onOpenCommandPalette()}>
        <span className="command-palette-trigger-icon" aria-hidden="true"><Search /></span>
        <span className="command-palette-trigger-text">{commandLabel}</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="topbar-actions">
        <OperationsStatus />
        <ChatQuickCenter />
        <FriendsQuickCenter />
        <NotificationCenter />
        <button id="theme-toggle" className="button button-secondary" type="button" aria-pressed={dark} aria-label={themeLabel} onClick={uiPreferences.toggleTheme}>
          <span id="theme-toggle-icon" aria-hidden="true">{dark ? <Sun /> : <Moon />}</span>
          <span id="theme-toggle-label" className="topbar-action-label">{themeLabel}</span>
        </button>
      </div>
    </header>
  );
}
