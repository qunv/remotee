import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Box, Braces, Globe2, Play, RefreshCw, Rocket, Save, Square, Trash2, Wrench } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type StackDetail, type StackRoute } from './docker-api';
import { confirmAction, toast } from './docker-ui';

interface Props {
  detail: StackDetail;
  canOperate: boolean;
  isAdmin: boolean;
  onStackChanged: () => void;
}

interface PublishedTarget { service: string; port: number; target: number }

export function StackDeveloperPane({ detail, canOperate, isAdmin, onStackChanged }: Props) {
  const { tx } = useStandaloneI18n();
  const query = useQuery({
    queryKey: ['docker', 'stack', detail.id, 'developer'],
    queryFn: () => dockerApi.stackDeveloper(detail.id),
    refetchInterval: 5_000,
  });
  const automation = useQuery({
    queryKey: ['docker', 'stack', detail.id, 'automation'],
    queryFn: () => dockerApi.stackAutomation(detail.id),
    refetchInterval: 10_000,
  });
  const refresh = () => void Promise.all([query.refetch(), automation.refetch()]);
  return <section id="stack-detail-developer" className="stack-detail-pane stack-automation-pane">
    <header className="stack-deployments-heading"><div><p className="eyebrow">DEVELOPER PLATFORM</p><h4>{tx('docker.developerPlatform', 'Build, task định kỳ và domain', 'Builds, scheduled tasks, and domains')}</h4><p>{tx('docker.developerPlatformDetail', 'Mọi thao tác chạy qua queue, policy Docker và lịch sử bất biến.', 'Every operation runs through queues, Docker policy, and immutable history.')}</p></div><button className="button button-secondary button-small" type="button" onClick={refresh} disabled={query.isFetching}><RefreshCw className={query.isFetching ? 'is-spinning' : ''} />{tx('common.refresh', 'Làm mới', 'Refresh')}</button></header>
    {query.error ? <div className="notice">{errorMessage(query.error)}</div> : null}
    {query.data ? <div className="stack-developer-grid">
      <BuildCard stackId={detail.id} catalog={detail.catalog} builds={query.data.builds} buildEnabled={Boolean(automation.data?.source?.buildEnabled)} canOperate={canOperate} onSaved={() => { refresh(); onStackChanged(); }} />
      <TaskCard stackId={detail.id} services={serviceNames(detail)} tasks={query.data.tasks} runs={query.data.taskRuns} canOperate={canOperate} onSaved={refresh} />
      <RouteCard stackId={detail.id} targets={publishedTargets(detail)} routes={query.data.routes} edge={query.data.edgeProxy} canOperate={canOperate && isAdmin} isAdmin={isAdmin} onSaved={refresh} />
    </div> : <div className="stack-deployment-empty"><RefreshCw className="is-spinning" /><strong>{tx('docker.loadingDeveloperPlatform', 'Đang tải developer platform…', 'Loading developer platform…')}</strong></div>}
  </section>;
}

