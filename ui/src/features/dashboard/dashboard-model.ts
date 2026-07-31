import type {
  DashboardPreferences,
  DockerDashboard,
  StackSummary,
  SystemMetricsSnapshot,
} from './dashboard-api';
import type { StandaloneTranslate } from '../i18n/useStandaloneI18n';

export const defaultPreferences: DashboardPreferences = {
  version: 1,
  language: 'vi',
  themeMode: 'system',
  accent: 'blue',
  density: 'comfortable',
  fontSize: 'standard',
  reduceMotion: false,
  showContacts: true,
  dashboardRefreshSeconds: 5,
  healthRefreshSeconds: 10,
  warningThreshold: 75,
  criticalThreshold: 90,
};

export type Severity = 'normal' | 'warning' | 'critical';
export type AttentionItem = {
  key: string;
  severity: Exclude<Severity, 'normal'>;
  title: string;
  detail: string;
  stackId?: number;
};

export function formatBytes(value: number | undefined): string {
  let amount = Number(value) || 0;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`;
}

export const formatRate = (value: number | undefined) => `${formatBytes(value)}/s`;
export const formatPercent = (value: number | undefined) => `${Math.max(0, Math.min(100, Number(value) || 0)).toFixed(1)}%`;

export function formatUptime(seconds: number | undefined): string {
  const totalMinutes = Math.max(0, Math.floor((Number(seconds) || 0) / 60));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return [days ? `${days}d` : '', hours ? `${hours}h` : '', `${minutes}m`].filter(Boolean).join(' ');
}

export function roleLabel(role: string, tx: StandaloneTranslate): string {
  const roles: Record<string, string> = {
    admin: tx('access.admin', 'Quản trị viên', 'Administrator'),
    operator: tx('access.operator', 'Vận hành viên', 'Operator'),
    viewer: tx('access.viewer', 'Người xem', 'Viewer'),
  };
  return roles[role] ?? role;
}

export function severityFor(value: number | undefined, preferences: DashboardPreferences): Severity {
  const normalized = Number(value) || 0;
  if (normalized >= preferences.criticalThreshold) return 'critical';
  if (normalized >= preferences.warningThreshold) return 'warning';
  return 'normal';
}

export function worstSeverity(values: Severity[]): Severity {
  if (values.includes('critical')) return 'critical';
  if (values.includes('warning')) return 'warning';
  return 'normal';
}

export function stackState(stack: StackSummary, tx: StandaloneTranslate): { label: string; className: string; severity: Severity } {
  const states: Record<string, { label: string; className: string; severity: Severity }> = {
    running: { label: tx('docker.stateRunning', 'Đang chạy', 'Running'), className: 'is-running', severity: 'normal' },
    partial: { label: tx('docker.statePartial', 'Chạy một phần', 'Partially running'), className: 'is-partial', severity: 'critical' },
    stopped: { label: tx('docker.stateStopped', 'Đã dừng', 'Stopped'), className: 'is-stopped', severity: 'warning' },
    'not-created': { label: tx('docker.stateNotCreated', 'Chưa deploy', 'Not deployed'), className: 'is-idle', severity: 'warning' },
  };
  return states[stack.state] ?? { label: tx('docker.stateUnknown', 'Không xác định', 'Unknown'), className: 'is-idle', severity: 'warning' };
}

export function dockerMessage(docker: DockerDashboard | undefined, tx: StandaloneTranslate): string {
  if (!docker) return tx('dashboard.checking', 'Đang kiểm tra', 'Checking');
  if (docker.messageKey === 'dashboard.daemonNoResponse') {
    return tx('dashboard.daemonNoResponse', 'Docker daemon không phản hồi.', 'The Docker daemon is not responding.');
  }
  return docker.message || tx('dashboard.daemonNoResponse', 'Docker daemon không phản hồi.', 'The Docker daemon is not responding.');
}

export function buildAttention(
  docker: DockerDashboard | undefined,
  metrics: SystemMetricsSnapshot | undefined,
  stacks: StackSummary[],
  preferences: DashboardPreferences,
  tx: StandaloneTranslate,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (docker && !docker.available) {
    items.push({
      key: 'docker',
      severity: 'critical',
      title: tx('dashboard.engineUnavailable', 'Docker Engine không khả dụng', 'Docker Engine is unavailable'),
      detail: dockerMessage(docker, tx),
    });
  }
  for (const stack of stacks) {
    if (stack.state === 'partial') {
      items.push({
        key: `partial-${stack.id}`,
        severity: 'critical',
        title: tx('dashboard.stackPartial', '{{name}} chạy một phần', '{{name}} is partially running', { name: stack.name }),
        detail: tx('dashboard.runningServices', '{{running}}/{{total}} service đang chạy', '{{running}}/{{total}} services running', { running: stack.runningCount, total: stack.serviceCount }),
        stackId: stack.id,
      });
    } else if (stack.state === 'stopped' && stack.serviceCount > 0) {
      items.push({
        key: `stopped-${stack.id}`,
        severity: 'warning',
        title: tx('dashboard.stackStopped', '{{name}} đang dừng', '{{name}} is stopped', { name: stack.name }),
        detail: tx('dashboard.inactiveServices', '{{count}} service không hoạt động', '{{count}} inactive services', { count: stack.serviceCount }),
        stackId: stack.id,
      });
    }
    if (stack.hasPendingVersion) {
      items.push({
        key: `pending-${stack.id}`,
        severity: 'warning',
        title: tx('dashboard.pendingConfig', '{{name}} có cấu hình chưa deploy', '{{name}} has undeployed configuration', { name: stack.name }),
        detail: tx('dashboard.versionNotApplied', 'Phiên bản hiện tại v{{version}} chưa được áp dụng', 'Current version v{{version}} has not been applied', { version: stack.version }),
        stackId: stack.id,
      });
    }
  }
  if (metrics?.available) {
    for (const [label, value] of [
      ['CPU', metrics.cpu.usagePercent],
      ['RAM', metrics.memory.usagePercent],
      ['Disk I/O', metrics.disk.loadPercent],
      [tx('dashboard.diskUsage', 'Dung lượng đĩa', 'Disk usage'), metrics.disk.usagePercent],
    ] as const) {
      const severity = severityFor(value, preferences);
      if (severity !== 'normal') {
        items.push({
          key: `metric-${label}`,
          severity,
          title: severity === 'critical'
            ? tx('dashboard.metricCritical', '{{label}} ở mức nguy cấp', '{{label}} is critical', { label })
            : tx('dashboard.metricWarning', '{{label}} đang tải cao', '{{label}} is under high load', { label }),
          detail: tx('dashboard.metricValue', '{{label}} hiện ở {{value}}.', '{{label}} is currently at {{value}}.', { label, value: formatPercent(value) }),
        });
      }
    }
    const primary = metrics.network.interfaces.filter((item) => item.primary);
    const failed = new Set(['down', 'lowerlayerdown', 'notpresent']);
    if (primary.length > 0 && primary.every((item) => failed.has(item.state.toLowerCase()))) {
      items.push({
        key: 'network',
        severity: 'critical',
        title: tx('dashboard.primaryNetworkDown', 'Kết nối mạng chính bị gián đoạn', 'Primary network connection is down'),
        detail: primary.map((item) => item.name).join(', '),
      });
    }
  }
  return items.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical')).slice(0, 8);
}
