import { useEffect, useState, type FormEvent } from 'react';
import { Check, PencilLine } from 'lucide-react';
import type { ProfileRecord, ProfileUpdateInput } from '../profile-api';

export function ProfileEditForm({ profile, busy, onSave }: {
  profile: ProfileRecord;
  busy: boolean;
  onSave: (input: ProfileUpdateInput) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [dateOfBirth, setDateOfBirth] = useState(profile.dateOfBirth);
  const [hometown, setHometown] = useState(profile.hometown);
  const [education, setEducation] = useState(profile.education);
  const [description, setDescription] = useState(profile.description);
  useEffect(() => {
    setDisplayName(profile.displayName);
    setDateOfBirth(profile.dateOfBirth);
    setHometown(profile.hometown);
    setEducation(profile.education);
    setDescription(profile.description);
  }, [profile]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await onSave({
      displayName: displayName.trim(),
      dateOfBirth,
      hometown: hometown.trim(),
      education: education.trim(),
      description: description.trim(),
    });
  };
  return (
    <form id="profile-form" className="panel react-profile-editor" onSubmit={(event) => void submit(event)}>
      <header className="react-profile-panel-heading"><span className="is-edit"><PencilLine /></span><div><p className="eyebrow">CHỈNH SỬA</p><h3>Cập nhật hồ sơ</h3></div></header>
      <div className="react-profile-form-grid">
        <label className="is-full">Họ và tên<input id="profile-display-name-input" required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
        <label>Ngày sinh<input id="profile-date-of-birth-input" type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></label>
        <label>Quê quán<input id="profile-hometown-input" maxLength={160} value={hometown} onChange={(event) => setHometown(event.target.value)} placeholder="Tỉnh/thành phố hoặc quê quán" /></label>
        <label className="is-full">Học vấn<textarea id="profile-education-input" maxLength={500} rows={3} value={education} onChange={(event) => setEducation(event.target.value)} placeholder="Trường, chuyên ngành hoặc trình độ học vấn" /></label>
        <label className="is-full">Giới thiệu bản thân<textarea id="profile-description-input" maxLength={2000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Chia sẻ đôi điều về bản thân" /></label>
      </div>
      <footer><p>Thông tin này được hiển thị cho các thành viên trong hệ thống.</p><button id="save-profile-button" className="button button-primary" type="submit" disabled={busy || !displayName.trim()}><Check /> {busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button></footer>
    </form>
  );
}
