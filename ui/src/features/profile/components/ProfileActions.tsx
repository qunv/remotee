import { MessageSquare, UserCheck, UserPlus, UserX } from 'lucide-react';
import type { ProfileFriendAction, ProfileRecord } from '../profile-api';
import { friendActionLabel, profileFriendAction } from '../profile-model';

export function ProfileActions({ profile, busy, onMessage, onFriendAction }: {
  profile: ProfileRecord;
  busy: boolean;
  onMessage: () => void;
  onFriendAction: (action: ProfileFriendAction) => void;
}) {
  if (profile.friendshipStatus === 'self') return null;
  const action = profileFriendAction(profile);
  return (
    <div className="react-profile-actions">
      {action ? <FriendActionButton action={action} busy={busy} onAction={onFriendAction} /> : <span className="react-profile-friend-state"><UserCheck /> Bạn bè</span>}
      {profile.friendshipStatus === 'pending_received' ? <button className="button button-secondary" type="button" data-profile-friend-action="decline" onClick={() => onFriendAction('decline')} disabled={busy}><UserX /> Từ chối</button> : null}
      <button id="profile-message-button" className="button button-primary" type="button" data-message-user={profile.id} onClick={onMessage}><MessageSquare /> Nhắn tin</button>
    </div>
  );
}

function FriendActionButton({ action, busy, onAction }: { action: ProfileFriendAction; busy: boolean; onAction: (action: ProfileFriendAction) => void }) {
  const Icon = action === 'send' ? UserPlus : action === 'accept' ? UserCheck : UserX;
  const danger = action === 'cancel';
  return <button id="profile-friend-button" className={`button ${danger ? 'button-danger' : 'button-secondary'}`} type="button" data-profile-friend-action={action} onClick={() => onAction(action)} disabled={busy}><Icon /> {friendActionLabel(action)}</button>;
}
