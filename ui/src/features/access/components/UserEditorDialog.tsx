import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import type { AccessRole, AccessUser, ManagedSite, UserEditorInput } from '../access-api';
import { activeSiteChoices, roleDescription } from '../access-model';
import { AccessDialogFrame } from './AccessDialogFrame';

export function UserEditorDialog({ open, user, sites, currentUserId, busy, onClose, onSave }: {
  open: boolean;
  user: AccessUser | null;
  sites: ManagedSite[];
  currentUserId: number;
  busy: boolean;
  onClose: () => void;
  onSave: (id: number | null, input: UserEditorInput) => Promise<boolean>;
}) {
  const editing = Boolean(user);
  const own = user?.id === currentUserId;
  const choices = useMemo(() => activeSiteChoices(sites), [sites]);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AccessRole>('viewer');
  const [active, setActive] = useState(true);
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [hometown, setHometown] = useState('');
  const [education, setEducation] = useState('');
  const [description, setDescription] = useState('');
  const [siteKeys, setSiteKeys] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setUsername(user?.username ?? '');
    setDisplayName(user?.displayName ?? '');
    setRole(user?.role ?? 'viewer');
    setActive(user?.active ?? true);
    setPassword('');
    setDateOfBirth(user?.dateOfBirth ?? '');
    setHometown(user?.hometown ?? '');
    setEducation(user?.education ?? '');
    setDescription(user?.description ?? '');
    setSiteKeys(user?.siteKeys ?? []);
  }, [open, user]);

  const toggleSite = (key: string, checked: boolean) => setSiteKeys((current) => checked ? [...new Set([...current, key])] : current.filter((item) => item !== key));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input: UserEditorInput = {
      displayName: displayName.trim(), role, active, password,
      dateOfBirth, hometown: hometown.trim(), education: education.trim(), description: description.trim(),
      siteKeys: role === 'admin' ? [] : siteKeys,
    };
    if (!editing) input.username = username.trim();
    if (await onSave(user?.id ?? null, input)) onClose();
  };

  return (
    <AccessDialogFrame open={open} titleId="react-user-editor-title" title={editing ? `Chỉnh sửa ${user?.username}` : 'Thêm người dùng'} eyebrow="ACCESS CONTROL" description="Danh tính, role, profile và site scope được lưu trong cùng một transaction." wide busy={busy} onClose={onClose}>
      <form id="react-user-form" className="react-access-form" onSubmit={(event) => void submit(event)}>
        <div className="react-access-form-grid">
          <label>Tên đăng nhập<input id="user-username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_.-]+" value={username} onChange={(event) => setUsername(event.target.value)} disabled={editing} autoFocus={!editing} /></label>
          <label>Họ tên hiển thị<input id="user-display-name" required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoFocus={editing} /></label>
          <label>Vai trò<select id="user-role" value={role} onChange={(event) => setRole(event.target.value as AccessRole)} disabled={own}><option value="viewer">Viewer — chỉ xem</option><option value="operator">Operator — vận hành</option><option value="admin">Admin — toàn quyền</option></select><small>{roleDescription(role)}</small></label>
          <label className="react-access-checkbox"><input id="user-active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} disabled={own} /> <span>Tài khoản đang hoạt động</span></label>
        </div>
        <fieldset className="react-access-profile-fields"><legend>Thông tin cá nhân</legend><div className="react-access-form-grid"><label>Ngày sinh<input id="user-date-of-birth" type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></label><label>Quê quán<input id="user-hometown" maxLength={160} value={hometown} onChange={(event) => setHometown(event.target.value)} /></label></div><label>Học vấn<textarea id="user-education" maxLength={500} rows={2} value={education} onChange={(event) => setEducation(event.target.value)} /></label><label>Giới thiệu bản thân<textarea id="user-description" maxLength={2000} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></label></fieldset>
        <label>{editing ? 'Mật khẩu mới (không đổi nếu để trống)' : 'Mật khẩu'}<input id="user-password" type="password" minLength={4} maxLength={256} required={!editing} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /><small>{editing ? 'Để trống nếu không muốn đổi mật khẩu.' : 'Mật khẩu tối thiểu 4 ký tự và được băm trước khi lưu.'}</small></label>
        <fieldset className="react-access-site-fieldset" disabled={role === 'admin'}><legend>Quyền truy cập site</legend>{role === 'admin' ? <p className="react-access-admin-scope"><ShieldCheck /> Admin luôn có quyền vào mọi site.</p> : <><p className="field-help">Chỉ tài nguyên thuộc site được chọn mới nằm trong phạm vi của role.</p><div id="user-site-accesses" className="react-access-site-choices">{choices.map((site) => <label key={site.id}><input type="checkbox" value={site.siteKey} checked={siteKeys.includes(site.siteKey)} onChange={(event) => toggleSite(site.siteKey, event.target.checked)} /><span>{site.displayName}</span><small>{site.siteKey}</small></label>)}{!choices.length ? <p>Chưa có site hoạt động để cấp quyền.</p> : null}</div></>}</fieldset>
        <footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Huỷ</button><button id="save-user-button" className="button button-primary" type="submit" disabled={busy || !displayName.trim() || (!editing && !username.trim())}><Save /> {busy ? 'Đang lưu…' : 'Lưu người dùng'}</button></footer>
      </form>
    </AccessDialogFrame>
  );
}
