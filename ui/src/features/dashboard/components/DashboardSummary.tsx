import type { ReactNode } from 'react';
import { Activity, AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditEvent, StackSummary } from '../dashboard-api';
import {
  formatUptime,
  stackState,
  type AttentionItem,
  type Severity,
} from '../dashboard-model';

export function DashboardNotice({ error }: { error: unknown }) {
  const { tx } = useStandaloneI18n();
  return <div className="notice react-dashboard-notice" role="alert"><AlertTriangle />{error instanceof Error ? error.message : tx('dashboard.loadFailed', 'Không thể tải dữ liệu Dashboard.', 'Unable to load Dashboard data.')}</div>;
}

export function HealthBanner({ severity, incidents, healthy, total, uptime, access }: { severity: Severity; incidents: number; healthy: number; total: number; uptime?: number; access: string }) {
  const { tx } = useStandaloneI18n();
  const title = severity === 'critical'
    ? tx('dashboard.systemCritical', 'Hệ thống cần xử lý ngay', 'The system needs immediate action')
    : severity === 'warning'
      ? tx('dashboard.systemDegraded', 'Hệ thống đang suy giảm', 'The system is degraded')
      : tx('dashboard.systemStable', 'Hệ thống đang ổn định', 'The system is stable');
  const summary = severity === 'critical'
    ? tx('dashboard.criticalDetail', 'Có sự cố ảnh hưởng Docker, workload hoặc tài nguyên máy chủ.', 'An incident is affecting Docker, workloads, or server resources.')
    : severity === 'warning'
      ? tx('dashboard.degradedDetail', 'Một số workload hoặc cấu hình cần được xem xét.', 'Some workloads or configuration need review.')
      : tx('dashboard.stableDetail', 'Docker, workload và các chỉ số đang trong ngưỡng bình thường.', 'Docker, workloads, and metrics are within normal thresholds.');
  return <section id="operations-health-banner" className={`operations-health is-${severity}`} aria-labelledby="operations-health-title"><div className="operations-health-main"><span className="operations-health-icon">{severity === 'normal' ? <CheckCircle2 /> : <AlertTriangle />}</span><div><p className="eyebrow">{tx('dashboard.systemHealth', 'SỨC KHOẺ HỆ THỐNG', 'SYSTEM HEALTH')}</p><h3 id="operations-health-title">{title}</h3><p>{summary}</p></div></div><div className="operations-health-meta"><div><strong>{incidents}</strong><small>{tx('dashboard.attention', 'Cần chú ý', 'Needs attention')}</small></div><div><strong>{healthy}/{total}</strong><small>{tx('dashboard.healthyWorkloads', 'Workload ổn định', 'Healthy workloads')}</small></div><div><strong>{formatUptime(uptime)}</strong><small>{tx('dashboard.uptime', 'Thời gian hoạt động', 'Uptime')}</small></div><div><strong>{access}</strong><small>{tx('dashboard.accessMode', 'Chế độ truy cập', 'Access mode')}</small></div></div></section>;
}

export function DomainCard({ id, primaryId, title, icon, severity, primary, detail, stats }: { id: string; primaryId?: string; title: string; icon: ReactNode; severity: Severity; primary: string; detail: string; stats: Array<[string, string, string]> }) {
  return <article id={id} className={`operations-domain-card is-${severity}`}><div className="operations-domain-heading"><span>{title}</span><span className="operations-domain-icon">{icon}</span></div><div id={primaryId} className="operations-domain-primary">{primary}</div><p className="operations-domain-detail">{detail}</p><div className="operations-domain-stats">{stats.map(([statId, value, label]) => <div key={statId}><strong id={statId}>{value}</strong><small>{label}</small></div>)}</div></article>;
}

