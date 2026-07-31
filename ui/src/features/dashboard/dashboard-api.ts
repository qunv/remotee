import { apiRequest } from '../../lib/api';

export interface DockerDashboard {
  readOnly: boolean;
  available: boolean;
  message?: string;
  messageKey?: string;
  containers?: number;
  running?: number;
  stopped?: number;
  images?: number;
  cpuCount?: number;
  memoryBytes?: number;
  serverVersion?: string;
  operatingSystem?: string;
  rootDir?: string;
}

export interface DashboardResponse {
  docker: DockerDashboard;
}

export interface SystemCPU {
  cores: number;
  load1: number;
  load5: number;
  load15: number;
  usagePercent: number;
}

export interface SystemMemory {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usagePercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsagePercent: number;
}

export interface SystemDisk {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usagePercent: number;
  loadPercent: number;
  readBytesPerSecond: number;
  writeBytesPerSecond: number;
  devices: number;
}

export interface NetworkInterfaceSnapshot {
  name: string;
  state: string;
  primary: boolean;
  receivedBytes: number;
  transmittedBytes: number;
  receivedBytesPerSecond: number;
  transmittedBytesPerSecond: number;
}

export interface SystemNetwork {
  receivedBytesPerSecond: number;
  transmittedBytesPerSecond: number;
  receivedBytes: number;
  transmittedBytes: number;
  receivedPackets: number;
  transmittedPackets: number;
  interfaces: NetworkInterfaceSnapshot[];
}

export interface SystemMetricsSnapshot {
  available: boolean;
  sampledAt: number;
  uptimeSeconds: number;
  cpu: SystemCPU;
  memory: SystemMemory;
  disk: SystemDisk;
  network: SystemNetwork;
}

export interface MetricHistoryItem {
  sampledAt: number;
  cpu: number;
  memory: number;
  disk: number;
  receivedRate: number;
  transmittedRate: number;
}

export interface MetricHistoryResponse {
  windowSeconds: number;
  items: MetricHistoryItem[];
}

export interface DashboardPreferences {
  version: number;
  language: string;
  themeMode: string;
  accent: string;
  density: string;
  fontSize: string;
  reduceMotion: boolean;
  showContacts: boolean;
  dashboardRefreshSeconds: number;
  healthRefreshSeconds: number;
  warningThreshold: number;
  criticalThreshold: number;
}

export interface SettingsResponse {
  hasUserPreferences: boolean;
  preferences: DashboardPreferences;
}

export interface StackSummary {
  id: number;
  managed: boolean;
  key: string;
  name: string;
  description: string;
  version: number;
  currentVersionId?: number;
  deployedVersionId?: number;
  hasPendingVersion?: boolean;
  serviceCount: number;
  detectedServiceCount?: number;
  containerCount: number;
  runningCount: number;
  state: 'running' | 'partial' | 'stopped' | 'not-created' | string;
  updatedAt?: string;
}

export interface StacksResponse {
  readOnly: boolean;
  canOperate: boolean;
  composeAvailable: boolean;
  composeError?: string;
  items: StackSummary[];
  discovered: StackSummary[];
}

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  details?: unknown;
  createdAt: string;
}

export interface AuditResponse {
  items: AuditEvent[];
}

export interface OperationsSnapshot {
  build: {
    version: string;
    commit: string;
    buildTime: string;
    dirty: boolean;
    goVersion: string;
  };
  process: {
    startedAt: string;
    uptimeSeconds: number;
    requestsTotal: number;
    requestsInFlight: number;
    responseBytesTotal: number;
    requestDurationSeconds: number;
    responsesByStatusClass: Record<string, number>;
    goroutines: number;
    heapAllocBytes: number;
    heapObjects: number;
    processResidentSetBytes: number;
  };
  database: {
    maxConnections: number;
    totalConnections: number;
    acquiredConnections: number;
    idleConnections: number;
    constructingConnections: number;
    acquireCount: number;
    emptyAcquireCount: number;
    canceledAcquireCount: number;
    newConnectionsCount: number;
  };
}

export const dashboardApi = {
  overview: () => apiRequest<DashboardResponse>('/api/dashboard'),
  metrics: () => apiRequest<SystemMetricsSnapshot>('/api/system/metrics'),
  metricHistory: () => apiRequest<MetricHistoryResponse>('/api/system/metrics/history'),
  settings: () => apiRequest<SettingsResponse>('/api/settings'),
  stacks: () => apiRequest<StacksResponse>('/api/docker/stacks'),
  audit: () => apiRequest<AuditResponse>('/api/audit'),
  operations: () => apiRequest<OperationsSnapshot>('/api/system/operations'),
};
