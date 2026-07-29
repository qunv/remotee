import type {
  DashboardPreferences,
  DockerDashboard,
  StackSummary,
  SystemMetricsSnapshot,
} from './dashboard-api';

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

export function tr(key: string, fallback: string, params?: Record<string, unknown>): string {
  return window.RemoteeI18n?.t?.(key, params, { defaultValue: fallback }) ?? fallback;
}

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

export function roleLabel(role: string): string {
  return ({ admin: 'Admin', operator: 'Operator', viewer: 'Viewer' } as Record<string, string>)[role] ?? role;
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

export function stackState(stack: StackSummary): { label: string; className: string; severity: Severity } {
  const states: Record<string, { label: string; className: string; severity: Severity }> = {
    running: { label: tr('docker.stateRunning', 'Running'), className: 'is-running', severity: 'normal' },
    partial: { label: tr('docker.statePartial', 'Partial'), className: 'is-partial', severity: 'critical' },
    stopped: { label: tr('docker.stateStopped', 'Stopped'), className: 'is-stopped', severity: 'warning' },
    'not-created': { label: tr('docker.stateNotCreated', 'Not created'), className: 'is-idle', severity: 'warning' },
  };
  return states[stack.state] ?? { label: tr('docker.stateUnknown', 'Unknown'), className: 'is-idle', severity: 'warning' };
}

export function relativeTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return value || '–';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'Vừa xong';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

export function buildAttention(
  docker: DockerDashboard | undefined,
  metrics: SystemMetricsSnapshot | undefined,
  stacks: StackSummary[],
  preferences: DashboardPreferences,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (docker && !docker.available) {
    items.push({ key: 'docker', severity: 'critical', title: 'Docker Engine không khả dụng', detail: docker.message || 'Docker daemon không phản hồi.' });
  }
  for (const stack of stacks) {
    if (stack.state === 'partial') {
      items.push({ key: `partial-${stack.id}`, severity: 'critical', title: `${stack.name} chỉ chạy một phần`, detail: `${stack.runningCount}/${stack.serviceCount} service đang chạy`, stackId: stack.id });
    } else if (stack.state === 'stopped' && stack.serviceCount > 0) {
      items.push({ key: `stopped-${stack.id}`, severity: 'warning', title: `${stack.name} đã dừng`, detail: `${stack.serviceCount} service không hoạt động`, stackId: stack.id });
    }
    if (stack.hasPendingVersion) {
      items.push({ key: `pending-${stack.id}`, severity: 'warning', title: `${stack.name} có cấu hình chưa deploy`, detail: `Version ${stack.version} chưa được áp dụng`, stackId: stack.id });
    }
  }
  if (metrics?.available) {
    for (const [label, value] of [
      ['CPU', metrics.cpu.usagePercent],
      ['RAM', metrics.memory.usagePercent],
      ['Disk I/O', metrics.disk.loadPercent],
      ['Disk usage', metrics.disk.usagePercent],
    ] as const) {
      const severity = severityFor(value, preferences);
      if (severity !== 'normal') {
        items.push({ key: `metric-${label}`, severity, title: `${label} ${severity === 'critical' ? 'ở mức nguy cấp' : 'đang tải cao'}`, detail: `${label} hiện ở ${formatPercent(value)}.` });
      }
    }
    const primary = metrics.network.interfaces.filter((item) => item.primary);
    const failed = new Set(['down', 'lowerlayerdown', 'notpresent']);
    if (primary.length > 0 && primary.every((item) => failed.has(item.state.toLowerCase()))) {
      items.push({ key: 'network', severity: 'critical', title: 'Kết nối mạng chính bị gián đoạn', detail: primary.map((item) => item.name).join(', ') });
    }
  }
  return items.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical')).slice(0, 8);
}
