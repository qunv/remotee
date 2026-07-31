import type { ReactNode } from 'react';
import { Activity, Cpu, Database, GitCommit, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { DockerDashboard, OperationsSnapshot } from '../dashboard-api';
import { dockerMessage, formatBytes, roleLabel } from '../dashboard-model';

export function DashboardPanel({ eyebrow, title, detail, action, children }: { eyebrow: string; title: string; detail?: string; action?: ReactNode; children: ReactNode }) {
  return <article className="panel dashboard-panel"><header className="dashboard-panel-heading"><div><p className="eyebrow">{eyebrow}</p><h3>{title}</h3>{detail ? <p>{detail}</p> : null}</div>{action}</header>{children}</article>;
}

export function EnginePanel({ docker }: { docker?: DockerDashboard }) {
  const { tx } = useStandaloneI18n();
  const details = docker?.available ? [
    [tx('dashboard.dockerVersion', 'Phiên bản Docker', 'Docker version'), docker.serverVersion || '–'],
    [tx('dashboard.operatingSystem', 'Hệ điều hành', 'Operating system'), docker.operatingSystem || '–'],
    [tx('dashboard.dockerRoot', 'Thư mục gốc Docker', 'Docker root'), docker.rootDir || '–'],
    [tx('dashboard.capacity', 'Năng lực', 'Capacity'), `${docker.cpuCount ?? 0} CPU · ${formatBytes(docker.memoryBytes)}`],
    [tx('dashboard.access', 'Quyền truy cập', 'Access'), docker.readOnly ? tx('dashboard.readOnly', 'Chỉ đọc', 'Read-only') : tx('dashboard.operational', 'Có thể vận hành', 'Operational')],
  ] : [[tx('dashboard.status', 'Trạng thái', 'Status'), dockerMessage(docker, tx)]];
  return <article className="panel engine-panel"><div className="panel-heading"><div><p className="eyebrow">{tx('dashboard.dockerEngine', 'DOCKER ENGINE', 'DOCKER ENGINE')}</p><h3>{tx('dashboard.serverInfo', 'Thông tin máy chủ', 'Server information')}</h3></div><span className={`engine-dot${docker?.available ? '' : ' is-offline'}`} /></div><dl className="details-list">{details.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></article>;
}

export function AccessPanel({ user, docker }: { user: RemoteeUser; docker?: DockerDashboard }) {
  const { tx } = useStandaloneI18n();
  const access = docker?.readOnly || user.role === 'viewer'
    ? tx('dashboard.viewOnly', 'Chỉ xem', 'View only')
    : user.role === 'admin'
      ? tx('dashboard.fullAdmin', 'Quản trị đầy đủ', 'Full administration')
      : tx('dashboard.dockerOperator', 'Vận hành Docker', 'Docker operations');
  return <article className="panel quick-panel"><div className="panel-heading"><div><p className="eyebrow">{tx('dashboard.accessContext', 'NGỮ CẢNH TRUY CẬP', 'ACCESS CONTEXT')}</p><h3>{tx('dashboard.currentAccess', 'Quyền hiện tại', 'Current access')}</h3></div><ShieldCheck /></div><div className="role-summary"><span className={`role-pill role-${user.role}`}>{roleLabel(user.role, tx)}</span><span>{access}</span></div><p className="muted small">{tx('dashboard.accessDetail', 'Mọi thao tác vận hành đều tuân theo vai trò và chế độ chỉ đọc của Docker proxy.', 'Every operational action follows role permissions and the Docker proxy read-only mode.')}</p></article>;
}

export function OperationsPanel({ data, loading }: { data?: OperationsSnapshot; loading: boolean }) {
  const { tx } = useStandaloneI18n();
  return <article className="panel quick-panel react-operations-panel"><div className="panel-heading"><div><p className="eyebrow">{tx('dashboard.adminApi', 'API QUẢN TRỊ', 'ADMIN API')}</p><h3>{tx('dashboard.runtimeOperations', 'Vận hành runtime', 'Runtime operations')}</h3></div><Activity /></div>{loading ? <div className="react-operations-loading">{tx('dashboard.loadingOperations', 'Đang tải ảnh chụp vận hành…', 'Loading operations snapshot…')}</div> : null}{data ? <div className="react-operations-grid"><OperationStat icon={<GitCommit />} label={tx('dashboard.build', 'Bản dựng', 'Build')} value={data.build.version} detail={`${data.build.commit}${data.build.dirty ? ` · ${tx('dashboard.dirty', 'chưa sạch', 'dirty')}` : ''}`} /><OperationStat icon={<Database />} label={tx('dashboard.database', 'Cơ sở dữ liệu', 'Database')} value={`${data.database.acquiredConnections}/${data.database.maxConnections}`} detail={tx('dashboard.idleConnections', '{{count}} kết nối rỗi', '{{count}} idle connections', { count: data.database.idleConnections })} /><OperationStat icon={<Activity />} label={tx('dashboard.requests', 'Yêu cầu', 'Requests')} value={String(data.process.requestsTotal)} detail={tx('dashboard.inFlight', '{{count}} đang xử lý', '{{count}} in flight', { count: data.process.requestsInFlight })} /><OperationStat icon={<Cpu />} label={tx('dashboard.goroutines', 'Goroutine', 'Goroutines')} value={String(data.process.goroutines)} detail={`${formatBytes(data.process.processResidentSetBytes)} RSS`} /></div> : null}</article>;
}

function OperationStat({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <div className="react-operation-stat"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong><p>{detail}</p></div></div>;
}