function BuildCard({ stackId, catalog, builds, buildEnabled, canOperate, onSaved }: { stackId: number; catalog: StackDetail['catalog']; builds: Awaited<ReturnType<typeof dockerApi.stackDeveloper>>['builds']; buildEnabled: boolean; canOperate: boolean; onSaved: () => void }) {
  const { formatDate, tx } = useStandaloneI18n();
  const catalogQuery = useQuery({ queryKey: ['docker', 'catalog'], queryFn: dockerApi.catalog, enabled: Boolean(catalog) });
  const latest = catalog ? catalogQuery.data?.items.find((item) => item.slug === catalog.slug) : undefined;
  const build = useMutation({ mutationFn: () => dockerApi.triggerStackBuild(stackId), onSuccess: () => { toast(tx('docker.buildQueued', 'Đã queue source build.', 'Source build queued.'), 'success'); onSaved(); }, onError: showError });
  const upgrade = useMutation({ mutationFn: () => dockerApi.upgradeCatalog(stackId, catalog!.slug, true), onSuccess: () => { toast(tx('docker.catalogUpgradeQueued', 'Đã tạo phiên bản catalog mới.', 'Catalog upgrade version queued.'), 'success'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<Rocket />} title={tx('docker.sourceBuilds', 'Source builds', 'Source builds')} detail={tx('docker.sourceBuildsDetail', 'Clone HTTPS trong helper container, build Dockerfile, push registry và promote immutable digest.', 'Clone HTTPS in a helper container, build the Dockerfile, push to a registry, and promote an immutable digest.')} />
    <div className="stack-platform-actions">{canOperate ? <button className="button button-primary button-small" type="button" disabled={!buildEnabled || build.isPending} onClick={() => build.mutate()}><Play />{tx('docker.buildNow', 'Build ngay', 'Build now')}</button> : null}<small>{buildEnabled ? tx('docker.buildConfigured', 'Build từ Git đã được cấu hình trong Automation.', 'Git source build is configured in Automation.') : tx('docker.buildNeedsConfig', 'Bật Source build trong tab Automation trước.', 'Enable Source build in Automation first.')}</small></div>
    {catalog ? <div className="stack-catalog-pin"><Box /><div><strong>{catalog.slug}@{catalog.version}</strong><small>{latest ? `${tx('docker.catalogLatest', 'Catalog mới nhất', 'Latest catalog')}: ${latest.version}` : tx('common.loading', 'Đang tải…', 'Loading…')}</small></div>{canOperate && latest && latest.version !== catalog.version ? <button className="button button-secondary button-small" type="button" onClick={() => upgrade.mutate()} disabled={upgrade.isPending}><RefreshCw />{tx('docker.upgrade', 'Nâng cấp', 'Upgrade')}</button> : null}</div> : null}
    <div className="stack-automation-list">{builds.slice(0, 10).map((item) => <div className="stack-automation-row" key={item.id}><div><strong>#{item.id} · {item.revision ? item.revision.slice(0, 12) : tx('docker.manualBuild', 'manual', 'manual')}</strong><small>{formatDate(item.startedAt)}{item.imageDigest ? ` · ${item.imageDigest}` : item.errorMessage ? ` · ${item.errorMessage}` : ''}</small>{item.output || item.errorMessage ? <details><summary>{tx('docker.output', 'Output', 'Output')}</summary><pre>{item.output || item.errorMessage}</pre></details> : null}</div><span className={`stack-automation-state is-${item.status}`}>{item.status}</span></div>)}{!builds.length ? <EmptyText value={tx('docker.noBuildRuns', 'Chưa có source build.', 'No source builds yet.')} /> : null}</div>
  </article>;
}

function TaskCard({ stackId, services, tasks, runs, canOperate, onSaved }: { stackId: number; services: string[]; tasks: Awaited<ReturnType<typeof dockerApi.stackDeveloper>>['tasks']; runs: Awaited<ReturnType<typeof dockerApi.stackDeveloper>>['taskRuns']; canOperate: boolean; onSaved: () => void }) {
  const { formatDate, tx } = useStandaloneI18n();
  const [name, setName] = useState('Application task');
  const [serviceName, setServiceName] = useState(services[0] ?? '');
  const [command, setCommand] = useState('["sh", "-c", "echo hello"]');
  const [cronExpression, setCronExpression] = useState('0 * * * *');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const create = useMutation({ mutationFn: () => dockerApi.createStackTask(stackId, { name, serviceName, command: parseCommand(command), cronExpression, timezone, timeoutSeconds, enabled: true }), onSuccess: () => { toast(tx('docker.taskSaved', 'Đã tạo scheduled task.', 'Scheduled task created.'), 'success'); onSaved(); }, onError: showError });
  const remove = useMutation({ mutationFn: (id: number) => dockerApi.deleteStackTask(stackId, id), onSuccess: () => { toast(tx('docker.taskDeleted', 'Đã xoá scheduled task.', 'Scheduled task deleted.'), 'success'); onSaved(); }, onError: showError });
  const run = useMutation({ mutationFn: (id: number) => dockerApi.runStackTask(stackId, id), onSuccess: () => { toast(tx('docker.taskQueued', 'Đã queue task run.', 'Task run queued.'), 'success'); onSaved(); }, onError: showError });
  const cancel = useMutation({ mutationFn: (id: number) => dockerApi.cancelStackTaskRun(stackId, id), onSuccess: () => { toast(tx('docker.taskCancelRequested', 'Đã yêu cầu huỷ task run.', 'Task cancellation requested.'), 'warning'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<Wrench />} title={tx('docker.scheduledTasks', 'Scheduled container tasks', 'Scheduled container tasks')} detail={tx('docker.scheduledTasksDetail', 'Command array chạy trong đúng Compose service; không có host shell hoặc env override.', 'Command arrays run in the selected Compose service; no host shell or environment override.')} />
    <div className="stack-automation-form"><label>{tx('common.name', 'Tên', 'Name')}<input value={name} onChange={(event) => setName(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.serviceName', 'Service', 'Service')}<select value={serviceName} onChange={(event) => setServiceName(event.target.value)} disabled={!canOperate}>{services.map((service) => <option key={service}>{service}</option>)}</select></label><label className="is-wide">Command JSON<textarea rows={3} value={command} onChange={(event) => setCommand(event.target.value)} disabled={!canOperate} spellCheck={false} /></label><label>Cron<input value={cronExpression} onChange={(event) => setCronExpression(event.target.value)} disabled={!canOperate} /></label><label>Timezone<input value={timezone} onChange={(event) => setTimezone(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.timeoutSeconds', 'Timeout (giây)', 'Timeout (seconds)')}<input type="number" min={1} max={86400} value={timeoutSeconds} onChange={(event) => setTimeoutSeconds(Number(event.target.value) || 1)} disabled={!canOperate} /></label></div>
    {canOperate ? <button className="button button-primary button-small" type="button" disabled={create.isPending || !serviceName} onClick={() => { try { parseCommand(command); create.mutate(); } catch (error) { showError(error); } }}><Save />{tx('common.save', 'Lưu', 'Save')}</button> : null}
    <div className="stack-automation-list">{tasks.map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.name}</strong><small>{item.serviceName} · <code>{JSON.stringify(item.command)}</code><br />{item.cronExpression} · {item.timezone} · {formatDate(item.nextRunAt)}</small></div>{canOperate ? <div className="stack-row-actions"><button className="icon-button" type="button" title={tx('docker.runNow', 'Chạy ngay', 'Run now')} onClick={() => run.mutate(item.id)}><Play /></button><button className="icon-button" type="button" title={tx('common.delete', 'Xoá', 'Delete')} onClick={() => void confirmDelete(tx('docker.deleteTask', 'Xoá scheduled task?', 'Delete scheduled task?'), () => remove.mutate(item.id))}><Trash2 /></button></div> : null}</div>)}</div>
    {runs.length ? <details className="stack-automation-history"><summary>{tx('docker.taskRuns', 'Task runs', 'Task runs')}</summary>{runs.slice(0, 12).map((item) => <div className="stack-automation-row" key={item.id}><div><strong>#{item.id} · task #{item.taskId}</strong><small>{formatDate(item.startedAt)} · exit {item.exitCode}</small>{item.output || item.errorMessage ? <details><summary>{tx('docker.output', 'Output', 'Output')}</summary><pre>{item.output || item.errorMessage}</pre></details> : null}</div><div className="stack-row-actions"><span className={`stack-automation-state is-${item.status}`}>{item.status}</span>{canOperate && (item.status === 'queued' || item.status === 'running') ? <button className="icon-button" type="button" title={tx('common.cancel', 'Huỷ', 'Cancel')} onClick={() => cancel.mutate(item.id)}><Square /></button> : null}</div></div>)}</details> : null}
  </article>;
}

function RouteCard({ stackId, targets, routes, edge, canOperate, isAdmin, onSaved }: { stackId: number; targets: PublishedTarget[]; routes: Awaited<ReturnType<typeof dockerApi.stackDeveloper>>['routes']; edge: Awaited<ReturnType<typeof dockerApi.stackDeveloper>>['edgeProxy']; canOperate: boolean; isAdmin: boolean; onSaved: () => void }) {
  const { tx } = useStandaloneI18n();
  const [domain, setDomain] = useState('');
  const [selected, setSelected] = useState(targets[0] ? targetKey(targets[0]) : '');
  const [tlsMode, setTlsMode] = useState<StackRoute['tlsMode']>('auto');
  const [httpPort, setHTTPPort] = useState(edge.httpPort || 80);
  const [httpsPort, setHTTPSPort] = useState(edge.httpsPort || 443);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof dockerApi.previewEdgeProxy>> | null>(null);
  const target = targets.find((item) => targetKey(item) === selected);
  const create = useMutation({ mutationFn: () => dockerApi.createStackRoute(stackId, { domain, serviceName: target!.service, targetPort: target!.port, tlsMode, enabled: true }), onSuccess: () => { setDomain(''); setPreview(null); toast(tx('docker.routeSaved', 'Đã lưu route.', 'Route saved.'), 'success'); onSaved(); }, onError: showError });
  const remove = useMutation({ mutationFn: (id: number) => dockerApi.deleteStackRoute(stackId, id), onSuccess: () => { setPreview(null); toast(tx('docker.routeDeleted', 'Đã xoá route.', 'Route deleted.'), 'success'); onSaved(); }, onError: showError });
  const dryRun = useMutation({ mutationFn: () => dockerApi.previewEdgeProxy({ httpPort, httpsPort }), onSuccess: setPreview, onError: showError });
  const apply = useMutation({ mutationFn: () => dockerApi.applyEdgeProxy({ httpPort, httpsPort }), onSuccess: (value) => { setPreview(value); toast(tx('docker.edgeApplied', 'Đã apply edge proxy.', 'Edge proxy applied.'), 'success'); onSaved(); }, onError: showError });
  if (!isAdmin) return <article className="stack-automation-card"><CardTitle icon={<Globe2 />} title={tx('docker.domainsTls', 'Domains & TLS', 'Domains & TLS')} detail={tx('docker.routeAdminOnlyUi', 'Chỉ admin được quản lý domain và edge proxy.', 'Only administrators can manage domains and the edge proxy.')} /></article>;
  return <article className="stack-automation-card stack-route-card"><CardTitle icon={<Globe2 />} title={tx('docker.domainsTls', 'Domains & TLS', 'Domains & TLS')} detail={tx('docker.domainsTlsDetail', 'Domain duy nhất trỏ tới published host port; Caddy preview trước apply và rollback khi unhealthy.', 'Unique domains target a published host port; Caddy is previewed before apply and rolled back when unhealthy.')} />
    <div className="stack-automation-form"><label className="is-wide">Domain<input value={domain} onChange={(event) => setDomain(event.target.value)} disabled={!canOperate} placeholder="app.example.com" /></label><label>{tx('docker.routeTarget', 'Service / published port', 'Service / published port')}<select value={selected} onChange={(event) => setSelected(event.target.value)} disabled={!canOperate}>{targets.map((item) => <option value={targetKey(item)} key={targetKey(item)}>{item.service}: {item.port} → {item.target}</option>)}</select></label><label>TLS<select value={tlsMode} onChange={(event) => setTlsMode(event.target.value as StackRoute['tlsMode'])} disabled={!canOperate}><option value="auto">Automatic ACME</option><option value="internal">Internal CA</option><option value="off">HTTP only</option></select></label></div>
    {canOperate ? <button className="button button-primary button-small" type="button" disabled={!domain || !target || create.isPending} onClick={() => create.mutate()}><Save />{tx('common.save', 'Lưu', 'Save')}</button> : null}
    <div className="stack-automation-list">{routes.map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.domain}</strong><small>{item.serviceName} · host:{item.targetPort} · TLS {item.tlsMode} · cert {item.certificateStatus}{item.lastError ? ` · ${item.lastError}` : ''}</small></div>{canOperate ? <button className="icon-button" type="button" onClick={() => void confirmDelete(tx('docker.deleteRoute', 'Xoá route?', 'Delete route?'), () => remove.mutate(item.id))}><Trash2 /></button> : null}</div>)}</div>
    <div className="stack-edge-controls"><label>HTTP port<input type="number" min={1} max={65535} value={httpPort} onChange={(event) => setHTTPPort(Number(event.target.value) || 80)} /></label><label>HTTPS port<input type="number" min={1} max={65535} value={httpsPort} onChange={(event) => setHTTPSPort(Number(event.target.value) || 443)} /></label><div><button className="button button-secondary button-small" type="button" onClick={() => dryRun.mutate()} disabled={!canOperate || dryRun.isPending}><Braces />Preview</button><button className="button button-primary button-small" type="button" onClick={() => apply.mutate()} disabled={!canOperate || apply.isPending}><Globe2 />Apply</button></div></div>
    <p className="stack-automation-meta">Edge: <strong>{edge.status}</strong> · desired {edge.configRevision.slice(0, 12)} · applied {edge.appliedRevision.slice(0, 12)}{edge.lastError ? ` · ${edge.lastError}` : ''}</p>
    {preview ? <details className="stack-edge-preview" open><summary>{preview.routeCount} routes · {preview.revision.slice(0, 12)}</summary><strong>Caddyfile</strong><pre>{preview.caddyfile}</pre><strong>compose.yaml</strong><pre>{preview.composeYaml}</pre></details> : null}
  </article>;
}

function publishedTargets(detail: StackDetail): PublishedTarget[] {
  const services = record(detail.config.services);
  const output: PublishedTarget[] = [];
  Object.entries(services).forEach(([service, raw]) => {
    const ports = Array.isArray(record(raw).ports) ? record(raw).ports as unknown[] : [];
    ports.forEach((rawPort) => {
      if (typeof rawPort === 'string') {
        const parts = expandComposeEnvironment(rawPort, detail.environment).split(':');
        if (parts.length >= 2) {
          const port = Number(parts[parts.length - 2]?.split('/')[0]);
          const target = Number(parts[parts.length - 1]?.split('/')[0]);
          if (port > 0 && target > 0) output.push({ service, port, target });
        }
      } else {
        const value = record(rawPort);
        const port = Number(expandComposeEnvironment(String(value.published || ''), detail.environment) || 0);
        const target = Number(value.target || 0);
        if (port > 0 && target > 0) output.push({ service, port, target });
      }
    });
  });
  return output;
}
function expandComposeEnvironment(value: string, environment: Record<string, string>): string {
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}/g, (_match, name: string, operator: string | undefined, fallback: string | undefined) => {
    const current = environment[name];
    if (current !== undefined && (operator !== ':-' || current !== '')) return current;
    return operator ? fallback || '' : '';
  });
}
function serviceNames(detail: StackDetail): string[] { return Object.keys(record(detail.config.services)); }
function targetKey(item: PublishedTarget) { return `${item.service}:${item.port}:${item.target}`; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function parseCommand(value: string): string[] { const parsed: unknown = JSON.parse(value); if (!Array.isArray(parsed) || !parsed.length || parsed.some((item) => typeof item !== 'string' || !item.trim())) throw new Error('Command phải là JSON array gồm các chuỗi không rỗng.'); return parsed; }
function CardTitle({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) { return <header className="stack-automation-card-title"><span>{icon}</span><div><h5>{title}</h5><p>{detail}</p></div></header>; }
function EmptyText({ value }: { value: string }) { return <p className="stack-automation-meta">{value}</p>; }
function errorMessage(error: unknown) { return error instanceof Error ? error.message : String(error); }
function showError(error: unknown) { toast(errorMessage(error)); }
async function confirmDelete(message: string, action: () => void) { if (await confirmAction({ title: message, message, confirmText: 'Delete', tone: 'danger' })) action(); }
