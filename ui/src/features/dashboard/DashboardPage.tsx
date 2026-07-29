import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, HardDrive, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { dashboardApi, type MetricHistoryItem } from './dashboard-api';
import {
  buildAttention,
  defaultPreferences,
  formatBytes,
  formatPercent,
  formatRate,
  roleLabel,
  severityFor,
  stackState,
  worstSeverity,
} from './dashboard-model';
import {
  AttentionList,
  DashboardNotice,
  DomainCard,
  HealthBanner,
  RecentActivity,
  WorkloadTable,
} from './components/DashboardSummary';
import { GaugeCard, MetricChart, NetworkPanel } from './components/TelemetryPanels';
import { AccessPanel, DashboardPanel, EnginePanel, OperationsPanel } from './components/SupportPanels';
import './dashboard.css';

export function DashboardPage({ user }: { user: RemoteeUser }) {
  const settingsQuery = useQuery({ queryKey: ['dashboard', 'settings'], queryFn: dashboardApi.settings, staleTime: 300_000 });
  const preferences = settingsQuery.data?.preferences ?? defaultPreferences;
  const interval = Math.max(3, preferences.dashboardRefreshSeconds || 5) * 1000;
  const overviewQuery = useQuery({ queryKey: ['dashboard', 'overview'], queryFn: dashboardApi.overview, refetchInterval: interval });
  const metricsQuery = useQuery({ queryKey: ['dashboard', 'metrics'], queryFn: dashboardApi.metrics, refetchInterval: interval });
  const historyQuery = useQuery({ queryKey: ['dashboard', 'history'], queryFn: dashboardApi.metricHistory, refetchInterval: 30_000, staleTime: 15_000 });
  const stacksQuery = useQuery({ queryKey: ['dashboard', 'stacks'], queryFn: dashboardApi.stacks, refetchInterval: Math.max(interval, 10_000) });
  const auditQuery = useQuery({ queryKey: ['dashboard', 'audit'], queryFn: dashboardApi.audit, enabled: user.role === 'admin', refetchInterval: 30_000 });
  const operationsQuery = useQuery({ queryKey: ['dashboard', 'operations'], queryFn: dashboardApi.operations, enabled: user.role === 'admin', refetchInterval: 30_000 });

  const docker = overviewQuery.data?.docker;
  const metrics = metricsQuery.data;
  const stacks = stacksQuery.data?.items ?? [];
  const history = useMemo(() => {
    const unique = new Map<number, MetricHistoryItem>();
    for (const item of historyQuery.data?.items ?? []) unique.set(item.sampledAt, item);
    if (metrics?.available) {
      unique.set(metrics.sampledAt, {
        sampledAt: metrics.sampledAt,
        cpu: metrics.cpu.usagePercent,
        memory: metrics.memory.usagePercent,
        disk: metrics.disk.loadPercent,
        receivedRate: metrics.network.receivedBytesPerSecond,
        transmittedRate: metrics.network.transmittedBytesPerSecond,
      });
    }
    return [...unique.values()].sort((left, right) => left.sampledAt - right.sampledAt);
  }, [historyQuery.data, metrics]);
  const attention = useMemo(() => buildAttention(docker, metrics, stacks, preferences), [docker, metrics, stacks, preferences]);
  const overall = worstSeverity(attention.map((item) => item.severity));
  const healthyStacks = stacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length;
  const workloadSeverity = worstSeverity(stacks.map((stack) => stack.hasPendingVersion ? 'warning' : stackState(stack).severity));
  const hostSeverity = metrics ? worstSeverity([
    severityFor(metrics.cpu.usagePercent, preferences),
    severityFor(metrics.memory.usagePercent, preferences),
    severityFor(metrics.disk.loadPercent, preferences),
  ]) : 'normal';
  const storageSeverity = metrics ? severityFor(metrics.disk.usagePercent, preferences) : 'normal';
  const fetching = [overviewQuery, metricsQuery, historyQuery, stacksQuery, auditQuery, operationsQuery].some((query) => query.isFetching);

  useEffect(() => { if (docker) window.RemoteeCommandBridge?.reportDashboardDocker?.(docker); }, [docker]);
  useEffect(() => { if (metrics?.available) window.RemoteeCommandBridge?.reportDashboardMetrics?.(metrics); }, [metrics]);
  useEffect(() => {
    if (metricsQuery.error) window.RemoteeCommandBridge?.reportDashboardMetricsError?.(metricsQuery.error instanceof Error ? metricsQuery.error.message : 'Không thể tải metrics.');
  }, [metricsQuery.error]);

  const refreshAll = async () => {
    await Promise.all([
      overviewQuery.refetch(), metricsQuery.refetch(), historyQuery.refetch(), stacksQuery.refetch(),
      user.role === 'admin' ? auditQuery.refetch() : Promise.resolve(),
      user.role === 'admin' ? operationsQuery.refetch() : Promise.resolve(),
    ]);
  };

  return (
    <section className="dashboard-operations react-dashboard" data-react-dashboard="true" aria-busy={fetching}>
      <div className="react-dashboard-toolbar">
        <div><p className="eyebrow">LIVE OPERATIONS</p><p className="muted">React Query cập nhật mỗi {preferences.dashboardRefreshSeconds || 5} giây.</p></div>
        <button className="button button-secondary button-small" type="button" onClick={() => void refreshAll()} disabled={fetching}><RefreshCw className={fetching ? 'is-spinning' : ''} /> Làm mới</button>
      </div>
      {[overviewQuery.error, metricsQuery.error, stacksQuery.error].filter(Boolean).map((error, index) => <DashboardNotice error={error} key={index} />)}
      <HealthBanner severity={overall} incidents={attention.length} healthy={healthyStacks} total={stacks.length} uptime={metrics?.uptimeSeconds} access={docker?.readOnly || user.role === 'viewer' ? 'Read only' : 'Operational'} />

      <section className="operations-domain-grid" aria-label="Trạng thái các miền vận hành">
        <DomainCard id="dashboard-host-card" primaryId="metric-cpu" title="Host" icon={<Server />} severity={hostSeverity} primary={metrics ? formatPercent(metrics.cpu.usagePercent) : '–'} detail={metrics ? `CPU ${formatPercent(metrics.cpu.usagePercent)} · RAM ${formatPercent(metrics.memory.usagePercent)} · I/O ${formatPercent(metrics.disk.loadPercent)}` : 'Đang đọc CPU, RAM và I/O.'} stats={[
          ['dashboard-memory-value', metrics ? formatPercent(metrics.memory.usagePercent) : '–', 'RAM %'],
          ['dashboard-disk-load-value', metrics ? formatPercent(metrics.disk.loadPercent) : '–', 'Disk I/O %'],
        ]} />
        <DomainCard id="dashboard-workload-card" primaryId="metric-running" title="Workloads" icon={<Boxes />} severity={workloadSeverity} primary={docker?.available ? String(docker.running ?? 0) : '–'} detail={docker?.available ? `${docker.containers ?? 0} container · ${docker.stopped ?? 0} đã dừng` : 'Đang đọc workload.'} stats={[
          ['metric-containers', docker?.available ? String(docker.containers ?? 0) : '–', 'Containers'],
          ['dashboard-workload-attention', String(stacks.filter((stack) => stack.state !== 'running' || stack.hasPendingVersion).length), 'Cần chú ý'],
        ]} />
        <DomainCard id="dashboard-storage-card" primaryId="dashboard-disk-use-value" title="Storage" icon={<HardDrive />} severity={storageSeverity} primary={metrics ? formatPercent(metrics.disk.usagePercent) : '–'} detail={metrics ? `${formatBytes(metrics.disk.usedBytes)} / ${formatBytes(metrics.disk.totalBytes)}` : 'Đang đọc dung lượng đĩa.'} stats={[
          ['network-received-total', metrics ? formatBytes(metrics.network.receivedBytes) : '–', 'Network received'],
          ['network-sent-total', metrics ? formatBytes(metrics.network.transmittedBytes) : '–', 'Network sent'],
        ]} />
        <DomainCard id="dashboard-security-card" primaryId="dashboard-security-primary" title="Security" icon={<ShieldCheck />} severity={overall} primary={overall === 'critical' ? 'Action required' : overall === 'warning' ? 'Review alerts' : 'No critical'} detail={`${roleLabel(user.role)} · ${docker?.readOnly ? 'Docker read only' : 'Docker enabled'}`} stats={[
          ['dashboard-security-critical', String(attention.filter((item) => item.severity === 'critical').length), 'Critical'],
          ['dashboard-security-warning', String(attention.filter((item) => item.severity === 'warning').length), 'Warning'],
        ]} />
      </section>

      <section className="dashboard-main-grid">
        <DashboardPanel eyebrow="ATTENTION REQUIRED" title="Việc cần xử lý" detail="Ưu tiên sự cố, workload degraded và tài nguyên vượt ngưỡng." action={<button className="button button-secondary button-small" type="button" data-screen="containers">Mở Infrastructure</button>}><AttentionList items={attention} /></DashboardPanel>
        <DashboardPanel eyebrow="RECENT CHANGES" title="Thay đổi gần đây" detail="Hành động quản trị mới nhất." action={user.role === 'admin' ? <button className="button button-secondary button-small" type="button" data-screen="activity">Audit log</button> : null}><RecentActivity user={user} items={auditQuery.data?.items ?? []} loading={auditQuery.isPending} /></DashboardPanel>
      </section>

      <DashboardPanel eyebrow="WORKLOAD OVERVIEW" title="Ứng dụng Compose" detail="Runtime, service và phiên bản đang vận hành." action={<button className="button button-secondary button-small" type="button" data-screen="containers">Xem tất cả</button>}><WorkloadTable stacks={stacks} loading={stacksQuery.isPending} /></DashboardPanel>

      <section className="telemetry-grid">
        <DashboardPanel eyebrow="HOST TELEMETRY" title="Tài nguyên hệ thống" action={<span className={`live-status${metricsQuery.isFetching ? ' is-fetching' : ''}`}><i />{metricsQuery.isFetching ? 'Đang cập nhật' : `Trực tiếp · ${preferences.dashboardRefreshSeconds}s`}</span>}>
          <div className="telemetry-summary">
            <GaugeCard id="cpu" label="CPU" value={metrics?.cpu.usagePercent} detail={metrics ? `Load ${metrics.cpu.load1.toFixed(1)} / ${metrics.cpu.load5.toFixed(1)} / ${metrics.cpu.load15.toFixed(1)}` : '–'} />
            <GaugeCard id="memory" label="RAM" value={metrics?.memory.usagePercent} detail={metrics ? `${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)}` : '–'} />
            <GaugeCard id="disk-load" label="Disk I/O" value={metrics?.disk.loadPercent} detail={metrics ? `Đọc ${formatRate(metrics.disk.readBytesPerSecond)} · Ghi ${formatRate(metrics.disk.writeBytesPerSecond)}` : '–'} />
            <GaugeCard id="disk-use" label="Disk use" value={metrics?.disk.usagePercent} detail={metrics ? `${formatBytes(metrics.disk.usedBytes)} / ${formatBytes(metrics.disk.totalBytes)}` : '–'} />
          </div>
          <MetricChart kind="resource" items={history} />
        </DashboardPanel>
        <DashboardPanel eyebrow="NETWORK" title="Lưu lượng mạng" action={<span className="chart-window">{metrics ? new Date(metrics.sampledAt).toLocaleTimeString() : 'Chưa cập nhật'}</span>}><NetworkPanel metrics={metrics} history={history} /></DashboardPanel>
      </section>

      <section className="dashboard-support-grid">
        <EnginePanel docker={docker} />
        {user.role === 'admin' ? <OperationsPanel data={operationsQuery.data} loading={operationsQuery.isPending} /> : <AccessPanel user={user} docker={docker} />}
      </section>
    </section>
  );
}
