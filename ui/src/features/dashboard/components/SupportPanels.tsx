import type { ReactNode } from 'react';
import { Activity, Cpu, Database, GitCommit, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import type { DockerDashboard, OperationsSnapshot } from '../dashboard-api';
import { formatBytes, roleLabel } from '../dashboard-model';

export function DashboardPanel({ eyebrow, title, detail, action, children }: { eyebrow: string; title: string; detail?: string; action?: ReactNode; children: ReactNode }) {
  return <article className="panel dashboard-panel"><header className="dashboard-panel-heading"><div><p className="eyebrow">{eyebrow}</p><h3>{title}</h3>{detail ? <p>{detail}</p> : null}</div>{action}</header>{children}</article>;
}

export function EnginePanel({ docker }: { docker?: DockerDashboard }) {
  const details = docker?.available ? [['Docker version', docker.serverVersion || '–'], ['Operating system', docker.operatingSystem || '–'], ['Docker root', docker.rootDir || '–'], ['Capacity', `${docker.cpuCount ?? 0} CPU · ${formatBytes(docker.memoryBytes)}`], ['Access', docker.readOnly ? 'Read only' : 'Operational']] : [['Status', docker?.message || 'Đang kiểm tra']];
  return <article className="panel engine-panel"><div className="panel-heading"><div><p className="eyebrow">DOCKER ENGINE</p><h3>Thông tin máy chủ</h3></div><span className={`engine-dot${docker?.available ? '' : ' is-offline'}`} /></div><dl className="details-list">{details.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></article>;
}

export function AccessPanel({ user, docker }: { user: RemoteeUser; docker?: DockerDashboard }) {
  return <article className="panel quick-panel"><div className="panel-heading"><div><p className="eyebrow">ACCESS CONTEXT</p><h3>Quyền hiện tại</h3></div><ShieldCheck /></div><div className="role-summary"><span className={`role-pill role-${user.role}`}>{roleLabel(user.role)}</span><span>{docker?.readOnly || user.role === 'viewer' ? 'Chỉ xem' : user.role === 'admin' ? 'Quản trị đầy đủ' : 'Vận hành Docker'}</span></div><p className="muted small">Mọi thao tác vận hành đều tuân theo role và chế độ Docker proxy.</p></article>;
}

export function OperationsPanel({ data, loading }: { data?: OperationsSnapshot; loading: boolean }) {
  return <article className="panel quick-panel react-operations-panel"><div className="panel-heading"><div><p className="eyebrow">ADMIN API</p><h3>Runtime operations</h3></div><Activity /></div>{loading ? <div className="react-operations-loading">Đang tải operations snapshot…</div> : null}{data ? <div className="react-operations-grid"><OperationStat icon={<GitCommit />} label="Build" value={data.build.version} detail={`${data.build.commit}${data.build.dirty ? ' · dirty' : ''}`} /><OperationStat icon={<Database />} label="Database" value={`${data.database.acquiredConnections}/${data.database.maxConnections}`} detail={`${data.database.idleConnections} idle`} /><OperationStat icon={<Activity />} label="Requests" value={String(data.process.requestsTotal)} detail={`${data.process.requestsInFlight} in flight`} /><OperationStat icon={<Cpu />} label="Goroutines" value={String(data.process.goroutines)} detail={`${formatBytes(data.process.processResidentSetBytes)} RSS`} /></div> : null}</article>;
}

function OperationStat({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <div className="react-operation-stat"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong><p>{detail}</p></div></div>;
}
