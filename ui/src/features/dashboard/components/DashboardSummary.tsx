import type { ReactNode } from 'react';
import { Activity, AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../../lib/api';
import type { AuditEvent, StackSummary } from '../dashboard-api';
import {
  formatUptime,
  relativeTime,
  stackState,
  type AttentionItem,
  type Severity,
} from '../dashboard-model';

export function DashboardNotice({ error }: { error: unknown }) {
  return <div className="notice react-dashboard-notice" role="alert"><AlertTriangle />{error instanceof Error ? error.message : 'Không thể tải dữ liệu Dashboard.'}</div>;
}

export function HealthBanner({ severity, incidents, healthy, total, uptime, access }: { severity: Severity; incidents: number; healthy: number; total: number; uptime?: number; access: string }) {
  const title = severity === 'critical' ? 'Hệ thống cần xử lý ngay' : severity === 'warning' ? 'Hệ thống đang degraded' : 'Hệ thống ổn định';
  const summary = severity === 'critical' ? 'Có sự cố nghiêm trọng hoặc tài nguyên vượt ngưỡng critical.' : severity === 'warning' ? 'Có workload hoặc tài nguyên cần được kiểm tra.' : 'Docker, workload và tài nguyên đang hoạt động trong ngưỡng bình thường.';
  return <section id="operations-health-banner" className={`operations-health is-${severity}`} aria-labelledby="operations-health-title"><div className="operations-health-main"><span className="operations-health-icon">{severity === 'normal' ? <CheckCircle2 /> : <AlertTriangle />}</span><div><p className="eyebrow">SYSTEM HEALTH</p><h3 id="operations-health-title">{title}</h3><p>{summary}</p></div></div><div className="operations-health-meta"><div><strong>{incidents}</strong><small>Cần chú ý</small></div><div><strong>{healthy}/{total}</strong><small>Workload healthy</small></div><div><strong>{formatUptime(uptime)}</strong><small>Uptime</small></div><div><strong>{access}</strong><small>Access mode</small></div></div></section>;
}

export function DomainCard({ id, primaryId, title, icon, severity, primary, detail, stats }: { id: string; primaryId?: string; title: string; icon: ReactNode; severity: Severity; primary: string; detail: string; stats: Array<[string, string, string]> }) {
  return <article id={id} className={`operations-domain-card is-${severity}`}><div className="operations-domain-heading"><span>{title}</span><span className="operations-domain-icon">{icon}</span></div><div id={primaryId} className="operations-domain-primary">{primary}</div><p className="operations-domain-detail">{detail}</p><div className="operations-domain-stats">{stats.map(([statId, value, label]) => <div key={statId}><strong id={statId}>{value}</strong><small>{label}</small></div>)}</div></article>;
}

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (!items.length) return <div className="attention-empty"><span><CheckCircle2 /></span><strong>Không có việc cần xử lý</strong><p>Hệ thống đang hoạt động trong ngưỡng bình thường.</p></div>;
  return <div className="attention-list">{items.map((item) => <article className={`attention-item is-${item.severity}`} key={item.key}><span className="attention-marker" /><div className="attention-copy"><strong>{item.title}</strong><small>{item.detail}</small></div>{item.stackId ? <button className="workload-open" type="button" data-dashboard-stack-id={item.stackId}>Review</button> : <span className="attention-severity">{item.severity}</span>}</article>)}</div>;
}

export function RecentActivity({ user, items, loading }: { user: RemoteeUser; items: AuditEvent[]; loading: boolean }) {
  if (user.role !== 'admin') return <div className="attention-empty"><span><ShieldCheck /></span><strong>Audit chỉ dành cho Admin</strong><p>Role hiện tại vẫn xem được toàn bộ telemetry vận hành.</p></div>;
  if (loading) return <div className="attention-empty"><span><Activity /></span><strong>Đang tải hoạt động</strong></div>;
  if (!items.length) return <div className="attention-empty"><span><CheckCircle2 /></span><strong>Chưa có thay đổi gần đây</strong></div>;
  return <div className="recent-activity-list">{items.slice(0, 6).map((event) => <article className="recent-activity-item" key={event.id}><div><strong>{event.actor} · {event.action}</strong><small>{event.target}</small></div><time dateTime={event.createdAt}>{relativeTime(event.createdAt)}</time></article>)}</div>;
}

export function WorkloadTable({ stacks, loading }: { stacks: StackSummary[]; loading: boolean }) {
  const sorted = [...stacks].sort((a, b) => Number(b.state !== 'running' || b.hasPendingVersion) - Number(a.state !== 'running' || a.hasPendingVersion) || a.name.localeCompare(b.name));
  return <div className="table-wrap"><table className="workload-table"><thead><tr><th>Application</th><th>Runtime</th><th>Services</th><th>Version</th><th>Change</th><th /></tr></thead><tbody>{loading ? <tr><td colSpan={6} className="empty-state">Đang tải workloads…</td></tr> : null}{!loading && !sorted.length ? <tr><td colSpan={6} className="empty-state">Chưa có ứng dụng Compose được quản lý.</td></tr> : null}{sorted.map((stack) => { const meta = stackState(stack); return <tr key={stack.id}><td><span className="workload-name"><strong>{stack.name}</strong><small>{stack.key}</small></span></td><td><span className={`react-stack-state ${meta.className}`}><i />{meta.label}</span></td><td>{stack.runningCount}/{stack.serviceCount}</td><td>v{stack.version}</td><td>{stack.hasPendingVersion ? <span className="react-pending-pill">Pending</span> : <span className="muted">Current</span>}</td><td><button className="workload-open" type="button" data-dashboard-stack-id={stack.id}>Mở</button></td></tr>; })}</tbody></table></div>;
}
