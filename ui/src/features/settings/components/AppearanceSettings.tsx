import { ContactRound, Gauge, Move, Type } from 'lucide-react';
import type { SettingsAccent, SettingsChangeHandler, SettingsTheme, UiPreferences } from '../settings-api';
import { SettingsSection } from './SettingsSection';

const themes: Array<{ value: SettingsTheme; label: string }> = [{ value: 'light', label: 'Sáng' }, { value: 'dark', label: 'Tối' }, { value: 'system', label: 'Hệ thống' }];
const accents: Array<{ value: SettingsAccent; label: string; color: string }> = [
  { value: 'blue', label: 'Xanh dương', color: '#3d6df2' }, { value: 'indigo', label: 'Chàm', color: '#5965d8' },
  { value: 'violet', label: 'Tím', color: '#8155d9' }, { value: 'emerald', label: 'Ngọc lục bảo', color: '#0c9b78' },
  { value: 'amber', label: 'Hổ phách', color: '#c77b16' }, { value: 'rose', label: 'Hồng', color: '#cf526c' },
];

export function AppearanceSettings({ preferences, onChange }: { preferences: UiPreferences; onChange: SettingsChangeHandler }) {
  return (
    <SettingsSection id="settings-appearance" eyebrow="APPEARANCE" title="Giao diện" description="Thay đổi được áp dụng ngay trên toàn bộ Remotee.">
      <div className="react-settings-group"><div><strong>Chế độ hiển thị</strong><small>Có thể tự đi theo giao diện hệ điều hành.</small></div><div className="react-settings-theme-grid">{themes.map((theme) => <label className={preferences.themeMode === theme.value ? 'is-selected' : ''} key={theme.value}><input type="radio" name="settings-theme" value={theme.value} checked={preferences.themeMode === theme.value} onChange={() => onChange('themeMode', theme.value)} /><span className={`react-theme-preview is-${theme.value}`}><i /><b /><em /></span><strong>{theme.label}</strong></label>)}</div></div>
      <div className="react-settings-group"><div><strong>Màu chủ đạo</strong><small>Dùng cho nút, liên kết và trạng thái đang chọn.</small></div><div id="settings-accent-palette" className="react-settings-accent-palette" role="radiogroup" aria-label="Màu chủ đạo">{accents.map((accent) => <button className={preferences.accent === accent.value ? 'is-selected' : ''} type="button" data-setting-accent={accent.value} aria-label={accent.label} aria-checked={preferences.accent === accent.value} role="radio" style={{ '--settings-swatch': accent.color } as React.CSSProperties} onClick={() => onChange('accent', accent.value)} key={accent.value} />)}</div></div>
      <div className="react-settings-option-grid">
        <OptionSelect icon={<Type />} title="Cỡ chữ hiển thị" detail="Tăng đồng đều chữ và các thành phần giao diện." id="settings-font-size" value={preferences.fontSize} onChange={(value) => onChange('fontSize', value as UiPreferences['fontSize'])}><option value="standard">Tiêu chuẩn</option><option value="large">Lớn</option><option value="extra-large">Rất lớn</option></OptionSelect>
        <OptionSelect icon={<Gauge />} title="Mật độ giao diện" detail="Thu gọn khoảng cách để hiển thị nhiều dữ liệu hơn." id="settings-density" value={preferences.density} onChange={(value) => onChange('density', value as UiPreferences['density'])}><option value="comfortable">Thoải mái</option><option value="compact">Gọn</option></OptionSelect>
        <OptionToggle icon={<Move />} title="Giảm chuyển động" detail="Tắt phần lớn hiệu ứng và animation." id="settings-reduce-motion" checked={preferences.reduceMotion} onChange={(checked) => onChange('reduceMotion', checked)} />
        <OptionToggle icon={<ContactRound />} title="Cho phép danh sách liên hệ" detail="Cho phép mở contacts drawer khi cần." id="settings-show-contacts" checked={preferences.showContacts} onChange={(checked) => onChange('showContacts', checked)} />
      </div>
    </SettingsSection>
  );
}

function OptionSelect({ icon, title, detail, id, value, onChange, children }: { icon: React.ReactNode; title: string; detail: string; id: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  return <label className="react-settings-option"><span className="react-settings-option-icon">{icon}</span><span><strong>{title}</strong><small>{detail}</small></span><select id={id} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select></label>;
}
function OptionToggle({ icon, title, detail, id, checked, onChange }: { icon: React.ReactNode; title: string; detail: string; id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="react-settings-option is-toggle"><span className="react-settings-option-icon">{icon}</span><span><strong>{title}</strong><small>{detail}</small></span><span className="react-settings-switch"><input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><i /></span></label>;
}
