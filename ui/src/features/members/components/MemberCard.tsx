import { ArrowRight, GraduationCap, MapPin, MessageSquare, UserCheck, UserPlus, UserX } from 'lucide-react';
import type { MemberProfile } from '../members-api';
import type { MemberFriendAction } from '../hooks/useMemberActions';
import { friendshipLabel, friendshipTone, roleLabel } from '../members-model';
import { MemberAvatar } from './MemberAvatar';

interface MemberCardProps {
  member: MemberProfile;
  currentUserId: number;
  onOpenProfile: (id: number) => void;
  onMessage: (id: number) => void;
  onFriendAction: (action: MemberFriendAction, member: MemberProfile) => void;
  actionBusy: boolean;
}

export function MemberCard({ member, currentUserId, onOpenProfile, onMessage, onFriendAction, actionBusy }: MemberCardProps) {
  const own = member.id === currentUserId || member.friendshipStatus === 'self';
  const tone = friendshipTone(member.friendshipStatus);
  return (
    <article className="react-member-card" data-member-id={member.id}>
      <button className="react-member-card-main" type="button" data-view-profile={member.id} onClick={() => onOpenProfile(member.id)} aria-label={`Xem hồ sơ ${member.displayName}`}>
        <MemberAvatar name={member.displayName} url={member.avatarUrl} />
        <span className="react-member-copy">
          <span className="react-member-heading"><strong>{member.displayName}</strong><span className={`role-pill role-${member.role}`}>{roleLabel(member.role)}</span></span>
          <small>@{member.username}</small>
          <span className="react-member-description">{member.description || 'Thành viên chưa cập nhật mô tả.'}</span>
          <span className="react-member-meta">
            <span><MapPin />{member.hometown || 'Chưa cập nhật quê quán'}</span>
            {member.education ? <span><GraduationCap />{member.education}</span> : null}
          </span>
        </span>
        <ArrowRight className="react-member-arrow" />
      </button>
      <footer>
        <span className={`react-member-relationship is-${tone}`}>{friendshipLabel(member.friendshipStatus)}</span>
        {!own ? <div className="react-member-actions"><FriendActions member={member} busy={actionBusy} onAction={onFriendAction} /><button className="button button-secondary button-small" type="button" data-message-user={member.id} onClick={() => onMessage(member.id)}><MessageSquare /> Nhắn tin</button></div> : null}
      </footer>
    </article>
  );
}

function FriendActions({ member, busy, onAction }: { member: MemberProfile; busy: boolean; onAction: (action: MemberFriendAction, member: MemberProfile) => void }) {
  if (member.friendshipStatus === 'friend') return null;
  if (member.friendshipStatus === 'pending_sent') return <button className="button button-danger button-small" type="button" data-member-friend-action="cancel" onClick={() => onAction('cancel', member)} disabled={busy}><UserX /> Huỷ lời mời</button>;
  if (member.friendshipStatus === 'pending_received') return <><button className="button button-primary button-small" type="button" data-member-friend-action="accept" onClick={() => onAction('accept', member)} disabled={busy}><UserCheck /> Chấp nhận</button><button className="button button-secondary button-small" type="button" data-member-friend-action="decline" onClick={() => onAction('decline', member)} disabled={busy}><UserX /> Từ chối</button></>;
  return <button className="button button-secondary button-small" type="button" data-member-friend-action="send" onClick={() => onAction('send', member)} disabled={busy}><UserPlus /> Kết bạn</button>;
}
