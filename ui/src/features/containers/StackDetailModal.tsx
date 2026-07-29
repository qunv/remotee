import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Boxes, FileCode2, GitCompareArrows, Network, Pencil, RefreshCw, ScrollText, Trash2, X } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { StatePill } from './ContainerWorkspace';
import { dockerApi, type StackAction, type StackDetail, type StackListResponse, type StackRuntimeService } from './docker-api';
import { confirmAction, formatDate, toast } from './docker-ui';

type DetailTab = 'overview' | 'logs' | 'topology' | 'config' | 'versions';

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
  const canOperate = Boolean(permissions?.canOperate && !permissions.readOnly && permissions.composeAvailable);
  const actionMutation = useMutation({
    mutationFn: ({ action }: { action: StackAction }) => dockerApi.stackAction(id!, action),
    onSuccess: async (result) => {
      toast(result.message || 'Đã hoàn tất thao tác Docker Compose.', 'success');
      await Promise.all([detailQuery.refetch(), onRefresh()]);
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể thao tác stack.'),
  });
  const rollbackMutation = useMutation({
    mutationFn: (versionId: number) => dockerApi.rollbackStack(id!, versionId),
    onSuccess: async (result) => { toast(result.message || 'Đã rollback stack.', 'success'); await Promise.all([detailQuery.refetch(), onRefresh()]); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể rollback stack.'),
  });
  const deleteMutation = useMutation({
    mutationFn: () => dockerApi.deleteStack(id!),
    onSuccess: async (result) => { toast(result.message || 'Đã xoá Docker stack.', 'success'); await onDeleted(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể xoá Docker stack.'),
  });

  if (!id) return null;
  const detail = detailQuery.data;
  const operate = async (action: StackAction) => {
    const name = detail?.name || `stack #${id}`;
    const confirmations: Partial<Record<StackAction, { message: string; detail?: string; tone: 'warning' | 'danger' }>> = {
      stop: { message: `Dừng toàn bộ service của “${name}”?`, tone: 'warning' },
      down: { message: `Down toàn bộ stack “${name}”?`, detail: 'Containers và network sẽ được dừng và gỡ.', tone: 'danger' },
      rebuild: { message: `Rebuild và recreate “${name}”?`, tone: 'warning' },
      redeploy: { message: `Pull image mới và redeploy toàn bộ “${name}”?`, tone: 'warning' },
    };
    const options = confirmations[action];
    if (options && !await confirmAction({ title: 'Xác nhận thao tác Docker', message: options.message, detail: options.detail, confirmText: action, tone: options.tone })) return;
    actionMutation.mutate({ action });
  };
  const rollback = async (versionId: number) => {
    if (!await confirmAction({ title: 'Rollback phiên bản', message: 'Rollback về phiên bản này và deploy ngay?', detail: 'Phiên bản hiện tại vẫn được giữ trong lịch sử.', confirmText: 'Rollback và deploy', tone: 'warning' })) return;
    rollbackMutation.mutate(versionId);
  };
  const remove = async () => {
    if (!await confirmAction({ title: 'Xoá Docker stack', message: `Bạn có chắc muốn xoá stack “${detail?.name || id}”?`, detail: 'Containers và network sẽ được gỡ. Named volumes được giữ lại để tránh mất dữ liệu.', confirmText: 'Xoá stack', tone: 'danger' })) return;
    deleteMutation.mutate();
  };

  return <div className="modal-backdrop react-modal-backdrop react-stack-detail-backdrop" role="presentation"><div id="stack-detail-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="stack-detail-title"><div className="modal-card stack-detail-card"><header className="stack-detail-header"><div className="stack-detail-title-row"><span className="stack-detail-icon"><Boxes /></span><div><p className="eyebrow">COMPOSE APPLICATION</p><h3 id="stack-detail-title">{detail?.name || 'Docker stack'}</h3><p id="stack-detail-subtitle" className="muted">{detail ? `${detail.key} · phiên bản v${detail.version}${detail.hasPendingVersion ? ' · chưa deploy phiên bản hiện tại' : ''}` : 'Đang tải cấu hình…'}</p></div></div><button type="button" className="icon-button" onClick={onClose} aria-label="Đóng"><X /></button></header>
    {detailQuery.isPending ? <div id="stack-detail-loading" className="stack-detail-loading"><span className="upload-spinner" /><strong>Đang tải application…</strong></div> : null}
    {detailQuery.error ? <div className="notice react-stack-detail-error">{detailQuery.error instanceof Error ? detailQuery.error.message : 'Không thể tải stack.'}<button className="button button-secondary button-small" type="button" onClick={() => void detailQuery.refetch()}>Thử lại</button></div> : null}
    {detail ? <div id="stack-detail-content"><div id="stack-detail-actions" className="stack-detail-actions">{canOperate ? <StackActions detail={detail} busy={actionMutation.isPending} onAction={(action) => void operate(action)} onLogs={() => setTab('logs')} onEdit={() => onEdit(detail.id)} /> : <span className="muted">Tài khoản hiện tại chỉ có quyền xem application.</span>}</div><nav className="stack-detail-tabs" aria-label="Chi tiết stack">{([['overview', <Boxes />, 'Overview'], ['logs', <ScrollText />, 'Logs'], ['topology', <Network />, 'Topology'], ['config', <FileCode2 />, 'Config'], ['versions', <GitCompareArrows />, 'Versions']] as Array<[DetailTab, ReactNode, string]>).map(([value, icon, label]) => <button className={tab === value ? 'is-active' : ''} type="button" onClick={() => setTab(value)} key={value}>{icon}{label}</button>)}</nav><div className="react-stack-detail-panes">{tab === 'overview' ? <OverviewPane detail={detail} /> : null}{tab === 'logs' ? <LogsPane tail={tail} onTail={setTail} loading={logsQuery.isFetching} data={logsQuery.data?.logs} status={logsQuery.data ? `Đã tải ${logsQuery.data.tail} dòng gần nhất` : 'Chọn Làm mới để đọc log'} onRefresh={() => void logsQuery.refetch()} /> : null}{tab === 'topology' ? <TopologyPane detail={detail} /> : null}{tab === 'config' ? <ConfigPane detail={detail} /> : null}{tab === 'versions' ? <VersionsPane detail={detail} canOperate={canOperate} busy={rollbackMutation.isPending} onRollback={(versionId) => void rollback(versionId)} /> : null}</div></div> : null}
    <footer className="stack-detail-footer"><span className="muted small">Policy: {user.role === 'admin' ? 'Admin Compose privileges' : 'Operator-safe Compose policy'}</span>{canOperate && detail ? <button id="stack-delete-button" className="button button-danger" type="button" onClick={() => void remove()} disabled={deleteMutation.isPending}><Trash2 />{deleteMutation.isPending ? 'Đang xoá…' : 'Xoá stack'}</button> : null}</footer></div></div></div>;
}

function StackActions({ detail, busy, onAction, onLogs, onEdit }: { detail: StackDetail; busy: boolean; onAction: (action: StackAction) => void; onLogs: () => void; onEdit: () => void }) {
  const running = detail.services.some((service) => String(service.State || service.state || '').toLowerCase() === 'running');
  return <>{detail.hasPendingVersion ? <button className="button button-primary" type="button" onClick={() => onAction('redeploy')} disabled={busy}>Deploy pending version</button> : running ? <button className="button button-primary" type="button" onClick={() => onAction('restart')} disabled={busy}>Restart application</button> : <button className="button button-primary" type="button" onClick={() => onAction('start')} disabled={busy}>Start application</button>}<button className="button button-secondary" type="button" onClick={onLogs}>View logs</button><button className="button button-secondary" type="button" onClick={onEdit}><Pencil /> Edit configuration</button><button className="button button-secondary" type="button" onClick={() => onAction('rebuild')} disabled={busy}>Rebuild</button>{running ? <button className="button button-danger" type="button" onClick={() => onAction('stop')} disabled={busy}>Stop</button> : null}</>;
}

function servicesWithConfig(detail: StackDetail) {
  const runtime = new Map(detail.services.map((service) => [String(service.Service || service.service || service.Name || service.name || ''), service]));
  const configured = asRecord(detail.config.services);
  return Object.entries(configured).map(([name, raw]) => ({ name, config: asRecord(raw), runtime: runtime.get(name) ?? null }));
}

function OverviewPane({ detail }: { detail: StackDetail }) {
  const services = servicesWithConfig(detail);
  const running = services.filter((item) => String(item.runtime?.State || '').toLowerCase() === 'running').length;
  const networks = Object.keys(asRecord(detail.config.networks));
  const volumes = Object.keys(asRecord(detail.config.volumes));
  return <section id="stack-detail-overview" className="stack-detail-pane"><div id="stack-service-summary" className="stack-service-summary"><Summary value={services.length} label="service" /><Summary value={running} label="đang chạy" /><Summary value={networks.length} label="network" /><Summary value={volumes.length} label="volume" /></div>{detail.runtimeWarning ? <div className="notice">{detail.runtimeWarning}</div> : null}<div className="stack-service-table table-panel"><div className="table-wrap"><table><thead><tr><th>Service</th><th>Container</th><th>Image</th><th>State</th><th>Health</th><th>Ports</th></tr></thead><tbody id="stack-services-table">{services.map(({ name, config, runtime }) => { const state = String(runtime?.State || 'not-created'); const health = String(runtime?.Health || String(runtime?.Status || '').match(/\(([^)]+)\)/)?.[1] || '–'); const ports = String(runtime?.Ports || formatConfiguredPorts(config.ports) || '–'); return <tr key={name}><td><span className="table-primary">{name}</span></td><td><span className="table-secondary">{String(runtime?.Name || runtime?.Names || 'Chưa tạo')}</span></td><td>{String(runtime?.Image || config.image || (config.build ? 'Build từ source' : '–'))}</td><td><StatePill value={state} /></td><td>{health}</td><td className="table-secondary">{ports}</td></tr>; })}{!services.length ? <tr><td colSpan={6} className="empty-state">Compose không khai báo service.</td></tr> : null}</tbody></table></div></div></section>;
}

function LogsPane({ tail, onTail, loading, data, status, onRefresh }: { tail: number; onTail: (value: number) => void; loading: boolean; data?: string; status: string; onRefresh: () => void }) {
  return <section id="stack-detail-logs" className="stack-detail-pane"><div className="stack-log-toolbar"><label>Số dòng<select id="stack-log-tail" value={tail} onChange={(event) => onTail(Number(event.target.value))}><option value={200}>200</option><option value={400}>400</option><option value={1000}>1000</option><option value={2000}>2000</option></select></label><span id="stack-log-status" className="muted">{loading ? 'Đang đọc log…' : status}</span><button id="stack-refresh-logs" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={loading}><RefreshCw className={loading ? 'is-spinning' : ''} /> Làm mới</button></div><pre id="stack-log-output" className="stack-log-output">{data || 'Stack chưa phát sinh log hoặc chưa được tải.'}</pre></section>;
}

function ConfigPane({ detail }: { detail: StackDetail }) {
  return <section id="stack-detail-config" className="stack-detail-pane"><div id="stack-config-summary" className="stack-config-summary"><Summary value={`v${detail.version}`} label="Phiên bản hiện tại" /><Summary value={Object.keys(detail.environment || {}).length} label="Environment" /><Summary value={detail.secretNames.length} label="Secrets mã hoá" /><Summary value={detail.createdBy || '–'} label="Người tạo" /></div><pre id="stack-compose-preview" className="stack-compose-preview">{detail.composeYaml}</pre></section>;
}

function VersionsPane({ detail, canOperate, busy, onRollback }: { detail: StackDetail; canOperate: boolean; busy: boolean; onRollback: (versionId: number) => void }) {
  return <section id="stack-detail-versions" className="stack-detail-pane"><div id="stack-version-list" className="stack-version-list">{detail.versions.map((version) => <article className={`stack-version-item ${version.current ? 'is-current' : ''}`} key={version.id}><div className="stack-version-number">v{version.number}</div><div className="stack-version-copy"><div><strong>{version.note || `Phiên bản ${version.number}`}</strong>{version.current ? <span>Hiện tại</span> : null}{version.deployed ? <span className="is-deployed">Đang deploy</span> : null}</div><small>{version.createdBy} · {formatDate(version.createdAt)}</small></div>{canOperate && !version.current ? <button className="button button-secondary button-small" type="button" onClick={() => onRollback(version.id)} disabled={busy}>Rollback</button> : null}</article>)}{!detail.versions.length ? <div className="stack-empty">Chưa có lịch sử phiên bản.</div> : null}</div></section>;
}

function TopologyPane({ detail }: { detail: StackDetail }) {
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
  return <section id="stack-detail-topology" className="stack-detail-pane"><div className="stack-topology-legend"><span className="service">Service</span><span className="network">Network</span><span className="volume">Volume</span><span className="dependency">Dependency</span></div><div className="stack-topology-scroll"><svg id="stack-topology-svg" className="stack-topology-svg" viewBox={`0 0 900 ${height}`} role="img" aria-label="Sơ đồ kết nối Docker Compose"><defs><marker id="react-stack-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>{edges.map((edge) => <path className={`stack-topology-edge ${edge.className}`} d={edge.d} markerEnd={edge.className === 'dependency' ? 'url(#react-stack-arrow)' : undefined} key={edge.key} />)}{services.map(([name, raw]) => { const position = servicePositions.get(name)!; const service = asRecord(raw); const image = String(service.image || (service.build ? 'build context' : 'không khai báo image')); return <g className="stack-topology-node service" transform={`translate(${position.x} ${position.y})`} key={name}><rect width="210" height="62" rx="12" /><text x="16" y="25" className="title">{name}</text><text x="16" y="45" className="subtitle">{image.slice(0, 31)}</text></g>; })}{resources.map((item) => <g className={`stack-topology-node ${item.type}`} transform={`translate(${item.x} ${item.y})`} key={item.key}><rect width="220" height="54" rx="12" /><text x="16" y="23" className="title">{item.type === 'network' ? 'Network' : 'Volume'} · {item.name}</text><text x="16" y="41" className="subtitle">{item.type === 'network' ? 'Kết nối service' : 'Dữ liệu bền vững'}</text></g>)}{!services.length ? <text x="350" y="90" textAnchor="middle" className="stack-topology-empty">Không có dữ liệu topology.</text> : null}</svg></div></section>;
}

function Summary({ value, label }: { value: ReactNode; label: string }) { return <div><strong>{value}</strong><small>{label}</small></div>; }
function asRecord(value: unknown): Record<string, any> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {}; }
function formatConfiguredPorts(value: unknown): string { return Array.isArray(value) ? value.map((port) => typeof port === 'string' ? port : `${asRecord(port).published || ''}:${asRecord(port).target || ''}/${asRecord(port).protocol || 'tcp'}`).join(', ') : ''; }
