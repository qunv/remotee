import { profileInitials } from '../profile-model';

export function ProfileAvatar({ name, url }: { name: string; url?: string }) {
  return (
    <span id="profile-avatar" className={`react-profile-avatar${url ? ' has-image' : ''}`} aria-hidden="true">
      {url ? <img src={url} alt="" /> : profileInitials(name)}
    </span>
  );
}
