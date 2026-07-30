import { Languages, ShieldCheck } from 'lucide-react';
import type { SettingsChangeHandler, UiPreferences } from '../settings-api';
import { SettingsSection } from './SettingsSection';

export function GeneralSettings({ preferences, onChange, onOpenSecurity }: {
  preferences: UiPreferences;
  onChange: SettingsChangeHandler;
  onOpenSecurity: () => void;
}) {
  return (
    <SettingsSection id="settings-general" eyebrow="GENERAL" title="Cài đặt chung" description="Thiết lập ngôn ngữ và các tuỳ chọn nền tảng cho tài khoản.">
      <div className="react-settings-option-grid">
        <label className="react-settings-option"><span className="react-settings-option-icon"><Languages /></span><span><strong>Ngôn ngữ giao diện</strong><small>Áp dụng ngay cho shell và các compatibility surface.</small></span><select id="settings-language" value={preferences.language} onChange={(event) => onChange('language', event.target.value as UiPreferences['language'])}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label>
      </div>
      <article className="react-settings-action-card"><span><ShieldCheck /></span><div><strong>Security Center</strong><small>Phiên đăng nhập, API tokens, network policy, vault và audit integrity.</small></div><button id="security-settings-link" className="button button-secondary" type="button" onClick={onOpenSecurity}>Mở Security Center</button></article>
    </SettingsSection>
  );
}