export function AttentionList({ items }: { items: AttentionItem[] }) {
  const { tx } = useStandaloneI18n();
  if (!items.length) return <div className="attention-empty"><span><CheckCircle2 /></span><strong>{tx('dashboard.noAction', 'Không có việc cần xử lý', 'No action required')}</strong><p>{tx('dashboard.noActionDetail', 'Không phát hiện sự cố hoặc workload suy giảm.', 'No incidents or degraded workloads detected.')}</p></div>;
  return <div className="attention-list">{items.map((item) => <article className={`attention-item is-${item.severity}`} key={item.key}><span className="attention-marker" /><div className="attention-copy"><strong>{item.title}</strong><small>{item.detail}</small></div>{item.stackId ? <button className="workload-open" type="button" data-dashboard-stack-id={item.stackId}>{tx('dashboard.review', 'Xem xét', 'Review')}</button> : <span className="attention-severity">{item.severity === 'critical' ? tx('dashboard.critical', 'Nghiêm trọng', 'Critical') : tx('dashboard.warning', 'Cảnh báo', 'Warning')}</span>}</article>)}</div>;
}

export function RecentActivity({ user, items, loading }: { user: RemoteeUser; items: AuditEvent[]; loading: boolean }) {
  const { formatRelativeTime, tx } = useStandaloneI18n();
  if (user.role !== 'admin') return <div className="attention-empty"><span><ShieldCheck /></span><strong>{tx('dashboard.adminAuditOnly', 'Audit chỉ dành cho quản trị viên', 'Audit is available to administrators')}</strong><p>{tx('dashboard.adminAuditDetail', 'Vai trò hiện tại vẫn xem được toàn bộ telemetry vận hành.', 'The current role can still view all operational telemetry.')}</p></div>;
  if (loading) return <div className="attention-empty"><span><Activity /></span><strong>{tx('dashboard.loadingActivity', 'Đang tải hoạt động', 'Loading activity')}</strong></div>;
  if (!items.length) return <div className="attention-empty"><span><CheckCircle2 /></span><strong>{tx('dashboard.noRecentChanges', 'Chưa có thay đổi gần đây', 'No recent changes')}</strong></div>;
  return <div className="recent-activity-list">{items.slice(0, 6).map((event) => <article className="recent-activity-item" key={event.id}><div><strong>{event.actor} · {event.action}</strong><small>{event.target}</small></div><time dateTime={event.createdAt}>{formatRelativeTime(event.createdAt)}</time></article>)}</div>;
}

export function WorkloadTable({ stacks, loading }: { stacks: StackSummary[]; loading: boolean }) {
  const { compare, tx } = useStandaloneI18n();
  const sorted = [...stacks].sort((a, b) => Number(b.state !== 'running' || b.hasPendingVersion) - Number(a.state !== 'running' || a.hasPendingVersion) || compare(a.name, b.name));
  return <div className="table-wrap" tabIndex={0} aria-label={tx('dashboard.managedApplications', 'Ứng dụng được quản lý', 'Managed applications')}><table className="workload-table"><thead><tr><th>{tx('dashboard.application', 'Ứng dụng', 'Application')}</th><th>{tx('dashboard.runtime', 'Trạng thái chạy', 'Runtime')}</th><th>{tx('dashboard.services', 'Dịch vụ', 'Services')}</th><th>{tx('dashboard.version', 'Phiên bản', 'Version')}</th><th>{tx('dashboard.change', 'Thay đổi', 'Change')}</th><th /></tr></thead><tbody>{loading ? <tr><td colSpan={6} className="empty-state">{tx('dashboard.loadingWorkloads', 'Đang tải workload…', 'Loading workloads…')}</td></tr> : null}{!loading && !sorted.length ? <tr><td colSpan={6} className="empty-state">{tx('dashboard.noApps', 'Chưa có ứng dụng Compose được quản lý.', 'No managed Compose applications.')}</td></tr> : null}{sorted.map((stack) => { const meta = stackState(stack, tx); return <tr key={stack.id}><td><span className="workload-name"><strong>{stack.name}</strong><small>{stack.key}</small></span></td><td><span className={`react-stack-state ${meta.className}`}><i />{meta.label}</span></td><td>{stack.runningCount}/{stack.serviceCount}</td><td>v{stack.version}</td><td>{stack.hasPendingVersion ? <span className="react-pending-pill">{tx('dashboard.pending', 'Đang chờ', 'Pending')}</span> : <span className="muted">{tx('dashboard.current', 'Hiện tại', 'Current')}</span>}</td><td><button className="workload-open" type="button" data-dashboard-stack-id={stack.id}>{tx('common.open', 'Mở', 'Open')}</button></td></tr>; })}</tbody></table></div>;
}
