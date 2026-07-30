import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import type { ProfileFriendAction, ProfileMediaKind, ProfileRecord } from '../profile-api';
import { roleLabel } from '../profile-model';
import { ProfileActions } from './ProfileActions';
import { ProfileAvatar } from './ProfileAvatar';

export function ProfileHero({ profile, own, mediaBusy, friendshipBusy, onUpload, onRemove, onMessage, onFriendAction }: {
  profile: ProfileRecord;
  own: boolean;
  mediaBusy: boolean;
  friendshipBusy: boolean;
  onUpload: (kind: ProfileMediaKind, file: File) => void;
  onRemove: (kind: ProfileMediaKind) => void;
  onMessage: () => void;
  onFriendAction: (action: ProfileFriendAction) => void;
}) {
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const choose = (kind: ProfileMediaKind) => (kind === 'avatar' ? avatarInput.current : coverInput.current)?.click();
  const pick = (kind: ProfileMediaKind, files: FileList | null) => {
    const file = files?.[0];
    if (file) onUpload(kind, file);
  };
  return (
    <article className="react-profile-hero panel">
      <input ref={avatarInput} id="profile-avatar-input" className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { pick('avatar', event.target.files); event.target.value = ''; }} />
      <input ref={coverInput} id="profile-cover-input" className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { pick('cover', event.target.files); event.target.value = ''; }} />
      <div id="profile-cover" className={`react-profile-cover${profile.coverUrl ? ' has-image' : ''}${mediaBusy ? ' is-busy' : ''}`}>
        {profile.coverUrl ? <img id="profile-cover-image" src={profile.coverUrl} alt="" /> : <span className="react-profile-cover-pattern" />}
        <span className="react-profile-cover-label">REMOTEE</span>
        {own ? <div className="react-profile-cover-actions"><button className="button button-secondary button-small" type="button" data-profile-media-select="cover" onClick={() => choose('cover')} disabled={mediaBusy}><ImagePlus /> Đổi ảnh bìa</button>{profile.coverUrl ? <button className="button button-danger button-small" type="button" data-profile-media-remove="cover" onClick={() => onRemove('cover')} disabled={mediaBusy} aria-label="Xoá ảnh bìa"><Trash2 /></button> : null}</div> : null}
      </div>
      <div className="react-profile-hero-body">
        <div className="react-profile-avatar-shell">
          <ProfileAvatar name={profile.displayName} url={profile.avatarUrl} />
          <span className="react-profile-presence" title="Tài khoản đang hoạt động" />
          {own ? <div className="react-profile-avatar-actions"><button type="button" data-profile-media-select="avatar" onClick={() => choose('avatar')} disabled={mediaBusy} aria-label="Đổi ảnh đại diện"><Camera /></button>{profile.avatarUrl ? <button className="is-danger" type="button" data-profile-media-remove="avatar" onClick={() => onRemove('avatar')} disabled={mediaBusy} aria-label="Xoá ảnh đại diện"><Trash2 /></button> : null}</div> : null}
        </div>
        <div className="react-profile-identity">
          <div><h3 id="profile-name">{profile.displayName}</h3><span id="profile-role" className={`role-pill role-${profile.role}`}>{roleLabel(profile.role)}</span></div>
          <p id="profile-username">@{profile.username}</p>
        </div>
        <ProfileActions profile={profile} busy={friendshipBusy} onMessage={onMessage} onFriendAction={onFriendAction} />
      </div>
      <div className="react-profile-summary"><strong>Giới thiệu</strong><p id="profile-description">{profile.description || 'Thành viên chưa bổ sung lời giới thiệu.'}</p></div>
    </article>
  );
}
