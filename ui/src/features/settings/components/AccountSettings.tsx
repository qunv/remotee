import { RotateCcw, UserRound } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import { SettingsSection } from './SettingsSection';

export function AccountSettings({ user, busy, onOpenProfile, onReset }: { user: RemoteeUser; busy: boolean; onOpenProfile: () => void; onReset: () => void }) {
  return (
    <SettingsSection id="settings-account" eyebrow="ACCOUNT & RECOVERY" title="Tài khoản và khôi phục" description="Các thao tác cho tài khoản và cài đặt cá nhân.">
      <div className="react-settings-account-grid">
        <article><span className="react-settings-account-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.displayName.slice(0, 1).toUpperCase()}</span><div><strong id="settings-account-name">{user.displayName}</strong><small id="settings-account-role">{user.role} · @{user.username}</small></div><button id="settings-open-profile" className="button button-secondary" type="button" onClick={onOpenProfile}><UserRound /> Mở hồ sơ</button></article>
        <article><span><RotateCcw /></span><div><strong>Khôi phục mặc định</strong><small>Khôi phục giao diện và nhịp giám sát trên mọi thiết bị.</small></div><button id="settings-reset-local" className="button button-danger" type="button" onClick={onReset} disabled={busy}><RotateCcw /> Khôi phục</button></article>
      </div>
    </SettingsSection>
  );
}
