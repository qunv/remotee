import type { DockerDashboard, SystemMetricsSnapshot } from '../dashboard/dashboard-api';
import type { UiPreferences } from '../settings/settings-api';
import type {
  ChatNotificationInput,
  NotificationAction,
  NotificationConditionLevel,
  NotificationItem,
  NotificationSeverity,
  NotificationState,
} from './notification-types';

export const notificationPreviewSize = 4;
export const notificationMaxItems = 50;
const notificationStorageKeyPrefix = 'remotee-notifications';

export function createNotificationState(username: string): NotificationState {
  const restored = restoreNotificationData(username);
  return {
    items: restored.items,
    conditions: restored.conditions,
    open: false,
    showAll: false,
    docker: { online: null, message: '' },
    updatedAt: null,
  };
}

export function persistNotificationState(username: string, state: NotificationState): void {
  try {
    window.localStorage.setItem(storageKey(username), JSON.stringify({ items: state.items, conditions: state.conditions }));
  } catch {
    // Notification persistence is an optional browser enhancement.
  }
}

export function notificationReducer(state: NotificationState, action: NotificationAction): NotificationState {
  switch (action.type) {
    case 'toggle-open':
      return state.open
        ? { ...state, open: false, showAll: false }
        : { ...state, open: true, items: state.items.map((item) => item.read ? item : { ...item, read: true }) };
    case 'close':
      return state.open || state.showAll ? { ...state, open: false, showAll: false } : state;
    case 'toggle-show-all':
      return { ...state, showAll: !state.showAll };
    case 'toggle-pin':
      return { ...state, items: state.items.map((item) => item.id === action.id ? { ...item, pinned: !item.pinned } : item) };
    case 'open-chat':
      return {
        ...state,
        open: false,
        showAll: false,
        items: state.items.map((item) => item.type === 'chat' && item.conversationId === action.conversationId ? { ...item, read: true } : item),
      };
    case 'notify-chat':
      return addChatNotification(state, action.notification);
    case 'report-docker':
      return reportDocker(state, action.docker, action.observedAt ?? Date.now());
    case 'report-metrics':
      return reportMetrics(state, action.metrics, action.preferences);
    case 'report-metrics-error':
      return reportMetricsError(state, action.message, action.observedAt ?? Date.now());
    case 'mark-updated':
      return { ...state, updatedAt: action.observedAt ?? Date.now() };
    default:
      return state;
  }
}

function restoreNotificationData(username: string): Pick<NotificationState, 'items' | 'conditions'> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(username)) || '{}') as { items?: unknown; conditions?: unknown };
    const items = Array.isArray(saved.items)
      ? saved.items.map(normalizeItem).filter((item): item is NotificationItem => item !== null).slice(0, notificationMaxItems)
      : [];
    const conditions = saved.conditions && typeof saved.conditions === 'object' && !Array.isArray(saved.conditions)
      ? Object.fromEntries(Object.entries(saved.conditions).filter((entry): entry is [string, NotificationConditionLevel] => ['normal', 'warning', 'critical'].includes(String(entry[1]))))
      : {};
    return { items, conditions };
  } catch {
    return { items: [], conditions: {} };
  }
}

function normalizeItem(value: unknown): NotificationItem | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<NotificationItem>;
  const createdAt = Number(item.createdAt);
  if (!item.id || !item.title || !Number.isFinite(createdAt) || Number.isNaN(new Date(createdAt).getTime())) return null;
  const severity = ['critical', 'warning', 'resolved', 'message'].includes(String(item.severity)) ? item.severity as NotificationSeverity : 'warning';
  return {
    id: String(item.id),
    condition: String(item.condition || ''),
    type: item.type === 'chat' ? 'chat' : 'system',
    conversationId: Number(item.conversationId) || 0,
    title: String(item.title).slice(0, 160),
    message: String(item.message || '').slice(0, 500),
    severity,
    createdAt,
    read: Boolean(item.read),
    pinned: Boolean(item.pinned),
  };
}

function addChatNotification(state: NotificationState, input: ChatNotificationInput): NotificationState {
  const conversationId = Number(input.conversationId);
  const lastMessageId = Number(input.lastMessageId);
  if (!conversationId || !lastMessageId) return state;
  const id = `chat-${conversationId}-${lastMessageId}`;
  if (state.items.some((item) => item.id === id)) return state;
  const createdAt = new Date(input.createdAt || Date.now()).getTime();
  return addNotification(state, {
    id,
    condition: `chat-${conversationId}`,
    type: 'chat',
    conversationId,
    title: input.title || 'Tin nhắn mới',
    message: input.message || 'Bạn có tin nhắn mới.',
    severity: 'message',
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
  });
}

function reportDocker(state: NotificationState, docker: DockerDashboard, observedAt: number): NotificationState {
  const online = Boolean(docker?.available);
  const next = transitionCondition(state, 'docker-engine', online ? 'normal' : 'critical', (level) => level === 'normal' ? {
    title: 'Docker Engine đã kết nối lại',
    message: 'Kết nối tới Docker daemon đã hoạt động bình thường.',
    severity: 'resolved',
    createdAt: observedAt,
  } : {
    title: 'Không thể kết nối Docker Engine',
    message: docker?.message || 'Docker daemon không phản hồi.',
    severity: 'critical',
    createdAt: observedAt,
  });
  return { ...next, docker: { online, message: docker?.message || '' }, updatedAt: observedAt };
}

