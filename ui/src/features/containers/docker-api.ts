import { apiRequest } from '../../lib/api';

export type DockerView = 'stacks' | 'containers' | 'images';
export type StackHealthFilter = 'all' | 'attention' | 'running' | 'stopped' | 'pending';
export type StackAction = 'start' | 'stop' | 'restart' | 'rebuild' | 'pull' | 'redeploy' | 'down';
export type ContainerAction = 'start' | 'stop' | 'restart' | 'remove';

export interface StackSummary {
  id: number;
  managed: boolean;
  key: string;
  name: string;
  description: string;
  descriptionKey?: string;
  version: number;
  currentVersionId?: number;
  deployedVersionId?: number;
  hasPendingVersion?: boolean;
  serviceCount: number;
  detectedServiceCount?: number;
  containerCount: number;
  runningCount: number;
  state: string;
  updatedAt?: string;
  importable?: boolean;
  sourceDirectory?: string;
  configFileCount?: number;
  importError?: string;
}

export interface StackListResponse {
  readOnly: boolean;
  canOperate: boolean;
  composeAvailable: boolean;
  composeError?: string;
  composeErrorKey?: string;
  items: StackSummary[];
  discovered: StackSummary[];
}

export interface StackRuntimeService {
  ID?: string;
  Name?: string;
  Names?: string;
  Service?: string;
  Image?: string;
  Command?: string;
  Project?: string;
  State?: string;
  Health?: string;
  ExitCode?: number;
  Publishers?: unknown[];
  Ports?: string;
  Status?: string;
  [key: string]: unknown;
}

export interface StackVersion {
  id: number;
  number: number;
  note: string;
  createdBy: string;
  createdAt: string;
  current: boolean;
  deployed: boolean;
}

export type StackDeploymentStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface StackDeployment {
  id: number;
  stackId: number;
  versionId: number;
  version: number;
  parentDeploymentId: number;
  attempt: number;
  action: string;
  status: StackDeploymentStatus;
  output: string;
  errorMessage: string;
  actor: string;
  startedAt: string;
  claimedAt: string;
  finishedAt: string;
  cancelRequestedAt: string;
  sourceType: string;
  sourceRevision: string;
  sourceAuthor: string;
  sourceMessage: string;
  durationMs: number;
  cancellable: boolean;
  retryable: boolean;
}

export interface StackDeploymentsResponse {
  items: StackDeployment[];
  limit: number;
}

export interface StackGitSource {
  stackId: number;
  repositoryUrl: string;
  branch: string;
  composePath: string;
  enabled: boolean;
  lastRevision: string;
  lastAuthor: string;
  lastMessage: string;
  lastReceivedAt: string;
}

