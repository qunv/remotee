import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, HardDrive, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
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
  const { locale, tx } = useStandaloneI18n();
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
  const attention = useMemo(() => buildAttention(docker, metrics, stacks, preferences, tx), [docker, metrics, preferences, stacks, tx]);
  const overall = worstSeverity(attention.map((item) => item.severity));
  const healthyStacks = stacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length;
  const workloadSeverity = worstSeverity(stacks.map((stack) => stack.hasPendingVersion ? 'warning' : stackState(stack, tx).severity));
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
    if (metricsQuery.error) {
      const message = metricsQuery.error instanceof Error ? metricsQuery.error.message : tx('dashboard.metricsLoadFailed', 'Không thể tải chỉ số hệ thống.', 'Unable to load system metrics.');
      window.RemoteeCommandBridge?.reportDashboardMetricsError?.(message);
    }
  }, [metricsQuery.error, tx]);

  const refreshAll = async () => {
    await Promise.all([
      overviewQuery.refetch(), metricsQuery.refetch(), historyQuery.refetch(), stacksQuery.refetch(),
      user.role === 'admin' ? auditQuery.refetch() : Promise.resolve(),
      user.role === 'admin' ? operationsQuery.refetch() : Promise.resolve(),
    ]);
  };

  const accessMode = docker?.readOnly || user.role === 'viewer'
    ? tx('dashboard.readOnly', 'Chỉ đọc', 'Read-only')
    : tx('dashboard.operational', 'Có thể vận hành', 'Operational');
  const securityState = overall === 'critical'
    ? tx('dashboard.actionRequired', 'Cần xử lý', 'Action required')
    : overall === 'warning'
      ? tx('dashboard.reviewAlerts', 'Xem lại cảnh báo', 'Review alerts')
      : tx('dashboard.noCritical', 'Không có vấn đề nghiêm trọng', 'No critical findings');

  return (
    <section className="dashboard-operations react-dashboard" data-react-dashboard="true" aria-busy={fetching}>
      <div className="react-dashboard-toolbar">
        <div><p className="eyebrow">{tx('dashboard.liveOperations', 'VẬN HÀNH TRỰC TIẾP', 'LIVE OPERATIONS')}</p><p className="muted">{tx('dashboard.refreshCadence', 'React Query cập nhật mỗi {{count}} giây.', 'React Query refreshes every {{count}} seconds.', { count: preferences.dashboardRefreshSeconds || 5 })}</p></div>
        <button className="button button-secondary button-small" type="button" onClick={() => void refreshAll()} disabled={fetching}><RefreshCw className={fetching ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button>
      </div>
      {[overviewQuery.error, metricsQuery.error, stacksQuery.error].filter(Boolean).map((error, index) => <DashboardNotice error={error} key={index} />)}
      <HealthBanner severity={overall} incidents={attention.length} healthy={healthyStacks} total={stacks.length} uptime={metrics?.uptimeSeconds} access={accessMode} />

      <section className="operations-domain-grid" aria-label={tx('dashboard.domainsLabel', 'Trạng thái các miền vận hành', 'Operational domain status')}>
        <DomainCard id="dashboard-host-card" primaryId="metric-cpu" title={tx('dashboard.host', 'Máy chủ', 'Host')} icon={<Server />} severity={hostSeverity} primary={metrics ? formatPercent(metrics.cpu.usagePercent) : '–'} detail={metrics ? `CPU ${formatPercent(metrics.cpu.usagePercent)} · RAM ${formatPercent(metrics.memory.usagePercent)} · I/O ${formatPercent(metrics.disk.loadPercent)}` : tx('dashboard.readingHost', 'Đang đọc CPU, RAM và I/O.', 'Reading CPU, RAM, and I/O.')} stats={[
          ['dashboard-memory-value', metrics ? formatPercent(metrics.memory.usagePercent) : '–', tx('dashboard.ramPercent', 'RAM %', 'RAM %')],
          ['dashboard-disk-load-value', metrics ? formatPercent(metrics.disk.loadPercent) : '–', tx('dashboard.diskIoPercent', 'Disk I/O %', 'Disk I/O %')],
        ]} />
        <DomainCard id="dashboard-workload-card" primaryId="metric-running" title={tx('dashboard.workloads', 'Workload', 'Workloads')} icon={<Boxes />} severity={workloadSeverity} primary={docker?.available ? String(docker.running ?? 0) : '–'} detail={docker?.available ? tx('dashboard.workloadDetail', '{{containers}} container · {{stopped}} đã dừng', '{{containers}} containers · {{stopped}} stopped', { containers: docker.containers ?? 0, stopped: docker.stopped ?? 0 }) : tx('dashboard.readingWorkloads', 'Đang đọc workload.', 'Reading workloads.')} stats={[
          ['metric-containers', docker?.available ? String(docker.containers ?? 0) : '–', tx('dashboard.containers', 'Container', 'Containers')],
          ['dashboard-workload-attention', String(stacks.filter((stack) => stack.state !== 'running' || stack.hasPendingVersion).length), tx('dashboard.attention', 'Cần chú ý', 'Needs attention')],
        ]} />
        <DomainCard id="dashboard-storage-card" primaryId="dashboard-disk-use-value" title={tx('dashboard.storage', 'Lưu trữ', 'Storage')} icon={<HardDrive />} severity={storageSeverity} primary={metrics ? formatPercent(metrics.disk.usagePercent) : '–'} detail={metrics ? `${formatBytes(metrics.disk.usedBytes)} / ${formatBytes(metrics.disk.totalBytes)}` : tx('dashboard.readingDisk', 'Đang đọc dung lượng đĩa.', 'Reading disk usage.')} stats={[
          ['network-received-total', metrics ? formatBytes(metrics.network.receivedBytes) : '–', tx('dashboard.networkReceived', 'Mạng nhận', 'Network received')],
          ['network-sent-total', metrics ? formatBytes(metrics.network.transmittedBytes) : '–', tx('dashboard.networkSent', 'Mạng gửi', 'Network sent')],
        ]} />
        <DomainCard id="dashboard-security-card" primaryId="dashboard-security-primary" title={tx('dashboard.security', 'Bảo mật', 'Security')} icon={<ShieldCheck />} severity={overall} primary={securityState} detail={`${roleLabel(user.role, tx)} · ${docker?.readOnly ? tx('dashboard.dockerReadOnly', 'Docker chỉ đọc', 'Docker read-only') : tx('dashboard.dockerEnabled', 'Đã bật vận hành Docker', 'Docker operations enabled')}`} stats={[
          ['dashboard-security-critical', String(attention.filter((item) => item.severity === 'critical').length), tx('dashboard.critical', 'Nghiêm trọng', 'Critical')],
          ['dashboard-security-warning', String(attention.filter((item) => item.severity === 'warning').length), tx('dashboard.warning', 'Cảnh báo', 'Warning')],
        ]} />
      </section>

      <section className="dashboard-main-grid">
        <DashboardPanel eyebrow={tx('dashboard.attentionRequired', 'CẦN XỬ LÝ', 'ATTENTION REQUIRED')} title={tx('dashboard.attentionTitle', 'Việc cần xử lý', 'Items requiring action')} detail={tx('dashboard.attentionDetail', 'Ưu tiên sự cố, workload suy giảm và cấu hình chưa deploy.', 'Prioritize incidents, degraded workloads, and undeployed configuration.')} action={<button className="button button-secondary button-small" type="button" data-screen="containers">{tx('dashboard.openInfrastructure', 'Mở hạ tầng', 'Open Infrastructure')}</button>}><AttentionList items={attention} /></DashboardPanel>
        <DashboardPanel eyebrow={tx('dashboard.recentChanges', 'THAY ĐỔI GẦN ĐÂY', 'RECENT CHANGES')} title={tx('dashboard.recentTitle', 'Thay đổi gần đây', 'Recent changes')} detail={tx('dashboard.recentDetail', 'Hành động quản trị mới nhất.', 'Latest administrative actions.')} action={user.role === 'admin' ? <button className="button button-secondary button-small" type="button" data-screen="activity">{tx('dashboard.auditLog', 'Nhật ký audit', 'Audit log')}</button> : null}><RecentActivity user={user} items={auditQuery.data?.items ?? []} loading={auditQuery.isPending} /></DashboardPanel>
      </section>

      <DashboardPanel eyebrow={tx('dashboard.workloadOverview', 'TỔNG QUAN WORKLOAD', 'WORKLOAD OVERVIEW')} title={tx('dashboard.composeApps', 'Ứng dụng Compose', 'Compose applications')} detail={tx('dashboard.composeDetail', 'Runtime, dịch vụ và phiên bản đang vận hành.', 'Runtime, services, and versions currently in operation.')} action={<button className="button button-secondary button-small" type="button" data-screen="containers">{tx('dashboard.viewAll', 'Xem tất cả', 'View all')}</button>}><WorkloadTable stacks={stacks} loading={stacksQuery.isPending} /></DashboardPanel>

      <section className="telemetry-grid">
        <DashboardPanel eyebrow={tx('dashboard.hostTelemetry', 'TELEMETRY MÁY CHỦ', 'HOST TELEMETRY')} title={tx('dashboard.systemResources', 'Tài nguyên hệ thống', 'System resources')} action={<span className={`live-status${metricsQuery.isFetching ? ' is-fetching' : ''}`}><i />{metricsQuery.isFetching ? tx('dashboard.updating', 'Đang cập nhật', 'Updating') : tx('dashboard.liveEvery', 'Trực tiếp · {{count}} giây', 'Live · {{count}} seconds', { count: preferences.dashboardRefreshSeconds })}</span>}>
          <div className="telemetry-summary">
            <GaugeCard id="cpu" label="CPU" value={metrics?.cpu.usagePercent} detail={metrics ? tx('dashboard.loadAverages', 'Tải {{one}} / {{five}} / {{fifteen}}', 'Load {{one}} / {{five}} / {{fifteen}}', { one: metrics.cpu.load1.toFixed(1), five: metrics.cpu.load5.toFixed(1), fifteen: metrics.cpu.load15.toFixed(1) }) : '–'} />
            <GaugeCard id="memory" label="RAM" value={metrics?.memory.usagePercent} detail={metrics ? `${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)}` : '–'} />
            <GaugeCard id="disk-load" label="Disk I/O" value={metrics?.disk.loadPercent} detail={metrics ? tx('dashboard.diskReadWrite', 'Đọc {{read}} · Ghi {{write}}', 'Read {{read}} · Write {{write}}', { read: formatRate(metrics.disk.readBytesPerSecond), write: formatRate(metrics.disk.writeBytesPerSecond) }) : '–'} />
            <GaugeCard id="disk-use" label={tx('dashboard.diskUsage', 'Dung lượng đĩa', 'Disk usage')} value={metrics?.disk.usagePercent} detail={metrics ? `${formatBytes(metrics.disk.usedBytes)} / ${formatBytes(metrics.disk.totalBytes)}` : '–'} />
          </div>
          <MetricChart kind="resource" items={history} />
        </DashboardPanel>
        <DashboardPanel eyebrow={tx('dashboard.network', 'MẠNG', 'NETWORK')} title={tx('dashboard.networkTraffic', 'Lưu lượng mạng', 'Network traffic')} action={<span className="chart-window">{metrics ? new Date(metrics.sampledAt).toLocaleTimeString(locale) : tx('common.notUpdated', 'Chưa cập nhật', 'Not updated')}</span>}><NetworkPanel metrics={metrics} history={history} /></DashboardPanel>
      </section>

      <section className="dashboard-support-grid">
        <EnginePanel docker={docker} />
        {user.role === 'admin' ? <OperationsPanel data={operationsQuery.data} loading={operationsQuery.isPending} /> : <AccessPanel user={user} docker={docker} />}
      </section>
    </section>
  );
}