function reportMetrics(state: NotificationState, metrics: SystemMetricsSnapshot, preferences: UiPreferences): NotificationState {
  const observedAt = Number(metrics.sampledAt) || Date.now();
  let next = state;
  const definitions = [
    { key: 'cpu', label: 'CPU', value: percent(metrics.cpu?.usagePercent) },
    { key: 'memory', label: 'RAM', value: percent(metrics.memory?.usagePercent) },
    { key: 'disk-load', label: 'I/O đĩa', value: percent(metrics.disk?.loadPercent) },
    { key: 'disk-usage', label: 'Dung lượng đĩa', value: percent(metrics.disk?.usagePercent) },
  ];
  for (const definition of definitions) {
    const level = metricConditionLevel(definition.value, next.conditions[definition.key], preferences);
    next = transitionCondition(next, definition.key, level, (currentLevel) => currentLevel === 'normal' ? {
      title: `${definition.label} đã trở lại bình thường`,
      message: `${definition.label} hiện ở mức ${definition.value.toFixed(1)}%.`,
      severity: 'resolved',
      createdAt: observedAt,
    } : {
      title: `${definition.label} ${currentLevel === 'critical' ? 'ở mức nguy cấp' : 'đang tải cao'}`,
      message: `${definition.label} đang ở mức ${definition.value.toFixed(1)}%, vượt ngưỡng ${currentLevel === 'critical' ? preferences.criticalThreshold : preferences.warningThreshold}%.`,
      severity: currentLevel,
      createdAt: observedAt,
    });
  }

  const interfaces = Array.isArray(metrics.network?.interfaces) ? metrics.network.interfaces : [];
  const primaryInterfaces = interfaces.filter((item) => item.primary);
  const failedStates = new Set(['down', 'lowerlayerdown', 'notpresent']);
  const primaryNetworkDown = primaryInterfaces.length > 0 && primaryInterfaces.every((item) => failedStates.has(String(item.state).toLowerCase()));
  next = transitionCondition(next, 'primary-network', primaryNetworkDown ? 'critical' : 'normal', (level) => level === 'normal' ? {
    title: 'Kết nối mạng chính đã phục hồi',
    message: 'Ít nhất một interface mạng chính đã hoạt động trở lại.',
    severity: 'resolved',
    createdAt: observedAt,
  } : {
    title: 'Kết nối mạng chính bị gián đoạn',
    message: `Interface ${primaryInterfaces.map((item) => item.name).join(', ')} không ở trạng thái hoạt động.`,
    severity: 'critical',
    createdAt: observedAt,
  });
  next = transitionCondition(next, 'metrics-connection', 'normal', () => ({
    title: 'Dữ liệu giám sát đã phục hồi',
    message: 'Remotee đã nhận lại dữ liệu tài nguyên hệ thống.',
    severity: 'resolved',
    createdAt: observedAt,
  }));
  return { ...next, updatedAt: observedAt };
}

function reportMetricsError(state: NotificationState, message: string, observedAt: number): NotificationState {
  const next = transitionCondition(state, 'metrics-connection', 'critical', () => ({
    title: 'Mất kết nối dữ liệu giám sát',
    message: message || 'Không thể nhận dữ liệu tài nguyên hệ thống.',
    severity: 'critical',
    createdAt: observedAt,
  }));
  return { ...next, updatedAt: observedAt };
}

function transitionCondition(
  state: NotificationState,
  condition: string,
  nextLevel: NotificationConditionLevel,
  createNotification: (level: NotificationConditionLevel, previous?: NotificationConditionLevel) => Omit<NotificationItem, 'id' | 'condition' | 'type' | 'conversationId' | 'read' | 'pinned'>,
): NotificationState {
  const previous = state.conditions[condition];
  if (previous === nextLevel) return state;
  const next = { ...state, conditions: { ...state.conditions, [condition]: nextLevel } };
  if (nextLevel === 'normal' && previous === undefined) return next;
  const escalation = severityRank(nextLevel) > severityRank(previous);
  const recovery = nextLevel === 'normal' && previous !== undefined && previous !== 'normal';
  if (!escalation && !recovery) return next;
  const item = createNotification(nextLevel, previous);
  return addNotification(next, { ...item, condition, type: 'system', conversationId: 0 });
}

function addNotification(
  state: NotificationState,
  input: Omit<NotificationItem, 'id' | 'read' | 'pinned'> & { id?: string },
): NotificationState {
  const id = input.id || `${input.condition}-${input.createdAt}-${input.severity}`;
  if (state.items.some((item) => item.id === id)) return state;
  const item: NotificationItem = { ...input, id, read: state.open, pinned: false };
  const all = [item, ...state.items];
  const pinned = all.filter((candidate) => candidate.pinned);
  const recent = all.filter((candidate) => !candidate.pinned).slice(0, Math.max(0, notificationMaxItems - pinned.length));
  const items = [...pinned, ...recent].sort((left, right) => right.createdAt - left.createdAt).slice(0, notificationMaxItems);
  return { ...state, items };
}

function metricConditionLevel(value: number, previous: NotificationConditionLevel | undefined, preferences: UiPreferences): NotificationConditionLevel {
  if (value >= preferences.criticalThreshold) return 'critical';
  if (value >= preferences.warningThreshold) return 'warning';
  if (previous === 'critical' && value >= preferences.criticalThreshold - 5) return 'critical';
  if (previous === 'warning' && value >= preferences.warningThreshold - 5) return 'warning';
  return 'normal';
}

function severityRank(level?: NotificationConditionLevel): number {
  return level === 'critical' ? 2 : level === 'warning' ? 1 : 0;
}

function percent(value: unknown): number {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function storageKey(username: string): string {
  return `${notificationStorageKeyPrefix}:${username || 'guest'}`;
}