export interface StackWebhookSubscription {
  id: number;
  stackId: number;
  name: string;
  targetUrl: string;
  secret: string;
  eventPatterns: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StackWebhookDelivery {
  id: number;
  subscriptionId: number;
  subscription: string;
  eventType: string;
  status: string;
  attempts: number;
  responseStatus: number;
  responseBody: string;
  lastError: string;
  createdAt: string;
  deliveredAt: string;
}

export interface StackHealthPolicy {
  stackId: number;
  mode: 'docker' | 'http';
  serviceName: string;
  endpointUrl: string;
  intervalSeconds: number;
  timeoutSeconds: number;
  failureThreshold: number;
  recoveryThreshold: number;
  enabled: boolean;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  lastStatus: string;
  lastError: string;
  lastCheckedAt: string;
  nextCheckAt: string;
}

export interface StackHealthIncident {
  id: number;
  stackId: number;
  status: 'open' | 'resolved';
  cause: string;
  openedAt: string;
  resolvedAt: string;
  lastObservedAt: string;
}

export interface BackupDestination {
  endpoint?: string;
  bucket?: string;
  region?: string;
  prefix?: string;
  accessKey?: string;
  secretKey?: string;
  forcePathStyle?: boolean;
}

export interface StackBackupSchedule {
  id: number;
  stackId: number;
  name: string;
  engine: 'postgres' | 'mysql' | 'mariadb' | 'mongodb';
  serviceName: string;
  networkName: string;
  databaseName: string;
  databaseUser: string;
  passwordSecretName: string;
  databaseHost: string;
  databasePort: number;
  intervalMinutes: number;
  retentionCount: number;
  destinationType: 'local' | 's3';
  destination: BackupDestination;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string;
}

export interface StackBackupRun {
  id: number;
  scheduleId: number;
  stackId: number;
  status: string;
  objectKey: string;
  sizeBytes: number;
  checksumSha256: string;
  output: string;
  errorMessage: string;
  startedAt: string;
  finishedAt: string;
}

export interface StackAutomationDetail {
  stackId: number;
  stackKey: string;
  source: StackGitSource | null;
  webhooks: StackWebhookSubscription[];
  deliveries: StackWebhookDelivery[];
  healthPolicy: StackHealthPolicy | null;
  incidents: StackHealthIncident[];
  backupSchedules: StackBackupSchedule[];
  backupRuns: StackBackupRun[];
}

export interface StackDetail {
  id: number;
  key: string;
  name: string;
  description: string;
  version: number;
  currentVersionId: number;
  deployedVersionId: number;
  hasPendingVersion: boolean;
  composeYaml: string;
  environment: Record<string, string>;
  secrets: Record<string, string>;
  secretNames: string[];
  config: Record<string, unknown>;
  services: StackRuntimeService[];
  note: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  versions: StackVersion[];
  runtimeWarning?: string;
  runtimeWarningKey?: string;
}

export interface StackPayload {
  key?: string;
  name: string;
  description: string;
  composeYaml: string;
  environment: Record<string, string>;
  secrets: Record<string, string>;
  note: string;
  deploy: boolean;
}

export interface DockerMutationResponse {
  ok: boolean;
  message?: string;
  messageKey?: string;
  output?: string;
  warning?: string;
  warnings?: string[];
  id?: number | string;
  key?: string;
  version?: number;
  deployed?: boolean;
  started?: boolean;
  startRequested?: boolean;
  queued?: boolean;
  deploymentId?: number;
  deploymentStatus?: StackDeploymentStatus;
  reused?: boolean;
}

export interface StackLogsResponse {
  logs: string;
  tail: number;
}

export interface DockerPort {
  IP?: string;
  PrivatePort: number;
  PublicPort?: number;
  Type: string;
}

export interface DockerContainer {
  id: string;
  shortId: string;
  name: string;
  image: string;
  state: string;
  status: string;
  created: number;
  ports: DockerPort[];
  stackProject?: string;
  stackService?: string;
}

export interface ContainerListResponse {
  readOnly: boolean;
  canOperate: boolean;
  items: DockerContainer[];
}

export interface ContainerPortInput {
  hostPort: number;
  containerPort: number;
  protocol: 'tcp' | 'udp';
}

export interface CreateContainerPayload {
  name: string;
  image: string;
  command: string;
  environment: string[];
  ports: ContainerPortInput[];
  restartPolicy: 'no' | 'always' | 'unless-stopped' | 'on-failure';
  start: boolean;
}

export interface DockerImage {
  id: string;
  shortId: string;
  created: number;
  size: number;
  containers: number;
  tags?: string[];
}

export interface ImageListResponse {
  readOnly: boolean;
  canOperate: boolean;
  items: DockerImage[];
}

export const dockerApi = {
  stacks: () => apiRequest<StackListResponse>('/api/docker/stacks'),
  stack: (id: number) => apiRequest<StackDetail>(`/api/docker/stacks/${id}`),
  stackDeployments: (id: number, limit = 25) => apiRequest<StackDeploymentsResponse>(`/api/docker/stacks/${id}/deployments?limit=${limit}`),
  stackAutomation: (id: number) => apiRequest<StackAutomationDetail>(`/api/docker/stacks/${id}/automation`),
  saveStackSource: (id: number, payload: { repositoryUrl: string; branch: string; composePath: string; enabled: boolean }) => apiRequest<{ ok: boolean; source: StackGitSource; hookPath: string; webhookSecret: string; message?: string }>(`/api/docker/stacks/${id}/automation/source`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteStackSource: (id: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${id}/automation/source`, { method: 'DELETE' }),
  createStackWebhook: (id: number, payload: { name: string; targetUrl: string; secret?: string; eventPatterns: string[]; enabled: boolean }) => apiRequest<{ ok: boolean; webhook: StackWebhookSubscription; secret?: string }>(`/api/docker/stacks/${id}/automation/webhooks`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackWebhook: (stackId: number, subscriptionId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/automation/webhooks/${subscriptionId}`, { method: 'DELETE' }),
  saveStackHealth: (id: number, payload: Omit<StackHealthPolicy, 'stackId' | 'consecutiveFailures' | 'consecutiveSuccesses' | 'lastStatus' | 'lastError' | 'lastCheckedAt' | 'nextCheckAt'>) => apiRequest<{ ok: boolean; healthPolicy: StackHealthPolicy }>(`/api/docker/stacks/${id}/automation/health`, { method: 'PUT', body: JSON.stringify(payload) }),
  createStackBackup: (id: number, payload: Omit<StackBackupSchedule, 'id' | 'stackId' | 'nextRunAt' | 'lastRunAt'>) => apiRequest<{ ok: boolean; backupSchedule: StackBackupSchedule }>(`/api/docker/stacks/${id}/automation/backups`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackBackup: (stackId: number, scheduleId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}`, { method: 'DELETE' }),
  runStackBackup: (stackId: number, scheduleId: number) => apiRequest<{ ok: boolean; runId: number; status: string }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}/run`, { method: 'POST' }),
  cancelStackDeployment: (stackId: number, deploymentId: number) => apiRequest<{ ok: boolean; deployment: StackDeployment; message?: string }>(`/api/docker/stacks/${stackId}/deployments/${deploymentId}/cancel`, { method: 'POST' }),
  retryStackDeployment: (stackId: number, deploymentId: number) => apiRequest<DockerMutationResponse>(`/api/docker/stacks/${stackId}/deployments/${deploymentId}/retry`, { method: 'POST' }),
  stackLogs: (id: number, tail: number) => apiRequest<StackLogsResponse>(`/api/docker/stacks/${id}/logs?tail=${tail}`),
  createStack: (payload: StackPayload) => apiRequest<DockerMutationResponse>('/api/docker/stacks', { method: 'POST', body: JSON.stringify(payload) }),
  updateStack: (id: number, payload: StackPayload) => apiRequest<DockerMutationResponse>(`/api/docker/stacks/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  importStack: (key: string) => apiRequest<DockerMutationResponse>('/api/docker/stacks/import', { method: 'POST', body: JSON.stringify({ key }) }),
  stackAction: (id: number, action: StackAction) => apiRequest<DockerMutationResponse>(`/api/docker/stacks/${id}/actions/${action}`, { method: 'POST' }),
  rollbackStack: (stackId: number, versionId: number) => apiRequest<DockerMutationResponse>(`/api/docker/stacks/${stackId}/versions/${versionId}/rollback`, { method: 'POST', body: JSON.stringify({ deploy: true }) }),
  deleteStack: (id: number) => apiRequest<DockerMutationResponse>(`/api/docker/stacks/${id}`, { method: 'DELETE' }),
  containers: () => apiRequest<ContainerListResponse>('/api/docker/containers'),
  createContainer: (payload: CreateContainerPayload) => apiRequest<DockerMutationResponse>('/api/docker/containers', { method: 'POST', body: JSON.stringify(payload) }),
  containerAction: (id: string, action: ContainerAction) => apiRequest<DockerMutationResponse>(`/api/docker/containers/${encodeURIComponent(id)}/${action}`, { method: 'POST' }),
  images: () => apiRequest<ImageListResponse>('/api/docker/images'),
  pullImage: (reference: string) => apiRequest<DockerMutationResponse>('/api/docker/images/pull', { method: 'POST', body: JSON.stringify({ reference }) }),
  tagImage: (id: string, repository: string, tag: string) => apiRequest<DockerMutationResponse>(`/api/docker/images/${encodeURIComponent(id)}/tag`, { method: 'POST', body: JSON.stringify({ repository, tag }) }),
  removeImage: (id: string) => apiRequest<DockerMutationResponse>(`/api/docker/images/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
