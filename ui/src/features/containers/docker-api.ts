import { apiRequest } from '../../lib/api';

export type DockerView = 'stacks' | 'containers' | 'images';
export type StackHealthFilter = 'all' | 'attention' | 'running' | 'stopped' | 'pending';
export type StackAction = 'start' | 'stop' | 'restart' | 'rebuild' | 'pull' | 'redeploy' | 'down';
export type ContainerAction = 'start' | 'stop' | 'restart' | 'remove';

export type ProjectRole = 'admin' | 'operator' | 'viewer';

export interface ManagedProject {
  id: number;
  key: string;
  name: string;
  description: string;
  maxEnvironments: number;
  maxResources: number;
  maxPreviews: number;
  role: ProjectRole;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedEnvironment {
  id: number;
  projectId: number;
  projectKey: string;
  key: string;
  name: string;
  kind: 'production' | 'staging' | 'custom' | 'preview';
  namingPrefix: string;
  maxResources: number;
  resourceCount: number;
  ephemeral: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedServer {
  id: number;
  key: string;
  name: string;
  type: 'local' | 'agent';
  endpoint?: string;
  agentToken?: string;
  enabled: boolean;
  concurrencyLimit: number;
  timeoutSeconds: number;
  healthStatus: 'unknown' | 'healthy' | 'unhealthy' | 'disabled';
  healthMessage: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DockerScaleDetail {
  projects: ManagedProject[];
  environments: ManagedEnvironment[];
  servers: ManagedServer[];
  canManageServers: boolean;
  canCreateProject: boolean;
}

export interface StackScope {
  projectId: number;
  projectKey: string;
  projectName: string;
  environmentId: number;
  environmentKey: string;
  environmentName: string;
  environmentKind: ManagedEnvironment['kind'];
  serverId: number;
  serverKey: string;
  serverName: string;
  serverType: ManagedServer['type'];
  role: ProjectRole;
}

export interface StackPreviewPolicy {
  stackId: number;
  enabled: boolean;
  provider: 'generic' | 'github' | 'gitlab';
  domainSuffix: string;
  serviceName: string;
  targetPort: number;
  publishedPortEnv: string;
  ttlMinutes: number;
  maxPreviews: number;
  allowForks: boolean;
  secretPolicy: 'none' | 'inherit';
  callbackUrl: string;
  callbackSecret?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StackPreviewEnvironment {
  id: number;
  baseStackId: number;
  stackId: number;
  environmentId: number;
  externalId: string;
  environmentKey: string;
  revision: string;
  sourceNamespace: string;
  forked: boolean;
  domain: string;
  publishedPort: number;
  status: string;
  lastError: string;
  callbackStatus: string;
  expiresAt: string;
  closedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StackPreviewDetail {
  policy: StackPreviewPolicy | null;
  items: StackPreviewEnvironment[];
}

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
  projectId?: number;
  projectKey?: string;
  projectName?: string;
  environmentId?: number;
  environmentKey?: string;
  environmentName?: string;
  serverId?: number;
  serverKey?: string;
  serverName?: string;
  scopeRole?: ProjectRole;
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
  gitProfileId: number;
  registryProfileId: number;
  repositoryUrl: string;
  branch: string;
  composePath: string;
  enabled: boolean;
  buildEnabled: boolean;
  dockerfilePath: string;
  buildContext: string;
  buildService: string;
  imageRepository: string;
  registryUsername: string;
  registryPassword: string;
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
  storageProfileId: number;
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

export interface StackRestoreRun {
  id: number;
  backupRunId: number;
  scheduleId: number;
  stackId: number;
  mode: 'restore' | 'drill';
  targetDatabaseName: string;
  status: string;
  expectedChecksumSha256: string;
  actualChecksumSha256: string;
  output: string;
  errorMessage: string;
  requestedBy: number;
  startedAt: string;
  finishedAt: string;
}

export interface StackRestoreDrillPolicy {
  id: number;
  scheduleId: number;
  stackId: number;
  intervalMinutes: number;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogTemplate {
  slug: string;
  name: string;
  category: string;
  description: string;
  version: string;
  environment: Record<string, string>;
  secretNames: string[];
}

export interface StackCatalogPin { slug: string; version: string }

export interface StackScheduledTask {
  id: number;
  stackId: number;
  name: string;
  serviceName: string;
  command: string[];
  cronExpression: string;
  timezone: string;
  timeoutSeconds: number;
  enabled: boolean;
  nextRunAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StackScheduledTaskRun {
  id: number;
  taskId: number;
  stackId: number;
  status: StackDeploymentStatus;
  containerId: string;
  exitCode: number;
  output: string;
  errorMessage: string;
  startedAt: string;
  cancelRequestedAt: string;
  finishedAt: string;
}

export interface StackSourceBuildRun {
  id: number;
  stackId: number;
  revision: string;
  status: StackDeploymentStatus;
  imageReference: string;
  imageDigest: string;
  output: string;
  errorMessage: string;
  startedAt: string;
  finishedAt: string;
}

export interface StackRoute {
  id: number;
  stackId: number;
  domain: string;
  serviceName: string;
  targetPort: number;
  tlsMode: 'off' | 'auto' | 'internal';
  enabled: boolean;
  status: string;
  certificateStatus: string;
  lastError: string;
  createdAt: string;
  updatedAt: string;
}

export interface EdgeProxyState {
  httpPort: number;
  httpsPort: number;
  configRevision: string;
  appliedRevision: string;
  status: string;
  lastError: string;
  updatedAt: string;
}

export interface StackDeveloperDetail {
  tasks: StackScheduledTask[];
  taskRuns: StackScheduledTaskRun[];
  builds: StackSourceBuildRun[];
  routes: StackRoute[];
  edgeProxy: EdgeProxyState;
}

export interface EdgeProxyPreview {
  httpPort: number;
  httpsPort: number;
  caddyfile: string;
  composeYaml: string;
  revision: string;
  routeCount: number;
  state: EdgeProxyState;
  ok?: boolean;
  status?: string;
}

export type IntegrationProfileKind = 'github' | 'gitlab' | 'registry' | 's3' | 'slack' | 'telegram' | 'smtp';
export interface IntegrationProfile {
  id: number;
  project: { id: number; key: string; name: string };
  key: string;
  name: string;
  kind: IntegrationProfileKind;
  config: Record<string, unknown>;
  configured: boolean;
  enabled: boolean;
  connectionStatus: string;
  lastError: string;
  createdAt: string;
  updatedAt: string;
}
export interface ExternalEnvelope<T> { apiVersion: 'v1'; data: T }

export interface StackNotificationRoute {
  id: number;
  projectId: number;
  stackId: number;
  profileId: number;
  profileName: string;
  provider: 'slack' | 'telegram' | 'smtp';
  name: string;
  eventPatterns: string[];
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StackNotificationDelivery {
  id: number;
  routeId: number;
  routeName: string;
  profileId: number;
  profileName: string;
  provider: 'slack' | 'telegram' | 'smtp';
  eventType: string;
  status: 'pending' | 'sending' | 'succeeded' | 'failed' | 'dead' | 'suppressed';
  severity: 'info' | 'warning' | 'critical';
  attempts: number;
  availableAt: string;
  suppressedReason: string;
  responseStatus: number;
  responseBody: string;
  providerMessageId: string;
  lastError: string;
  occurredAt: string;
  createdAt: string;
  deliveredAt: string;
}

export interface StackNotificationSummary {
  pending: number;
  sending: number;
  succeeded: number;
  failed: number;
  dead: number;
  suppressed: number;
  lastSucceededAt: string;
  lastFailedAt: string;
}

export interface StackAutomationDetail {
  stackId: number;
  stackKey: string;
  source: StackGitSource | null;
  webhooks: StackWebhookSubscription[];
  deliveries: StackWebhookDelivery[];
  notificationRoutes: StackNotificationRoute[];
  notificationDeliveries: StackNotificationDelivery[];
  notificationSummary: StackNotificationSummary;
  healthPolicy: StackHealthPolicy | null;
  incidents: StackHealthIncident[];
  backupSchedules: StackBackupSchedule[];
  backupRuns: StackBackupRun[];
  restoreRuns: StackRestoreRun[];
  restoreDrillPolicies: StackRestoreDrillPolicy[];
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
  catalog: StackCatalogPin | null;
  scope: StackScope;
  runtimeWarning?: string;
  runtimeWarningKey?: string;
}

export interface StackPayload {
  projectId?: number;
  environmentId?: number;
  serverId?: number;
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
  scale: () => apiRequest<DockerScaleDetail>('/api/docker/scale'),
  createProject: (payload: { key: string; name: string; description: string; maxEnvironments: number; maxResources: number; maxPreviews: number }) => apiRequest<{ ok: boolean; project: ManagedProject }>('/api/docker/projects', { method: 'POST', body: JSON.stringify(payload) }),
  createEnvironment: (projectId: number, payload: { key: string; name: string; kind: Exclude<ManagedEnvironment['kind'], 'preview'>; namingPrefix: string; maxResources: number }) => apiRequest<{ ok: boolean; environment: ManagedEnvironment }>(`/api/docker/projects/${projectId}/environments`, { method: 'POST', body: JSON.stringify(payload) }),
  projectMembers: (projectId: number) => apiRequest<{ items: Array<{ projectId: number; userId: number; username: string; displayName: string; role: ProjectRole; grantedAt: string }> }>(`/api/docker/projects/${projectId}/members`),
  saveProjectMember: (projectId: number, payload: { userId: number; role: ProjectRole }) => apiRequest<{ ok: boolean }>(`/api/docker/projects/${projectId}/members`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProjectMember: (projectId: number, userId: number) => apiRequest<{ ok: boolean }>(`/api/docker/projects/${projectId}/members/${userId}`, { method: 'DELETE' }),
  createServer: (payload: { key: string; name: string; endpoint: string; agentToken: string; enabled: boolean; concurrencyLimit: number; timeoutSeconds: number }) => apiRequest<{ ok: boolean; server: ManagedServer }>('/api/docker/servers', { method: 'POST', body: JSON.stringify(payload) }),
  updateServer: (serverId: number, payload: { key?: string; name: string; endpoint: string; agentToken: string; enabled: boolean; concurrencyLimit: number; timeoutSeconds: number }) => apiRequest<{ ok: boolean; server: ManagedServer }>(`/api/docker/servers/${serverId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteServer: (serverId: number) => apiRequest<{ ok: boolean }>(`/api/docker/servers/${serverId}`, { method: 'DELETE' }),
  stacks: () => apiRequest<StackListResponse>('/api/docker/stacks'),
  stack: (id: number) => apiRequest<StackDetail>(`/api/docker/stacks/${id}`),
  stackDeployments: (id: number, limit = 25) => apiRequest<StackDeploymentsResponse>(`/api/docker/stacks/${id}/deployments?limit=${limit}`),
  catalog: () => apiRequest<{ items: CatalogTemplate[]; version: number }>('/api/docker/catalog'),
  installCatalog: (template: string, payload: { key: string; name: string; description: string; environment: Record<string, string>; deploy: boolean }) => apiRequest<DockerMutationResponse & { generatedSecrets: Record<string, string>; template: CatalogTemplate }>(`/api/docker/catalog/${encodeURIComponent(template)}/install`, { method: 'POST', body: JSON.stringify(payload) }),
  upgradeCatalog: (stackId: number, template: string, deploy = true) => apiRequest<DockerMutationResponse & { generatedSecrets: Record<string, string>; template: CatalogTemplate }>(`/api/docker/stacks/${stackId}/catalog/${encodeURIComponent(template)}/upgrade`, { method: 'POST', body: JSON.stringify({ deploy }) }),
  stackPreviews: (id: number) => apiRequest<StackPreviewDetail>(`/api/docker/stacks/${id}/previews`),
  saveStackPreviewPolicy: (id: number, payload: { enabled: boolean; provider: StackPreviewPolicy['provider']; domainSuffix: string; serviceName: string; targetPort: number; publishedPortEnv: string; ttlMinutes: number; maxPreviews: number; allowForks: boolean; secretPolicy: StackPreviewPolicy['secretPolicy']; callbackUrl: string; callbackSecret?: string }) => apiRequest<{ ok: boolean; policy: StackPreviewPolicy; hookPath: string; webhookSecret: string; callbackSecret?: string }>(`/api/docker/stacks/${id}/previews/policy`, { method: 'PUT', body: JSON.stringify(payload) }),
  createTerminalCapability: (id: number, payload: { serviceName: string; command: string[] }) => apiRequest<{ ok: boolean; token: string; websocketPath: string; expiresAt: string; serviceName: string }>(`/api/docker/stacks/${id}/terminal-capabilities`, { method: 'POST', body: JSON.stringify(payload) }),
  stackAutomation: (id: number) => apiRequest<StackAutomationDetail>(`/api/docker/stacks/${id}/automation`),
  externalIntegrations: (projectKey: string) => apiRequest<ExternalEnvelope<{ items: IntegrationProfile[]; count: number }>>(`/api/v1/projects/${encodeURIComponent(projectKey)}/integrations`),
  saveStackSource: (id: number, payload: { gitProfileId: number; registryProfileId: number; repositoryUrl: string; branch: string; composePath: string; enabled: boolean; buildEnabled: boolean; dockerfilePath: string; buildContext: string; buildService: string; imageRepository: string; registryUsername: string; registryPassword: string }) => apiRequest<{ ok: boolean; source: StackGitSource; hookPath: string; webhookSecret: string; message?: string }>(`/api/docker/stacks/${id}/automation/source`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteStackSource: (id: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${id}/automation/source`, { method: 'DELETE' }),
  createStackWebhook: (id: number, payload: { name: string; targetUrl: string; secret?: string; eventPatterns: string[]; enabled: boolean }) => apiRequest<{ ok: boolean; webhook: StackWebhookSubscription; secret?: string }>(`/api/docker/stacks/${id}/automation/webhooks`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackWebhook: (stackId: number, subscriptionId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/automation/webhooks/${subscriptionId}`, { method: 'DELETE' }),
  createStackNotificationRoute: (stackId: number, payload: { profileId: number; name: string; eventPatterns: string[]; config: Record<string, unknown>; enabled: boolean }) => apiRequest<{ ok: boolean; notificationRoute: StackNotificationRoute }>(`/api/docker/stacks/${stackId}/automation/notifications`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackNotificationRoute: (stackId: number, routeId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/automation/notifications/${routeId}`, { method: 'DELETE' }),
  testStackNotificationRoute: (stackId: number, routeId: number) => apiRequest<{ ok: boolean; eventId: number; status: string }>(`/api/docker/stacks/${stackId}/automation/notifications/${routeId}/test`, { method: 'POST' }),
  retryStackNotificationDelivery: (stackId: number, deliveryId: number) => apiRequest<{ ok: boolean; deliveryId: number; status: string }>(`/api/docker/stacks/${stackId}/automation/notifications/deliveries/${deliveryId}/retry`, { method: 'POST' }),
  saveStackHealth: (id: number, payload: Omit<StackHealthPolicy, 'stackId' | 'consecutiveFailures' | 'consecutiveSuccesses' | 'lastStatus' | 'lastError' | 'lastCheckedAt' | 'nextCheckAt'>) => apiRequest<{ ok: boolean; healthPolicy: StackHealthPolicy }>(`/api/docker/stacks/${id}/automation/health`, { method: 'PUT', body: JSON.stringify(payload) }),
  createStackBackup: (id: number, payload: Omit<StackBackupSchedule, 'id' | 'stackId' | 'nextRunAt' | 'lastRunAt'>) => apiRequest<{ ok: boolean; backupSchedule: StackBackupSchedule }>(`/api/docker/stacks/${id}/automation/backups`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackBackup: (stackId: number, scheduleId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}`, { method: 'DELETE' }),
  runStackBackup: (stackId: number, scheduleId: number) => apiRequest<{ ok: boolean; runId: number; status: string }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}/run`, { method: 'POST' }),
  restoreStackBackup: (stackId: number, scheduleId: number, runId: number, confirmation: string) => apiRequest<{ ok: boolean; restoreRunId: number; status: string; targetDatabaseName: string }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}/runs/${runId}/restore`, { method: 'POST', body: JSON.stringify({ confirmation }) }),
  drillStackBackup: (stackId: number, scheduleId: number, runId: number) => apiRequest<{ ok: boolean; restoreRunId: number; status: string; targetDatabaseName: string; mode: 'drill' }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}/runs/${runId}/drill`, { method: 'POST' }),
  saveStackRestoreDrillPolicy: (stackId: number, scheduleId: number, payload: { intervalMinutes: number; enabled: boolean }) => apiRequest<{ ok: boolean; restoreDrillPolicy: StackRestoreDrillPolicy }>(`/api/docker/stacks/${stackId}/automation/backups/${scheduleId}/drill-policy`, { method: 'PUT', body: JSON.stringify(payload) }),
  stackDeveloper: (id: number) => apiRequest<StackDeveloperDetail>(`/api/docker/stacks/${id}/developer`),
  createStackTask: (stackId: number, payload: { name: string; serviceName: string; command: string[]; cronExpression: string; timezone: string; timeoutSeconds: number; enabled: boolean }) => apiRequest<{ ok: boolean; task: StackScheduledTask }>(`/api/docker/stacks/${stackId}/developer/tasks`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackTask: (stackId: number, taskId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/developer/tasks/${taskId}`, { method: 'DELETE' }),
  runStackTask: (stackId: number, taskId: number) => apiRequest<{ ok: boolean; run: StackScheduledTaskRun }>(`/api/docker/stacks/${stackId}/developer/tasks/${taskId}/run`, { method: 'POST' }),
  cancelStackTaskRun: (stackId: number, runId: number) => apiRequest<{ ok: boolean; run: StackScheduledTaskRun }>(`/api/docker/stacks/${stackId}/developer/task-runs/${runId}/cancel`, { method: 'POST' }),
  triggerStackBuild: (stackId: number, revision = '') => apiRequest<{ ok: boolean; build: StackSourceBuildRun }>(`/api/docker/stacks/${stackId}/developer/builds`, { method: 'POST', body: JSON.stringify({ revision }) }),
  createStackRoute: (stackId: number, payload: { domain: string; serviceName: string; targetPort: number; tlsMode: StackRoute['tlsMode']; enabled: boolean }) => apiRequest<{ ok: boolean; route: StackRoute }>(`/api/docker/stacks/${stackId}/developer/routes`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteStackRoute: (stackId: number, routeId: number) => apiRequest<{ ok: boolean }>(`/api/docker/stacks/${stackId}/developer/routes/${routeId}`, { method: 'DELETE' }),
  previewEdgeProxy: (payload: { httpPort: number; httpsPort: number }) => apiRequest<EdgeProxyPreview>('/api/docker/edge/preview', { method: 'POST', body: JSON.stringify(payload) }),
  applyEdgeProxy: (payload: { httpPort: number; httpsPort: number }) => apiRequest<EdgeProxyPreview>('/api/docker/edge/apply', { method: 'POST', body: JSON.stringify(payload) }),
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
