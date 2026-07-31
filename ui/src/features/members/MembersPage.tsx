import { useMemo, useState } from 'react';
import { RefreshCw, UserCog, Users } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { QueryNotice, SearchField, WorkspaceHeader } from '../../components/ui';
import { filterMembers } from './members-model';
import { useMembers } from './hooks/useMembers';
import { useMemberActions, type MemberFriendAction } from './hooks/useMemberActions';
import { MemberGrid } from './components/MemberGrid';
import './members.css';

export function MembersPage({ user }: { user: RemoteeUser }) {
  useStandaloneI18n();
  const membersQuery = useMembers();
  const [search, setSearch] = useState('');
  const friendAction = useMemberActions();
  const members = membersQuery.data?.items ?? [];
  const visible = useMemo(() => filterMembers(members, search), [members, search]);
  const friends = members.filter((member) => member.friendshipStatus === 'friend').length;

  const openProfile = async (id: number) => {
    await window.RemoteeCommandBridge?.openProfile?.(id);
  };
  const startMessage = async (id: number) => {
    try {
      await window.RemoteeReactScreens?.startDirectChat?.(id);
    } catch (error) {
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể mở cuộc trò chuyện.', 'error');
    }
  };
  const updateFriendship = async (action: MemberFriendAction, member: (typeof members)[number]) => {
    if (action === 'cancel' || action === 'decline') {
      const options = {
        title: action === 'cancel' ? 'Huỷ lời mời kết bạn' : 'Từ chối lời mời kết bạn',
        message: action === 'cancel' ? `Huỷ lời mời đã gửi tới ${member.displayName}?` : `Từ chối lời mời từ ${member.displayName}?`,
        confirmText: action === 'cancel' ? 'Huỷ lời mời' : 'Từ chối',
        tone: 'warning' as const,
      };
      const confirmed = window.RemoteeCommandBridge?.confirmAction
        ? await window.RemoteeCommandBridge.confirmAction(options)
        : window.confirm(options.message);
      if (!confirmed) return;
    }
    try {
      await friendAction.mutateAsync({ action, userId: member.id, requestId: member.friendshipRequestId, displayName: member.displayName });
    } catch {
      // The mutation hook reports the user-facing error.
    }
  };

  return (
    <section className="react-members-page" data-react-members="true" aria-busy={membersQuery.isFetching}>
      <WorkspaceHeader
        eyebrow="TEAM DIRECTORY"
        title="Thành viên"
        description="Tìm thành viên đang hoạt động, mở hồ sơ và bắt đầu trao đổi từ cùng một operations workspace."
        meta={<div className="react-members-summary"><span><Users /> <strong>{members.length}</strong> thành viên</span><span><strong>{friends}</strong> bạn bè</span></div>}
        actions={<>
          <button className="button button-secondary button-small" type="button" onClick={() => void membersQuery.refetch()} disabled={membersQuery.isFetching}><RefreshCw className={membersQuery.isFetching ? 'is-spinning' : ''} /> Làm mới</button>
          {user.role === 'admin' ? <button id="add-user-button" className="button button-primary" type="button" onClick={() => void window.RemoteeCommandBridge?.navigate?.('users')}><UserCog /> Quản lý người dùng</button> : null}
        </>}
      />
      <div className="react-members-toolbar panel">
        <SearchField id="member-search" value={search} onChange={setSearch} placeholder="Tên, tài khoản, quê quán, học vấn…" label="Tìm thành viên" className="members-search" />
        <span className="muted">{search ? `${visible.length} / ${members.length} kết quả` : 'Sắp xếp theo tên hiển thị'}</span>
      </div>
      {membersQuery.error ? <QueryNotice error={membersQuery.error} fallback="Không thể tải danh bạ thành viên." /> : null}
      <MemberGrid members={visible} currentUserId={user.id} loading={membersQuery.isPending} query={search} onOpenProfile={(id) => void openProfile(id)} onMessage={(id) => void startMessage(id)} onFriendAction={(action, member) => void updateFriendship(action, member)} busyMemberId={friendAction.isPending ? friendAction.variables?.userId ?? null : null} />
    </section>
  );
}
