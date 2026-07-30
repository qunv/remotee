import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import type { PasswordChangeInput } from '../profile-api';

export function ProfilePasswordForm({ busy, onChangePassword }: {
  busy: boolean;
  onChangePassword: (input: PasswordChangeInput) => Promise<boolean>;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword.length < 8) {
      window.RemoteeCommandBridge?.toast?.('Mật khẩu mới phải có ít nhất 8 ký tự.', 'error');
      return;
    }
    if (newPassword !== confirmation) {
      window.RemoteeCommandBridge?.toast?.('Xác nhận mật khẩu mới không khớp.', 'error');
      return;
    }
    if (currentPassword === newPassword) {
      window.RemoteeCommandBridge?.toast?.('Mật khẩu mới phải khác mật khẩu hiện tại.', 'error');
      return;
    }
    const changed = await onChangePassword({ currentPassword, newPassword });
    if (!changed) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmation('');
  };
  return (
    <form id="profile-password-form" className="panel react-profile-editor react-profile-password" onSubmit={(event) => void submit(event)}>
      <header className="react-profile-panel-heading"><span className="is-security"><KeyRound /></span><div><p className="eyebrow">BẢO MẬT</p><h3>Đổi mật khẩu</h3></div></header>
      <div className="react-profile-security-note"><ShieldCheck /><p>Dùng ít nhất 8 ký tự và không đặt lại mật khẩu đang sử dụng. Phiên hiện tại sẽ được làm mới tự động.</p></div>
      <div className="react-profile-password-grid">
        <label className="is-full">Mật khẩu hiện tại<input id="profile-current-password" name="currentPassword" type="password" autoComplete="current-password" maxLength={256} required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
        <label>Mật khẩu mới<input id="profile-new-password" name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={256} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        <label>Xác nhận mật khẩu<input id="profile-confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={256} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      </div>
      <footer><p>Phiên đăng nhập hiện tại vẫn được giữ sau khi đổi thành công.</p><button id="change-password-button" className="button button-primary" type="submit" disabled={busy || !currentPassword || !newPassword || !confirmation}><KeyRound /> {busy ? 'Đang đổi…' : 'Đổi mật khẩu'}</button></footer>
    </form>
  );
}
