import { Activity, BellRing } from 'lucide-react';
import type { SettingsChangeHandler, UiPreferences } from '../settings-api';
import { SettingsSection } from './SettingsSection';

export function MonitoringSettings({ preferences, onChange }: { preferences: UiPreferences; onChange: SettingsChangeHandler }) {
  return (
    <SettingsSection id="settings-monitoring" eyebrow="MONITORING" title="Nhịp cập nhật và ngưỡng cảnh báo" description="Cân bằng giữa độ tức thời và tài nguyên trình duyệt.">
      <div className="react-settings-option-grid">
        <label className="react-settings-option"><span className="react-settings-option-icon"><Activity /></span><span><strong>Dashboard metrics</strong><small>CPU, RAM, disk và network.</small></span><select id="settings-dashboard-refresh" value={preferences.dashboardRefreshSeconds} onChange={(event) => onChange('dashboardRefreshSeconds', Number(event.target.value) as UiPreferences['dashboardRefreshSeconds'], true)}><option value={3}>3 giây</option><option value={5}>5 giây</option><option value={10}>10 giây</option><option value={30}>30 giây</option></select></label>
        <label className="react-settings-option"><span className="react-settings-option-icon"><BellRing /></span><span><strong>Kiểm tra sức khoẻ nền</strong><small>Khi không đứng ở Dashboard.</small></span><select id="settings-health-refresh" value={preferences.healthRefreshSeconds} onChange={(event) => onChange('healthRefreshSeconds', Number(event.target.value) as UiPreferences['healthRefreshSeconds'], true)}><option value={5}>5 giây</option><option value={10}>10 giây</option><option value={30}>30 giây</option><option value={60}>60 giây</option></select></label>
      </div>
      <div className="react-settings-thresholds">
        <Threshold id="settings-warning-threshold" outputId="settings-warning-value" title="Ngưỡng cảnh báo" minimum={50} maximum={89} value={preferences.warningThreshold} onChange={(value) => onChange('warningThreshold', value, true)} />
        <Threshold id="settings-critical-threshold" outputId="settings-critical-value" title="Ngưỡng nguy cấp" minimum={70} maximum={99} value={preferences.criticalThreshold} onChange={(value) => onChange('criticalThreshold', value, true)} />
        <p>Áp dụng chung cho CPU, RAM, I/O và dung lượng đĩa. Ngưỡng nguy cấp luôn cao hơn ngưỡng cảnh báo.</p>
      </div>
    </SettingsSection>
  );
}

function Threshold({ id, outputId, title, minimum, maximum, value, onChange }: { id: string; outputId: string; title: string; minimum: number; maximum: number; value: number; onChange: (value: number) => void }) {
  return <label><span><strong>{title}</strong><output id={outputId}>{value}%</output></span><input id={id} type="range" aria-label={title} min={minimum} max={maximum} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}
