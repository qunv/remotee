import { CalendarDays, Clock3, GraduationCap, MapPin, UserRound } from 'lucide-react';
import type { ProfileRecord } from '../profile-api';
import { profileDate, profileDateTime } from '../profile-model';

export function ProfileDetails({ profile }: { profile: ProfileRecord }) {
  const details = [
    { id: 'profile-date-of-birth', icon: <CalendarDays />, label: 'Ngày sinh', value: profileDate(profile.dateOfBirth), tone: 'birthday' },
    { id: 'profile-hometown', icon: <MapPin />, label: 'Quê quán', value: profile.hometown || 'Chưa cập nhật', tone: 'hometown' },
    { id: 'profile-education', icon: <GraduationCap />, label: 'Học vấn', value: profile.education || 'Chưa cập nhật', tone: 'education' },
    { id: 'profile-created-at', icon: <Clock3 />, label: 'Tham gia', value: profileDateTime(profile.createdAt), tone: 'joined' },
  ];
  return (
    <article className="panel react-profile-details">
      <header className="react-profile-panel-heading"><span><UserRound /></span><div><p className="eyebrow">THÔNG TIN</p><h3>Chi tiết cá nhân</h3></div></header>
      <dl className="react-profile-detail-list">
        {details.map((detail) => <div className={`is-${detail.tone}`} key={detail.id}><dt><span>{detail.icon}</span>{detail.label}</dt><dd id={detail.id}>{detail.value}</dd></div>)}
      </dl>
    </article>
  );
}
