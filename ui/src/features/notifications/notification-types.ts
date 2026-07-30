import type { DockerDashboard, SystemMetricsSnapshot } from '../dashboard/dashboard-api';
import type { UiPreferences } from '../settings/settings-api';

export type NotificationConditionLevel = 'normal' | 'warning' | 'critical';
export type NotificationSeverity = 'critical' | 'warning' | 'resolved' | 'message';
export type NotificationKind = 'system' | 'chat';

export interface NotificationItem {
  id: string;
  condition: string;
  type: NotificationKind;
  conversationId: number;
  title: string;
  message: string;
  severity: NotificationSeverity;
  createdAt: number;
  read: boolean;
  pinned: boolean;
}

export interface NotificationState {
  items: NotificationItem[];
  conditions: Record<string, NotificationConditionLevel>;
  open: boolean;
  showAll: boolean;
  docker: { online: boolean | null; message: string };
  updatedAt: number | null;
}

export interface NotificationHealthSnapshot {
  docker?: DockerDashboard;
  dockerError?: string;
  metrics?: SystemMetricsSnapshot;
  metricsError?: string;
  checkedAt: number;
}

export type NotificationAction =
  | { type: 'toggle-open' }
  | { type: 'close' }
  | { type: 'toggle-show-all' }
  | { type: 'toggle-pin'; id: string }
  | { type: 'open-chat'; conversationId: number }
  | { type: 'notify-chat'; notification: ChatNotificationInput }
  | { type: 'report-docker'; docker: DockerDashboard; observedAt?: number }
  | { type: 'report-metrics'; metrics: SystemMetricsSnapshot; preferences: UiPreferences }
  | { type: 'report-metrics-error'; message: string; observedAt?: number }
  | { type: 'mark-updated'; observedAt?: number };

export interface ChatNotificationInput {
  conversationId: number;
  lastMessageId: number;
  title: string;
  message: string;
  createdAt: string;
}

export interface RemoteeNotificationsApi {
  notifyChat: (notification: ChatNotificationInput) => void;
  reportDocker: (docker: DockerDashboard) => void;
  reportMetrics: (metrics: SystemMetricsSnapshot) => void;
  reportMetricsError: (message: string) => void;
}
