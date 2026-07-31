import { useMemo, useState } from 'react';
import { Globe2, RefreshCw, ShieldCheck, UserPlus, Users } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { QueryNotice, SegmentedTabs, WorkspaceHeader } from '../../components/ui';
import type { AccessUser, ManagedSite, SiteEditorInput, UserEditorInput } from './access-api';
import { filterAccessUsers } from './access-model';
import { useAccessControl } from './hooks/useAccessControl';
import { useSiteMutations } from './hooks/useSiteMutations';
import { useUserMutations } from './hooks/useUserMutations';
import { AccessSummary } from './components/AccessSummary';
import { PermissionMatrix } from './components/PermissionMatrix';
import { SiteEditorDialog } from './components/SiteEditorDialog';
import { SitesWorkspace } from './components/SitesWorkspace';
import { UserEditorDialog } from './components/UserEditorDialog';
import { UsersWorkspace } from './components/UsersWorkspace';
import './access.css';

type AccessView = 'users' | 'sites';
type EditorState<T> = { open: false; value: null } | { open: true; value: T | null };
const closedEditor = { open: false, value: null } as const;

export function AccessPage({ user }: { user: RemoteeUser }) {
  useStandaloneI18n();
  const { usersQuery, sitesQuery } = useAccessControl();
  const users = usersQuery.data?.items ?? [];
  const sites = sitesQuery.data?.items ?? [];
  const [view, setView] = useState<AccessView>('users');
  const [search, setSearch] = useState('');
  const [userEditor, setUserEditor] = useState<EditorState<AccessUser>>(closedEditor);
  const [siteEditor, setSiteEditor] = useState<EditorState<ManagedSite>>(closedEditor);
  const userMutations = useUserMutations(user.id);
  const siteMutations = useSiteMutations();
  const visibleUsers = useMemo(() => filterAccessUsers(users, search), [search, users]);

  if (user.role !== 'admin') return <QueryNotice error={new Error('Chức năng này chỉ dành cho quản trị viên.')} fallback="Bạn không có quyền mở Access Control." />;

  const refresh = () => Promise.all([usersQuery.refetch(), sitesQuery.refetch()]);
  const saveUser = async (id: number | null, input: UserEditorInput) => {
    try {
      if (id) await userMutations.update.mutateAsync({ id, input });
      else await userMutations.create.mutateAsync(input);
      return true;
    } catch { return false; }
  };
  const saveSite = async (id: number | null, input: SiteEditorInput) => {
    try {
      if (id) await siteMutations.update.mutateAsync({ id, input });
      else await siteMutations.create.mutateAsync(input);
      return true;
    } catch { return false; }
  };
  const deleteUser = async (target: AccessUser) => {
    const confirmed = await confirmAccessAction({
      title: 'Xoá tài khoản người dùng', message: `Bạn có chắc muốn xoá tài khoản “${target.username}”?`,
      detail: 'Người dùng sẽ mất quyền truy cập vào Remotee.', confirmText: 'Xoá tài khoản',
    });
    if (!confirmed) return;
    try { await userMutations.remove.mutateAsync(target.id); } catch { /* hook reports */ }
  };
  const deleteSite = async (target: ManagedSite) => {
    const confirmed = await confirmAccessAction({
      title: 'Xoá site', message: `Bạn có chắc muốn xoá site “${target.displayName}”?`,
      detail: 'Mọi quyền truy cập gắn với site này cũng sẽ bị thu hồi.', confirmText: 'Xoá site',
    });
    if (!confirmed) return;
    try { await siteMutations.remove.mutateAsync(target.id); } catch { /* hook reports */ }
  };
  const openProfile = (id: number) => void window.RemoteeCommandBridge?.openProfile?.(id);
  const startMessage = async (id: number) => {
    try { await window.RemoteeReactScreens?.startDirectChat?.(id); }
    catch (error) { window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể mở cuộc trò chuyện.', 'error'); }
  };
  const busyUserId = userMutations.update.isPending
    ? userMutations.update.variables?.id ?? null
    : userMutations.remove.isPending ? userMutations.remove.variables ?? null : null;
  const busySiteId = siteMutations.update.isPending
    ? siteMutations.update.variables?.id ?? null
    : siteMutations.remove.isPending ? siteMutations.remove.variables ?? null : null;

  return (
    <section className="react-access-page" data-react-access="true" aria-busy={usersQuery.isFetching || sitesQuery.isFetching}>
      <WorkspaceHeader eyebrow="ACCESS CONTROL" title="Users, roles and sites" description="Tạo danh tính, gán vai trò và xác định phạm vi truy cập theo nguyên tắc least privilege." meta={<span className="mode-label"><ShieldCheck /> Admin workspace</span>} actions={<><button className="button button-secondary button-small" type="button" onClick={() => void refresh()} disabled={usersQuery.isFetching || sitesQuery.isFetching}><RefreshCw className={usersQuery.isFetching || sitesQuery.isFetching ? 'is-spinning' : ''} /> Làm mới</button><button id="add-user-button" className="button button-primary" type="button" onClick={() => { setView('users'); setUserEditor({ open: true, value: null }); }}><UserPlus /> Thêm người dùng</button><button id="add-site-button" className="button button-secondary" type="button" onClick={() => { setView('sites'); setSiteEditor({ open: true, value: null }); }}><Globe2 /> Thêm site</button></>} />
      <AccessSummary users={users} />
      <PermissionMatrix />
      <SegmentedTabs value={view} items={[{ value: 'users', label: `Người dùng (${users.length})`, icon: <Users /> }, { value: 'sites', label: `Sites (${sites.length})`, icon: <Globe2 /> }]} onChange={setView} ariaLabel="Access Control workspace" dataAttribute="data-access-view" className="react-access-tabs" />
      {usersQuery.error ? <QueryNotice error={usersQuery.error} fallback="Không thể tải danh sách người dùng." /> : null}
      {sitesQuery.error ? <QueryNotice error={sitesQuery.error} fallback="Không thể tải danh sách site." /> : null}
      {view === 'users' ? <UsersWorkspace users={visibleUsers} currentUserId={user.id} search={search} loading={usersQuery.isPending} busyUserId={busyUserId} onSearch={setSearch} onEdit={(target) => setUserEditor({ open: true, value: target })} onDelete={(target) => void deleteUser(target)} onProfile={openProfile} onMessage={(id) => void startMessage(id)} /> : <SitesWorkspace sites={sites} loading={sitesQuery.isPending} busySiteId={busySiteId} onEdit={(target) => setSiteEditor({ open: true, value: target })} onDelete={(target) => void deleteSite(target)} />}
      <UserEditorDialog open={userEditor.open} user={userEditor.value} sites={sites} currentUserId={user.id} busy={userMutations.busy} onClose={() => setUserEditor(closedEditor)} onSave={saveUser} />
      <SiteEditorDialog open={siteEditor.open} site={siteEditor.value} busy={siteMutations.busy} onClose={() => setSiteEditor(closedEditor)} onSave={saveSite} />
    </section>
  );
}

async function confirmAccessAction(options: { title: string; message: string; detail: string; confirmText: string }) {
  return window.RemoteeCommandBridge?.confirmAction
    ? window.RemoteeCommandBridge.confirmAction({ ...options, tone: 'danger' })
    : window.confirm(options.message);
}
