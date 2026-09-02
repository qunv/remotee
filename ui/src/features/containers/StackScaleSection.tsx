import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Boxes, ChevronDown, CloudCog, FolderKanban, Plus, RefreshCw, Server, Settings2, Trash2, Users } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { membersApi } from '../members/members-api';
import { dockerApi, type ProjectRole } from './docker-api';
import { IntegrationProfilesCard } from './IntegrationProfilesCard';
import { toast } from './docker-ui';

export function StackScaleSection() {
  const { tx } = useStandaloneI18n();
  const query = useQuery({ queryKey: ['docker', 'scale'], queryFn: dockerApi.scale, refetchInterval: 30_000 });
  const [projectKey, setProjectKey] = useState('');
  const [projectName, setProjectName] = useState('');
  const [environmentProject, setEnvironmentProject] = useState(0);
  const [environmentKey, setEnvironmentKey] = useState('staging');
  const [environmentName, setEnvironmentName] = useState('Staging');
  const [environmentPrefix, setEnvironmentPrefix] = useState('stg');
  const [serverKey, setServerKey] = useState('');
  const [serverName, setServerName] = useState('');
  const [serverEndpoint, setServerEndpoint] = useState('https://');
  const [serverToken, setServerToken] = useState('');
  const [memberProject, setMemberProject] = useState(0);
  const [memberUser, setMemberUser] = useState(0);
  const [memberRole, setMemberRole] = useState<ProjectRole>('viewer');
  const adminProjects = useMemo(() => query.data?.projects.filter((item) => item.role === 'admin') ?? [], [query.data]);
  const selectedMemberProject = memberProject || adminProjects[0]?.id || 0;
  const profiles = useQuery({ queryKey: ['profiles', 'project-members'], queryFn: membersApi.list, enabled: Boolean(adminProjects.length) });
  const projectMembers = useQuery({ queryKey: ['docker', 'project-members', selectedMemberProject], queryFn: () => dockerApi.projectMembers(selectedMemberProject), enabled: selectedMemberProject > 0 });
  const refresh = () => void query.refetch();
  const createProject = useMutation({ mutationFn: () => dockerApi.createProject({ key: projectKey, name: projectName, description: '', maxEnvironments: 20, maxResources: 100, maxPreviews: 10 }), onSuccess: () => { setProjectKey(''); setProjectName(''); toast(tx('docker.projectCreated', 'Đã tạo project.', 'Project created.'), 'success'); refresh(); }, onError: showError });
  const createEnvironment = useMutation({ mutationFn: () => dockerApi.createEnvironment(environmentProject, { key: environmentKey, name: environmentName, kind: 'staging', namingPrefix: environmentPrefix, maxResources: 50 }), onSuccess: () => { toast(tx('docker.environmentCreated', 'Đã tạo environment.', 'Environment created.'), 'success'); refresh(); }, onError: showError });
  const createServer = useMutation({ mutationFn: () => dockerApi.createServer({ key: serverKey, name: serverName, endpoint: serverEndpoint, agentToken: serverToken, enabled: true, concurrencyLimit: 4, timeoutSeconds: 30 }), onSuccess: () => { setServerKey(''); setServerName(''); setServerToken(''); toast(tx('docker.serverCreated', 'Đã đăng ký Remotee Agent.', 'Remotee Agent registered.'), 'success'); refresh(); }, onError: showError });
  const saveMember = useMutation({ mutationFn: () => dockerApi.saveProjectMember(selectedMemberProject, { userId: memberUser, role: memberRole }), onSuccess: async () => { toast(tx('docker.memberSaved', 'Đã cập nhật project membership.', 'Project membership updated.'), 'success'); await projectMembers.refetch(); }, onError: showError });
  const deleteMember = useMutation({ mutationFn: (userId: number) => dockerApi.deleteProjectMember(selectedMemberProject, userId), onSuccess: async () => { toast(tx('docker.memberRemoved', 'Đã thu hồi project membership.', 'Project membership removed.'), 'success'); await projectMembers.refetch(); }, onError: showError });

  return <details className="stack-scale-section">
    <summary className="stack-scale-summary">
      <span className="stack-disclosure-icon"><Settings2 /></span>
      <span className="stack-disclosure-copy">
        <strong>{tx('docker.platformConfiguration', 'Cấu hình nền tảng', 'Platform configuration')}</strong>
        <small>{tx('docker.platformConfigurationDetail', 'Projects, environments, Docker targets, members và integration profiles.', 'Projects, environments, Docker targets, members, and integration profiles.')}</small>
      </span>
      <span className="stack-scale-summary-counts">
        <span><strong>{query.data?.projects.length ?? 0}</strong>{tx('docker.projects', 'Projects', 'Projects')}</span>
        <span><strong>{query.data?.environments.length ?? 0}</strong>{tx('docker.environments', 'Environments', 'Environments')}</span>
        <span><strong>{query.data?.servers.length ?? 0}</strong>{tx('docker.targets', 'Targets', 'Targets')}</span>
      </span>
      <ChevronDown className="stack-disclosure-chevron" />
    </summary>

    <div className="stack-scale-content">
      <header className="stack-scale-content-header">
        <div><p className="eyebrow">PROJECTS & TARGETS</p><h3>{tx('docker.scaleControlPlane', 'Project, environment và Docker target', 'Projects, environments, and Docker targets')}</h3></div>
        <button className="button button-secondary button-small" type="button" onClick={refresh}><RefreshCw className={query.isFetching ? 'is-spinning' : ''} />{tx('common.refresh', 'Làm mới', 'Refresh')}</button>
      </header>
      {query.error ? <div className="notice">{errorText(query.error)}</div> : null}
      <div className="stack-scale-grid">
        <article>
          <CardTitle icon={<FolderKanban />} title={tx('docker.projects', 'Projects', 'Projects')} />
          <div className="stack-scale-list">{query.data?.projects.map((item) => <div key={item.id}><strong>{item.name}</strong><small>{item.key} · {item.role} · {item.maxResources} resources</small></div>)}</div>
          {query.data?.canCreateProject ? <div className="stack-inline-form"><input placeholder="project-key" value={projectKey} onChange={(event) => setProjectKey(event.target.value)} /><input placeholder={tx('common.name', 'Tên', 'Name')} value={projectName} onChange={(event) => setProjectName(event.target.value)} /><button className="button button-primary button-small" type="button" disabled={!projectKey || !projectName || createProject.isPending} onClick={() => createProject.mutate()}><Plus />{tx('common.add', 'Thêm', 'Add')}</button></div> : null}
        </article>
        <article>
          <CardTitle icon={<Boxes />} title={tx('docker.environments', 'Environments', 'Environments')} />
          <div className="stack-scale-list">{query.data?.environments.map((item) => <div key={item.id}><strong>{item.name}</strong><small>{item.projectKey}/{item.key} · {item.kind} · {item.resourceCount}/{item.maxResources}</small></div>)}</div>
          {adminProjects.length ? <div className="stack-inline-form"><select value={environmentProject || adminProjects[0]?.id || 0} onChange={(event) => setEnvironmentProject(Number(event.target.value))}>{adminProjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><input aria-label={tx('docker.environmentKey', 'Mã environment', 'Environment key')} placeholder="environment-key" value={environmentKey} onChange={(event) => setEnvironmentKey(event.target.value)} /><input aria-label={tx('docker.environmentName', 'Tên environment', 'Environment name')} placeholder={tx('common.name', 'Tên', 'Name')} value={environmentName} onChange={(event) => setEnvironmentName(event.target.value)} /><input value={environmentPrefix} onChange={(event) => setEnvironmentPrefix(event.target.value)} placeholder="prefix" /><button className="button button-primary button-small" type="button" onClick={() => { if (!environmentProject && adminProjects[0]) setEnvironmentProject(adminProjects[0].id); createEnvironment.mutate(); }} disabled={createEnvironment.isPending}><Plus />{tx('common.add', 'Thêm', 'Add')}</button></div> : null}
        </article>
        <article>
          <CardTitle icon={<Server />} title={tx('docker.dockerTargets', 'Docker targets', 'Docker targets')} />
          <div className="stack-scale-list">{query.data?.servers.map((item) => <div key={item.id}><strong>{item.name}</strong><small>{item.key} · {item.type} · {item.healthStatus}{item.healthMessage ? ` · ${item.healthMessage}` : ''}</small></div>)}</div>
          {query.data?.canManageServers ? <div className="stack-inline-form"><input placeholder="agent-key" value={serverKey} onChange={(event) => setServerKey(event.target.value)} /><input placeholder={tx('common.name', 'Tên', 'Name')} value={serverName} onChange={(event) => setServerName(event.target.value)} /><input placeholder="https://agent.example.com" value={serverEndpoint} onChange={(event) => setServerEndpoint(event.target.value)} /><input type="password" placeholder="Agent token" value={serverToken} onChange={(event) => setServerToken(event.target.value)} /><button className="button button-primary button-small" type="button" disabled={!serverKey || !serverName || serverToken.length < 24 || createServer.isPending} onClick={() => createServer.mutate()}><CloudCog />{tx('common.add', 'Thêm', 'Add')}</button></div> : null}
        </article>
        {adminProjects.length ? <article className="stack-members-card">
          <CardTitle icon={<Users />} title={tx('docker.projectMembers', 'Project members', 'Project members')} />
          <select value={selectedMemberProject} onChange={(event) => setMemberProject(Number(event.target.value))}>{adminProjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>
          <div className="stack-scale-list">{projectMembers.data?.items.map((item) => <div className="stack-member-row" key={item.userId}><div><strong>{item.displayName}</strong><small>@{item.username} · {item.role}</small></div><button className="icon-button" type="button" disabled={deleteMember.isPending} onClick={() => deleteMember.mutate(item.userId)} aria-label={tx('docker.removeMember', 'Thu hồi thành viên', 'Remove member')}><Trash2 /></button></div>)}</div>
          <div className="stack-inline-form"><select value={memberUser} onChange={(event) => setMemberUser(Number(event.target.value))}><option value={0}>{tx('docker.selectMember', 'Chọn thành viên', 'Select member')}</option>{profiles.data?.items.map((item) => <option value={item.id} key={item.id}>{item.displayName} (@{item.username})</option>)}</select><select value={memberRole} onChange={(event) => setMemberRole(event.target.value as ProjectRole)}><option value="viewer">viewer</option><option value="operator">operator</option><option value="admin">admin</option></select><button className="button button-primary button-small" type="button" disabled={!memberUser || saveMember.isPending} onClick={() => saveMember.mutate()}><Plus />{tx('common.save', 'Lưu', 'Save')}</button></div>
        </article> : null}
        {adminProjects.length ? <IntegrationProfilesCard projects={adminProjects.map((item) => ({ key: item.key, name: item.name }))} /> : null}
      </div>
    </div>
  </details>;
}

function CardTitle({ icon, title }: { icon: React.ReactNode; title: string }) { return <header className="stack-scale-card-title"><span>{icon}</span><strong>{title}</strong></header>; }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
function showError(error: unknown) { toast(errorText(error)); }
