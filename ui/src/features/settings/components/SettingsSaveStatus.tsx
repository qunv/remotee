import { AlertTriangle, CheckCircle2, Cloud, LoaderCircle } from 'lucide-react';
import type { SettingsSaveState } from '../hooks/useSettingsPreferences';

const labels: Record<SettingsSaveState, string> = {
  loading: 'Đang tải cài đặt cá nhân…',
  local: 'Đang dùng cache cục bộ; thay đổi đầu tiên sẽ lưu vào database.',
  saving: 'Đang đồng bộ với database…',
  saved: 'Cài đặt cá nhân đã đồng bộ với database.',
  error: 'Không thể lưu thay đổi gần nhất.',
};

export function SettingsSaveStatus({ state }: { state: SettingsSaveState }) {
  const Icon = state === 'error' ? AlertTriangle : state === 'saving' || state === 'loading' ? LoaderCircle : state === 'saved' ? CheckCircle2 : Cloud;
  return <div id="settings-save-state" className={`react-settings-save-state is-${state}`} role="status"><Icon className={state === 'saving' || state === 'loading' ? 'is-spinning' : ''} /><span>{labels[state]}</span></div>;
}
