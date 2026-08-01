import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Boxes, CloudCog, FileCode2, GitCompareArrows, Network, Pencil, RefreshCw, Rocket, ScrollText, Sparkles, Trash2, Wrench, X } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { StatePill } from './ContainerWorkspace';
import { dockerApi, type StackAction, type StackDeployment, type StackDetail, type StackListResponse, type StackRuntimeService } from './docker-api';
import { confirmAction, formatDate, toast } from './docker-ui';
import { StackDeploymentsPane } from './StackDeploymentsPane';
import { StackAutomationPane } from './StackAutomationPane';
import { StackDeveloperPane } from './StackDeveloperPane';
import { StackScalePane } from './StackScalePane';

type DetailTab = 'overview' | 'deployments' | 'automation' | 'developer' | 'scale' | 'logs' | 'topology' | 'config' | 'versions';

interface Props {
  id: number | null;
  user: RemoteeUser;
  permissions?: StackListResponse;
  onClose: () => void;
  onEdit: (id: number) => void;
  onDeleted: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function StackDetailModal({ id, user, permissions, onClose, onEdit, onDeleted, onRefresh }: Props) {
  const { tx } = useStandaloneI18n();
  const [tab, setTab] = useState<DetailTab>('overview');
  const [tail, setTail] = useState(400);
  const detailQuery = useQuery({
    queryKey: ['docker', 'stack', id],
    queryFn: () => dockerApi.stack(id!),
    enabled: Boolean(id),
  });
  useEffect(() => {
    setTab('overview');
    setTail(400);
  }, [id]);
  const logsQuery = useQuery({
    queryKey: ['docker', 'stack', id, 'logs', tail],
    queryFn: () => dockerApi.stackLogs(id!, tail),
    enabled: Boolean(id && tab === 'logs'),
  });
  const deploymentsQuery = useQuery({
    queryKey: ['docker', 'stack', id, 'deployments'],
    queryFn: () => dockerApi.stackDeployments(id!),
    enabled: Boolean(id && tab === 'deployments'),
    refetchInterval: tab === 'deployments' ? 3_000 : false,
  });
  const scopedOperator = detailQuery.data?.scope.role === 'admin' || detailQuery.data?.scope.role === 'operator';
  const canOperate = Boolean(scopedOperator && !permissions?.readOnly && permissions?.composeAvailable);
  const actionMutation = useMutation({
    mutationFn: ({ action }: { action: StackAction }) => dockerApi.stackAction(id!, action),
    onSuccess: async (result) => {
      toast(result.message || tx('stack.actionComplete', 'Docker Compose đã hoàn tất thao tác.', 'Docker Compose completed the operation.'), 'success');
      await Promise.all([detailQuery.refetch(), deploymentsQuery.refetch(), onRefresh()]);
    },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.stackActionFailed', 'Không thể thao tác stack.', 'Unable to operate the stack.')),
  });
  const rollbackMutation = useMutation({
    mutationFn: (versionId: number) => dockerApi.rollbackStack(id!, versionId),
    onSuccess: async (result) => { toast(result.message || tx('docker.stackRolledBack', 'Đã rollback stack.', 'Stack rolled back.'), 'success'); await Promise.all([detailQuery.refetch(), deploymentsQuery.refetch(), onRefresh()]); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.rollbackFailed', 'Không thể rollback stack.', 'Unable to roll back the stack.')),
  });
  const cancelDeploymentMutation = useMutation({
    mutationFn: (deploymentId: number) => dockerApi.cancelStackDeployment(id!, deploymentId),
    onSuccess: async (result) => { toast(result.message || tx('docker.deploymentCancelRequested', 'Đã yêu cầu huỷ deployment.', 'Deployment cancellation requested.'), 'warning'); await deploymentsQuery.refetch(); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.deploymentCancelFailed', 'Không thể huỷ deployment.', 'Unable to cancel deployment.')),
  });
  const retryDeploymentMutation = useMutation({
    mutationFn: (deploymentId: number) => dockerApi.retryStackDeployment(id!, deploymentId),
    onSuccess: async (result) => { toast(result.message || tx('docker.deploymentQueued', 'Đã đưa deployment vào hàng đợi.', 'Deployment queued.'), 'success'); await deploymentsQuery.refetch(); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.deploymentRetryFailed', 'Không thể thử lại deployment.', 'Unable to retry deployment.')),
  });
  const deleteMutation = useMutation({
    mutationFn: () => dockerApi.deleteStack(id!),
    onSuccess: async (result) => { toast(result.message || tx('stack.deleted', 'Đã gỡ stack.', 'Stack removed.'), 'success'); await onDeleted(); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.deleteStackFailed', 'Không thể xoá stack.', 'Unable to delete the stack.')),
  });

  if (!id) return null;
  const detail = detailQuery.data;
  const operate = async (action: StackAction) => {
    const name = detail?.name || `stack #${id}`;
    const confirmations: Partial<Record<StackAction, { message: string; detail?: string; tone: 'warning' | 'danger' }>> = {
      stop: { message: tx('docker.confirmStopStack', 'Dừng toàn bộ dịch vụ của “{{name}}”?', 'Stop all services in “{{name}}”?', { name }), tone: 'warning' },
      down: { message: tx('docker.confirmDownStack', 'Gỡ toàn bộ stack “{{name}}”?', 'Take down the entire stack “{{name}}”?', { name }), detail: tx('docker.downStackDetail', 'Container và network sẽ được dừng và gỡ.', 'The stack containers and networks will be stopped and removed.'), tone: 'danger' },
      rebuild: { message: tx('docker.confirmRebuildStack', 'Rebuild và tạo lại “{{name}}”?', 'Rebuild and recreate “{{name}}”?', { name }), tone: 'warning' },
      redeploy: { message: tx('docker.confirmRedeployStack', 'Tải image mới và redeploy toàn bộ “{{name}}”?', 'Pull new images and redeploy all of “{{name}}”?', { name }), tone: 'warning' },
    };
    const options = confirmations[action];
    if (options && !await confirmAction({ title: tx('docker.confirmOperation', 'Xác nhận thao tác Docker', 'Confirm Docker operation'), message: options.message, detail: options.detail, confirmText: actionLabel(action, tx), tone: options.tone })) return;
    actionMutation.mutate({ action });
  };
  const rollback = async (versionId: number) => {
    if (!await confirmAction({ title: tx('docker.rollbackVersionTitle', 'Rollback phiên bản', 'Roll back version'), message: tx('docker.rollbackVersionMessage', 'Rollback về phiên bản này và deploy ngay?', 'Roll back to this version and deploy it now?'), detail: tx('docker.rollbackVersionDetail', 'Phiên bản hiện tại vẫn được giữ trong lịch sử.', 'The current version remains in history.'), confirmText: tx('docker.rollbackDeploy', 'Rollback và deploy', 'Roll back and deploy'), tone: 'warning' })) return;
    rollbackMutation.mutate(versionId);
  };
  const cancelDeployment = async (deployment: StackDeployment) => {
    if (!await confirmAction({ title: tx('docker.cancelDeploymentTitle', 'Huỷ deployment', 'Cancel deployment'), message: tx('docker.cancelDeploymentMessage', 'Huỷ deployment #{{id}}?', 'Cancel deployment #{{id}}?', { id: deployment.id }), detail: tx('docker.cancelDeploymentDetail', 'Compose command đang chạy sẽ nhận tín hiệu huỷ; container đã tạo trước đó có thể vẫn tồn tại.', 'The running Compose command will be cancelled; containers created before cancellation may remain.'), confirmText: tx('common.cancel', 'Huỷ', 'Cancel'), tone: 'warning' })) return;
    cancelDeploymentMutation.mutate(deployment.id);
  };
  const retryDeployment = async (deployment: StackDeployment) => {
    if (!await confirmAction({ title: tx('docker.retryDeploymentTitle', 'Thử lại deployment', 'Retry deployment'), message: tx('docker.retryDeploymentMessage', 'Tạo một lần thử mới cho deployment #{{id}}?', 'Create a new attempt for deployment #{{id}}?', { id: deployment.id }), detail: tx('docker.retryDeploymentDetail', 'Remotee giữ nguyên bản ghi lỗi và tạo deployment mới cho cùng phiên bản.', 'Remotee keeps the failed record and creates a new deployment for the same version.'), confirmText: tx('common.retry', 'Thử lại', 'Retry'), tone: 'warning' })) return;
    retryDeploymentMutation.mutate(deployment.id);
  };
  const remove = async () => {
    if (!await confirmAction({ title: tx('docker.deleteStackTitle', 'Xoá Docker stack', 'Delete Docker stack'), message: tx('docker.deleteStackMessage', 'Bạn có chắc muốn xoá stack “{{name}}”?', 'Delete stack “{{name}}”?', { name: detail?.name || id }), detail: tx('docker.deleteStackDetail', 'Container và network sẽ được gỡ. Named volume được giữ lại để tránh mất dữ liệu.', 'Containers and networks will be removed. Named volumes are retained to prevent data loss.'), confirmText: tx('docker.deleteStack', 'Xoá stack', 'Delete stack'), tone: 'danger' })) return;
    deleteMutation.mutate();
  };

  return <div className="modal-backdrop react-modal-backdrop react-stack-detail-backdrop" role="presentation"><div id="stack-detail-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="stack-detail-title"><div className="modal-card stack-detail-card"><header className="stack-detail-header"><div className="stack-detail-title-row"><span className="stack-detail-icon"><Boxes /></span><div><p className="eyebrow">{tx('docker.composeApplication', 'ỨNG DỤNG COMPOSE', 'COMPOSE APPLICATION')}</p><h3 id="stack-detail-title">{detail?.name || tx('docker.dockerStack', 'Docker stack', 'Docker stack')}</h3><p id="stack-detail-subtitle" className="muted">{detail ? tx('docker.stackVersionSummary', '{{key}} · phiên bản v{{version}}{{pending}}', '{{key}} · version v{{version}}{{pending}}', { key: detail.key, version: detail.version, pending: detail.hasPendingVersion ? tx('docker.pendingCurrentVersion', ' · phiên bản hiện tại chưa deploy', ' · current version not deployed') : '' }) : tx('docker.loadingStackConfig', 'Đang tải cấu hình…', 'Loading configuration…')}</p></div></div><button type="button" className="icon-button" onClick={onClose} aria-label={tx('common.close', 'Đóng', 'Close')}><X /></button></header>
    {detailQuery.isPending ? <div id="stack-detail-loading" className="stack-detail-loading"><span className="upload-spinner" /><strong>{tx('docker.loadingApplication', 'Đang tải ứng dụng…', 'Loading application…')}</strong></div> : null}
    {detailQuery.error ? <div className="notice react-stack-detail-error">{detailQuery.error instanceof Error ? detailQuery.error.message : tx('docker.stackLoadFailed', 'Không thể tải stack.', 'Unable to load the stack.')}<button className="button button-secondary button-small" type="button" onClick={() => void detailQuery.refetch()}>{tx('common.retry', 'Thử lại', 'Retry')}</button></div> : null}
    {detail ? <div id="stack-detail-content"><div id="stack-detail-actions" className="stack-detail-actions">{canOperate ? <StackActions detail={detail} busy={actionMutation.isPending} onAction={(action) => void operate(action)} onLogs={() => setTab('logs')} onEdit={() => onEdit(detail.id)} /> : <span className="muted">{tx('docker.viewOnlyApplication', 'Tài khoản hiện tại chỉ có quyền xem ứng dụng.', 'The current account can only view the application.')}</span>}</div><nav className="stack-detail-tabs" aria-label={tx('docker.stackDetails', 'Chi tiết stack', 'Stack details')}>{([['overview', <Boxes />, tx('docker.overview', 'Tổng quan', 'Overview')], ['deployments', <Rocket />, tx('docker.deployments', 'Triển khai', 'Deployments')], ['automation', <Sparkles />, tx('docker.automation', 'Automation', 'Automation')], ['developer', <Wrench />, tx('docker.developer', 'Developer', 'Developer')], ['scale', <CloudCog />, tx('docker.scale', 'Scale', 'Scale')], ['logs', <ScrollText />, tx('docker.logs', 'Log', 'Logs')], ['topology', <Network />, tx('docker.topology', 'Sơ đồ', 'Topology')], ['config', <FileCode2 />, tx('docker.config', 'Cấu hình', 'Config')], ['versions', <GitCompareArrows />, tx('docker.versions', 'Phiên bản', 'Versions')]] as Array<[DetailTab, ReactNode, string]>).map(([value, icon, label]) => <button className={tab === value ? 'is-active' : ''} type="button" onClick={() => setTab(value)} key={value}>{icon}{label}</button>)}</nav><div className="react-stack-detail-panes">{tab === 'overview' ? <OverviewPane detail={detail} /> : null}{tab === 'deployments' ? <StackDeploymentsPane data={deploymentsQuery.data} loading={deploymentsQuery.isFetching} error={deploymentsQuery.error} canOperate={canOperate} busyDeploymentId={cancelDeploymentMutation.isPending ? cancelDeploymentMutation.variables : retryDeploymentMutation.isPending ? retryDeploymentMutation.variables : undefined} onRefresh={() => void deploymentsQuery.refetch()} onCancel={(deployment) => void cancelDeployment(deployment)} onRetry={(deployment) => void retryDeployment(deployment)} /> : null}{tab === 'automation' ? <StackAutomationPane stackId={detail.id} stackKey={detail.key} projectKey={detail.scope.projectKey} secretNames={detail.secretNames} canOperate={canOperate} /> : null}{tab === 'developer' ? <StackDeveloperPane detail={detail} canOperate={canOperate} isAdmin={user.role === 'admin'} onStackChanged={() => { void detailQuery.refetch(); void deploymentsQuery.refetch(); void onRefresh(); }} /> : null}{tab === 'scale' ? <StackScalePane detail={detail} canOperate={canOperate} /> : null}{tab === 'logs' ? <LogsPane tail={tail} onTail={setTail} loading={logsQuery.isFetching} data={logsQuery.data?.logs} status={logsQuery.data ? tx('docker.loadedLogLines', 'Đã tải {{count}} dòng gần nhất', 'Loaded the latest {{count}} lines', { count: logsQuery.data.tail }) : tx('docker.refreshLogsHint', 'Chọn Làm mới để đọc log', 'Select Refresh to load logs')} onRefresh={() => void logsQuery.refetch()} /> : null}{tab === 'topology' ? <TopologyPane detail={detail} /> : null}{tab === 'config' ? <ConfigPane detail={detail} /> : null}{tab === 'versions' ? <VersionsPane detail={detail} canOperate={canOperate} busy={rollbackMutation.isPending} onRollback={(versionId) => void rollback(versionId)} /> : null}</div></div> : null}
    <footer className="stack-detail-footer"><span className="muted small">{tx('docker.policyLabel', 'Chính sách:', 'Policy:')} {user.role === 'admin' ? tx('docker.adminComposePolicy', 'Đặc quyền Compose của quản trị viên', 'Admin Compose privileges') : tx('docker.operatorComposePolicy', 'Chính sách Compose an toàn cho vận hành viên', 'Operator-safe Compose policy')}</span>{canOperate && detail ? <button id="stack-delete-button" className="button button-danger" type="button" onClick={() => void remove()} disabled={deleteMutation.isPending}><Trash2 />{deleteMutation.isPending ? tx('docker.deletingStack', 'Đang xoá…', 'Deleting…') : tx('docker.deleteStack', 'Xoá stack', 'Delete stack')}</button> : null}</footer></div></div></div>;
}

function StackActions({ detail, busy, onAction, onLogs, onEdit }: { detail: StackDetail; busy: boolean; onAction: (action: StackAction) => void; onLogs: () => void; onEdit: () => void }) {
  const { tx } = useStandaloneI18n();
  const running = detail.services.some((service) => String(service.State || service.state || '').toLowerCase() === 'running');
  return <>{detail.hasPendingVersion ? <button className="button button-primary" type="button" onClick={() => onAction('redeploy')} disabled={busy}>{tx('docker.deployPendingVersion', 'Deploy phiên bản đang chờ', 'Deploy pending version')}</button> : running ? <button className="button button-primary" type="button" onClick={() => onAction('restart')} disabled={busy}>{tx('docker.restartApplication', 'Khởi động lại ứng dụng', 'Restart application')}</button> : <button className="button button-primary" type="button" onClick={() => onAction('start')} disabled={busy}>{tx('docker.startApplication', 'Khởi động ứng dụng', 'Start application')}</button>}<button className="button button-secondary" type="button" onClick={onLogs}>{tx('docker.viewLogs', 'Xem log', 'View logs')}</button><button className="button button-secondary" type="button" onClick={onEdit}><Pencil /> {tx('docker.editConfiguration', 'Chỉnh sửa cấu hình', 'Edit configuration')}</button><button className="button button-secondary" type="button" onClick={() => onAction('rebuild')} disabled={busy}>{tx('docker.rebuild', 'Rebuild', 'Rebuild')}</button>{running ? <button className="button button-danger" type="button" onClick={() => onAction('stop')} disabled={busy}>{tx('docker.stop', 'Dừng', 'Stop')}</button> : null}</>;
}

function servicesWithConfig(detail: StackDetail) {
  const runtime = new Map(detail.services.map((service) => [String(service.Service || service.service || service.Name || service.name || ''), service]));
  const configured = asRecord(detail.config.services);
  return Object.entries(configured).map(([name, raw]) => ({ name, config: asRecord(raw), runtime: runtime.get(name) ?? null }));
}

function OverviewPane({ detail }: { detail: StackDetail }) {
  const { tx } = useStandaloneI18n();
  const services = servicesWithConfig(detail);
  const running = services.filter((item) => String(item.runtime?.State || '').toLowerCase() === 'running').length;
  const networks = Object.keys(asRecord(detail.config.networks));
  const volumes = Object.keys(asRecord(detail.config.volumes));
  return <section id="stack-detail-overview" className="stack-detail-pane"><div id="stack-service-summary" className="stack-service-summary"><Summary value={services.length} label={tx('docker.services', 'Dịch vụ', 'Services')} /><Summary value={running} label={tx('docker.filterRunning', 'Đang chạy', 'Running')} /><Summary value={networks.length} label={tx('docker.networks', 'Network', 'Networks')} /><Summary value={volumes.length} label={tx('docker.volumes', 'Volume', 'Volumes')} /></div>{detail.runtimeWarning ? <div className="notice">{detail.runtimeWarning}</div> : null}<div className="stack-service-table table-panel"><div className="table-wrap"><table><thead><tr><th>{tx('docker.service', 'Dịch vụ', 'Service')}</th><th>{tx('docker.containers', 'Container', 'Container')}</th><th>{tx('docker.image', 'Image', 'Image')}</th><th>{tx('docker.state', 'Trạng thái', 'State')}</th><th>{tx('docker.health', 'Tình trạng', 'Health')}</th><th>{tx('docker.ports', 'Port', 'Ports')}</th></tr></thead><tbody id="stack-services-table">{services.map(({ name, config, runtime }) => { const state = String(runtime?.State || 'not-created'); const health = String(runtime?.Health || String(runtime?.Status || '').match(/\(([^)]+)\)/)?.[1] || '–'); const ports = String(runtime?.Ports || formatConfiguredPorts(config.ports) || '–'); return <tr key={name}><td><span className="table-primary">{name}</span></td><td><span className="table-secondary">{String(runtime?.Name || runtime?.Names || tx('docker.notCreated', 'Chưa tạo', 'Not created'))}</span></td><td>{String(runtime?.Image || config.image || (config.build ? tx('docker.buildFromSource', 'Build từ mã nguồn', 'Build from source') : '–'))}</td><td><StatePill value={state} /></td><td>{health}</td><td className="table-secondary">{ports}</td></tr>; })}{!services.length ? <tr><td colSpan={6} className="empty-state">{tx('docker.noComposeServices', 'Compose không khai báo dịch vụ.', 'Compose declares no services.')}</td></tr> : null}</tbody></table></div></div></section>;
}

function LogsPane({ tail, onTail, loading, data, status, onRefresh }: { tail: number; onTail: (value: number) => void; loading: boolean; data?: string; status: string; onRefresh: () => void }) {
  const { tx } = useStandaloneI18n();
  return <section id="stack-detail-logs" className="stack-detail-pane"><div className="stack-log-toolbar"><label>{tx('docker.lineCount', 'Số dòng', 'Lines')}<select id="stack-log-tail" value={tail} onChange={(event) => onTail(Number(event.target.value))}><option value={200}>200</option><option value={400}>400</option><option value={1000}>1000</option><option value={2000}>2000</option></select></label><span id="stack-log-status" className="muted">{loading ? tx('docker.readingLogs', 'Đang đọc log…', 'Reading logs…') : status}</span><button id="stack-refresh-logs" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={loading}><RefreshCw className={loading ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button></div><pre id="stack-log-output" className="stack-log-output">{data || tx('docker.noStackLogs', 'Stack chưa phát sinh log hoặc chưa được tải.', 'The stack has no logs yet or logs have not been loaded.')}</pre></section>;
}

function ConfigPane({ detail }: { detail: StackDetail }) {
  const { tx } = useStandaloneI18n();
  return <section id="stack-detail-config" className="stack-detail-pane"><div id="stack-config-summary" className="stack-config-summary"><Summary value={`v${detail.version}`} label={tx('docker.currentVersion', 'Phiên bản hiện tại', 'Current version')} /><Summary value={Object.keys(detail.environment || {}).length} label="Environment" /><Summary value={detail.secretNames.length} label={tx('docker.encryptedSecrets', 'Secret đã mã hoá', 'Encrypted secrets')} /><Summary value={detail.createdBy || '–'} label={tx('docker.createdBy', 'Người tạo', 'Created by')} /></div><pre id="stack-compose-preview" className="stack-compose-preview">{detail.composeYaml}</pre></section>;
}

function VersionsPane({ detail, canOperate, busy, onRollback }: { detail: StackDetail; canOperate: boolean; busy: boolean; onRollback: (versionId: number) => void }) {
  const { formatDate: localizedDate, tx } = useStandaloneI18n();
  return <section id="stack-detail-versions" className="stack-detail-pane"><div id="stack-version-list" className="stack-version-list">{detail.versions.map((version) => <article className={`stack-version-item ${version.current ? 'is-current' : ''}`} key={version.id}><div className="stack-version-number">v{version.number}</div><div className="stack-version-copy"><div><strong>{version.note || tx('docker.versionNumber', 'Phiên bản {{number}}', 'Version {{number}}', { number: version.number })}</strong>{version.current ? <span>{tx('common.current', 'Hiện tại', 'Current')}</span> : null}{version.deployed ? <span className="is-deployed">{tx('docker.deployed', 'Đang deploy', 'Deployed')}</span> : null}</div><small>{version.createdBy} · {formatDate(version.createdAt, localizedDate)}</small></div>{canOperate && !version.current ? <button className="button button-secondary button-small" type="button" onClick={() => onRollback(version.id)} disabled={busy}>{tx('docker.rollback', 'Rollback', 'Roll back')}</button> : null}</article>)}{!detail.versions.length ? <div className="stack-empty">{tx('docker.noVersionHistory', 'Chưa có lịch sử phiên bản.', 'No version history yet.')}</div> : null}</div></section>;
}

function TopologyPane({ detail }: { detail: StackDetail }) {
  const { tx } = useStandaloneI18n();
  const services = Object.entries(asRecord(detail.config.services));
  const networks = Object.keys(asRecord(detail.config.networks));
  const volumes = Object.keys(asRecord(detail.config.volumes));
  const serviceGap = 105;
  const resourceGap = 82;
  const height = Math.max(240, services.length * serviceGap + 45, (networks.length + volumes.length) * resourceGap + 45);
  const servicePositions = new Map(services.map(([name], index) => [name, { x: 55, y: 30 + index * serviceGap }]));
  const resources = [...networks.map((name) => ({ key: `network:${name}`, name, type: 'network', x: 610, y: 30 })), ...volumes.map((name) => ({ key: `volume:${name}`, name, type: 'volume', x: 610, y: 30 }))].map((item, index) => ({ ...item, y: 30 + index * resourceGap }));
  const resourcePositions = new Map(resources.map((item) => [item.key, item]));
  const edges: Array<{ key: string; className: string; d: string }> = [];
  services.forEach(([name, raw]) => {
    const service = asRecord(raw);
    const from = servicePositions.get(name)!;
    const dependencies = Array.isArray(service.depends_on) ? service.depends_on.map(String) : Object.keys(asRecord(service.depends_on));
    dependencies.forEach((dependency) => { const target = servicePositions.get(dependency); if (target) edges.push({ key: `d:${name}:${dependency}`, className: 'dependency', d: `M ${from.x + 210} ${from.y + 30} C 350 ${from.y + 30}, 350 ${target.y + 30}, ${target.x + 210} ${target.y + 30}` }); });
    const serviceNetworks = Array.isArray(service.networks) ? service.networks.map(String) : Object.keys(asRecord(service.networks));
    serviceNetworks.forEach((network) => { const target = resourcePositions.get(`network:${network}`); if (target) edges.push({ key: `n:${name}:${network}`, className: 'network', d: `M ${from.x + 210} ${from.y + 30} C 390 ${from.y + 30}, 460 ${target.y + 27}, ${target.x} ${target.y + 27}` }); });
    const serviceVolumes = Array.isArray(service.volumes) ? service.volumes : [];
    serviceVolumes.forEach((rawVolume, index) => { const source = typeof rawVolume === 'string' ? rawVolume.split(':')[0] : String(asRecord(rawVolume).source || ''); const target = resourcePositions.get(`volume:${source}`); if (target) edges.push({ key: `v:${name}:${source}:${index}`, className: 'volume', d: `M ${from.x + 210} ${from.y + 30} C 390 ${from.y + 30}, 460 ${target.y + 27}, ${target.x} ${target.y + 27}` }); });
  });
  return <section id="stack-detail-topology" className="stack-detail-pane"><div className="stack-topology-legend"><span className="service">{tx('docker.service', 'Dịch vụ', 'Service')}</span><span className="network">Network</span><span className="volume">Volume</span><span className="dependency">{tx('docker.dependency', 'Phụ thuộc', 'Dependency')}</span></div><div className="stack-topology-scroll"><svg id="stack-topology-svg" className="stack-topology-svg" viewBox={`0 0 900 ${height}`} role="img" aria-label={tx('docker.topologyLabel', 'Sơ đồ kết nối Docker Compose', 'Docker Compose connection topology')}><defs><marker id="react-stack-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>{edges.map((edge) => <path className={`stack-topology-edge ${edge.className}`} d={edge.d} markerEnd={edge.className === 'dependency' ? 'url(#react-stack-arrow)' : undefined} key={edge.key} />)}{services.map(([name, raw]) => { const position = servicePositions.get(name)!; const service = asRecord(raw); const image = String(service.image || (service.build ? tx('docker.buildContext', 'build context', 'build context') : tx('docker.noImageDeclared', 'chưa khai báo image', 'no image declared'))); return <g className="stack-topology-node service" transform={`translate(${position.x} ${position.y})`} key={name}><rect width="210" height="62" rx="12" /><text x="16" y="25" className="title">{name}</text><text x="16" y="45" className="subtitle">{image.slice(0, 31)}</text></g>; })}{resources.map((item) => <g className={`stack-topology-node ${item.type}`} transform={`translate(${item.x} ${item.y})`} key={item.key}><rect width="220" height="54" rx="12" /><text x="16" y="23" className="title">{item.type === 'network' ? 'Network' : 'Volume'} · {item.name}</text><text x="16" y="41" className="subtitle">{item.type === 'network' ? tx('docker.connectsServices', 'Kết nối dịch vụ', 'Connects services') : tx('docker.persistentData', 'Dữ liệu bền vững', 'Persistent data')}</text></g>)}{!services.length ? <text x="350" y="90" textAnchor="middle" className="stack-topology-empty">{tx('docker.noTopologyData', 'Không có dữ liệu topology.', 'No topology data.')}</text> : null}</svg></div></section>;
}

function actionLabel(action: StackAction, tx: ReturnType<typeof useStandaloneI18n>['tx']): string {
  const labels: Record<StackAction, string> = {
    start: tx('docker.start', 'Khởi động', 'Start'),
    stop: tx('docker.stop', 'Dừng', 'Stop'),
    restart: tx('docker.restart', 'Khởi động lại', 'Restart'),
    rebuild: tx('docker.rebuild', 'Rebuild', 'Rebuild'),
    pull: tx('docker.pull', 'Tải image', 'Pull'),
    redeploy: tx('docker.redeploy', 'Redeploy', 'Redeploy'),
    down: tx('docker.down', 'Gỡ stack', 'Down'),
  };
  return labels[action];
}
function Summary({ value, label }: { value: ReactNode; label: string }) { return <div><strong>{value}</strong><small>{label}</small></div>; }
function asRecord(value: unknown): Record<string, any> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {}; }
function formatConfiguredPorts(value: unknown): string { return Array.isArray(value) ? value.map((port) => typeof port === 'string' ? port : `${asRecord(port).published || ''}:${asRecord(port).target || ''}/${asRecord(port).protocol || 'tcp'}`).join(', ') : ''; }
