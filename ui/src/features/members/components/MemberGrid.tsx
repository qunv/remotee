import { LoaderCircle, SearchX, Users } from 'lucide-react';
import type { MemberProfile } from '../members-api';
import type { MemberFriendAction } from '../hooks/useMemberActions';
import { MemberCard } from './MemberCard';

export function MemberGrid({ members, currentUserId, loading, query, onOpenProfile, onMessage, onFriendAction, busyMemberId }: {
  members: MemberProfile[];
  currentUserId: number;
  loading: boolean;
  query: string;
  onOpenProfile: (id: number) => void;
  onMessage: (id: number) => void;
  onFriendAction: (action: MemberFriendAction, member: MemberProfile) => void;
  busyMemberId: number | null;
}) {
  if (loading && !members.length) {
    return <div id="members-grid" className="react-members-empty"><LoaderCircle className="is-spinning" /><strong>Đang tải danh bạ thành viên…</strong></div>;
  }
  if (!members.length) {
    return <div id="members-grid" className="react-members-empty"><span>{query ? <SearchX /> : <Users />}</span><strong>{query ? 'Không có thành viên phù hợp' : 'Chưa có thành viên đang hoạt động'}</strong><p>{query ? 'Thử từ khoá khác hoặc xoá bộ lọc tìm kiếm.' : 'Danh bạ sẽ hiển thị khi có người dùng hoạt động.'}</p></div>;
  }
  return (
    <div id="members-grid" className="react-members-grid" aria-live="polite">
      {members.map((member) => <MemberCard member={member} currentUserId={currentUserId} onOpenProfile={onOpenProfile} onMessage={onMessage} onFriendAction={onFriendAction} actionBusy={busyMemberId === member.id} key={member.id} />)}
    </div>
  );
}
