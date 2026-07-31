import { RefreshCw, UserRound } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { QueryNotice, WorkspaceHeader } from '../../components/ui';
import type { PasswordChangeInput, ProfileFriendAction, ProfileMediaKind, ProfileUpdateInput } from './profile-api';
import { useProfile } from './hooks/useProfile';
import { useProfileEditor } from './hooks/useProfileEditor';
import { useProfileFriendship } from './hooks/useProfileFriendship';
import { useProfileMedia } from './hooks/useProfileMedia';
import { useProfilePassword } from './hooks/useProfilePassword';
import { ProfileDetails } from './components/ProfileDetails';
import { ProfileEditForm } from './components/ProfileEditForm';
import { ProfileHero } from './components/ProfileHero';
import { ProfilePasswordForm } from './components/ProfilePasswordForm';
import './profile.css';

export function ProfilePage({ user, profileId }: { user: RemoteeUser; profileId: number }) {
  useStandaloneI18n();
  const profileQuery = useProfile(profileId);
  const profile = profileQuery.data?.profile ?? null;
  const own = profile?.id === user.id;
  const editor = useProfileEditor();
  const media = useProfileMedia(user.id);
  const password = useProfilePassword();
  const friendship = useProfileFriendship(profile);

  const saveProfile = async (input: ProfileUpdateInput) => {
    try { await editor.mutateAsync(input); } catch { /* mutation reports the error */ }
  };
  const uploadMedia = async (kind: ProfileMediaKind, file: File) => {
    try { await media.upload.mutateAsync({ kind, file }); } catch { /* mutation reports the error */ }
  };
  const removeMedia = async (kind: ProfileMediaKind) => {
    const confirmed = window.RemoteeCommandBridge?.confirmAction
      ? await window.RemoteeCommandBridge.confirmAction({
        title: kind === 'avatar' ? 'Xoá ảnh đại diện' : 'Xoá ảnh bìa',
        message: kind === 'avatar' ? 'Xoá ảnh đại diện hiện tại?' : 'Xoá ảnh bìa hiện tại?',
        confirmText: 'Xoá ảnh',
        tone: 'danger',
      })
      : window.confirm('Xoá ảnh hồ sơ hiện tại?');
    if (!confirmed) return;
    try { await media.remove.mutateAsync(kind); } catch { /* mutation reports the error */ }
  };
  const changePassword = async (input: PasswordChangeInput): Promise<boolean> => {
    try {
      await password.mutateAsync(input);
      return true;
    } catch {
      return false;
    }
  };
  const updateFriendship = async (action: ProfileFriendAction) => {
    if (!profile) return;
    if (action === 'cancel' || action === 'decline') {
      const options = {
        title: action === 'cancel' ? 'Huỷ lời mời kết bạn' : 'Từ chối lời mời kết bạn',
        message: action === 'cancel' ? `Huỷ lời mời đã gửi tới ${profile.displayName}?` : `Từ chối lời mời từ ${profile.displayName}?`,
        confirmText: action === 'cancel' ? 'Huỷ lời mời' : 'Từ chối',
        tone: 'warning' as const,
      };
      const confirmed = window.RemoteeCommandBridge?.confirmAction
        ? await window.RemoteeCommandBridge.confirmAction(options)
        : window.confirm(options.message);
      if (!confirmed) return;
    }
    try { await friendship.mutateAsync(action); } catch { /* mutation reports the error */ }
  };
  const startMessage = async () => {
    if (!profile) return;
    try { await window.RemoteeReactScreens?.startDirectChat?.(profile.id); }
    catch (error) { window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể mở cuộc trò chuyện.', 'error'); }
  };

  return (
    <section className="react-profile-page" data-react-profile="true" data-profile-id={profileId} aria-busy={profileQuery.isFetching}>
      <WorkspaceHeader
        eyebrow="ACCOUNT"
        title={own ? 'Hồ sơ của tôi' : profile ? `Hồ sơ ${profile.displayName}` : 'Hồ sơ thành viên'}
        description={own ? 'Quản lý thông tin cá nhân, ảnh hồ sơ và thông tin đăng nhập.' : 'Thông tin cá nhân được chia sẻ trong đội ngũ.'}
        meta={<span className="mode-label"><UserRound /> {own ? 'Cá nhân' : 'Thành viên'}</span>}
        actions={<button className="button button-secondary button-small" type="button" onClick={() => void profileQuery.refetch()} disabled={profileQuery.isFetching}><RefreshCw className={profileQuery.isFetching ? 'is-spinning' : ''} /> Làm mới</button>}
      />
      {profileQuery.error ? <QueryNotice error={profileQuery.error} fallback="Không thể tải hồ sơ thành viên." /> : null}
      {profileQuery.isPending ? <div className="react-profile-loading"><RefreshCw className="is-spinning" /><strong>Đang tải hồ sơ…</strong></div> : null}
      {profile ? <>
        <ProfileHero profile={profile} own={own} mediaBusy={media.busy} friendshipBusy={friendship.isPending} onUpload={(kind, file) => void uploadMedia(kind, file)} onRemove={(kind) => void removeMedia(kind)} onMessage={() => void startMessage()} onFriendAction={(action) => void updateFriendship(action)} />
        <section id="profile-workspace" className={`react-profile-workspace${own ? ' is-own-profile' : ''}`}>
          <ProfileDetails profile={profile} />
          {own ? <div className="react-profile-settings-stack"><ProfileEditForm profile={profile} busy={editor.isPending} onSave={saveProfile} /><ProfilePasswordForm busy={password.isPending} onChangePassword={changePassword} /></div> : null}
        </section>
      </> : null}
    </section>
  );
}
