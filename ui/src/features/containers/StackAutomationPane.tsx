import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity, BellRing, Copy, DatabaseBackup, GitBranch, Play, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type BackupDestination, type StackBackupSchedule, type StackHealthPolicy } from './docker-api';
import { confirmAction, toast } from './docker-ui';

interface Props {
  stackId: number;
  stackKey: string;
  secretNames: string[];
  canOperate: boolean;
}

const defaultHealth: Omit<StackHealthPolicy, 'stackId' | 'consecutiveFailures' | 'consecutiveSuccesses' | 'lastStatus' | 'lastError' | 'lastCheckedAt' | 'nextCheckAt'> = {
  mode: 'docker', serviceName: '', endpointUrl: '', intervalSeconds: 30,
  timeoutSeconds: 5, failureThreshold: 3, recoveryThreshold: 2, enabled: true,
};

export function StackAutomationPane({ stackId, stackKey, secretNames, canOperate }: Props) {
  const { tx } = useStandaloneI18n();
  const query = useQuery({
    queryKey: ['docker', 'stack', stackId, 'automation'],
    queryFn: () => dockerApi.stackAutomation(stackId),
    refetchInterval: 10_000,
  });
  const refresh = () => void query.refetch();
  return <section id="stack-detail-automation" className="stack-detail-pane stack-automation-pane">
    <header className="stack-deployments-heading"><div><p className="eyebrow">{tx('docker.automationEyebrow', 'AUTOMATION', 'AUTOMATION')}</p><h4>{tx('docker.automationTitle', 'Git, thông báo, health và backup', 'Git, notifications, health, and backups')}</h4><p>{tx('docker.automationDetail', 'Các automation đều dùng deployment queue và transactional outbox của Remotee.', 'All automation uses Remotee’s deployment queue and transactional outbox.')}</p></div><button className="button button-secondary button-small" type="button" onClick={refresh} disabled={query.isFetching}><RefreshCw className={query.isFetching ? 'is-spinning' : ''} />{tx('common.refresh', 'Làm mới', 'Refresh')}</button></header>
    {query.error ? <div className="notice">{query.error instanceof Error ? query.error.message : tx('docker.automationLoadFailed', 'Không thể tải automation.', 'Unable to load automation.')}</div> : null}
    {query.data ? <div className="stack-automation-grid">
      <GitSourceCard stackId={stackId} source={query.data.source} canOperate={canOperate} onSaved={refresh} />
      <WebhookCard stackId={stackId} webhooks={query.data.webhooks} deliveries={query.data.deliveries} canOperate={canOperate} onSaved={refresh} />
      <HealthCard stackId={stackId} policy={query.data.healthPolicy} incidents={query.data.incidents} canOperate={canOperate} onSaved={refresh} />
      <BackupCard stackId={stackId} stackKey={stackKey} secretNames={secretNames} schedules={query.data.backupSchedules} runs={query.data.backupRuns} canOperate={canOperate} onSaved={refresh} />
    </div> : <div className="stack-deployment-empty"><RefreshCw className="is-spinning" /><strong>{tx('docker.loadingAutomation', 'Đang tải automation…', 'Loading automation…')}</strong></div>}
  </section>;
}

function GitSourceCard({ stackId, source, canOperate, onSaved }: { stackId: number; source: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['source']; canOperate: boolean; onSaved: () => void }) {
  const { tx } = useStandaloneI18n();
  const [repositoryUrl, setRepositoryUrl] = useState(source?.repositoryUrl ?? '');
  const [branch, setBranch] = useState(source?.branch ?? 'main');
  const [composePath, setComposePath] = useState(source?.composePath ?? 'compose.yaml');
  const [enabled, setEnabled] = useState(source?.enabled ?? true);
  const [credentials, setCredentials] = useState<{ hookPath: string; webhookSecret: string } | null>(null);
  useEffect(() => { setRepositoryUrl(source?.repositoryUrl ?? ''); setBranch(source?.branch ?? 'main'); setComposePath(source?.composePath ?? 'compose.yaml'); setEnabled(source?.enabled ?? true); }, [source]);
  const save = useMutation({ mutationFn: () => dockerApi.saveStackSource(stackId, { repositoryUrl, branch, composePath, enabled }), onSuccess: (result) => { setCredentials({ hookPath: result.hookPath, webhookSecret: result.webhookSecret }); toast(result.message || tx('docker.sourceSaved', 'Đã lưu Git source.', 'Git source saved.'), 'success'); onSaved(); }, onError: showError });
  const remove = useMutation({ mutationFn: () => dockerApi.deleteStackSource(stackId), onSuccess: () => { setCredentials(null); toast(tx('docker.sourceDeleted', 'Đã xoá Git source.', 'Git source deleted.'), 'success'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<GitBranch />} title={tx('docker.gitSource', 'Git push-to-deploy', 'Git push-to-deploy')} detail={tx('docker.gitSourceDetail', 'Push đúng branch sẽ queue một redeploy có commit provenance.', 'A push to the configured branch queues a redeploy with commit provenance.')} />
    <div className="stack-automation-form"><label>{tx('docker.repositoryUrl', 'Repository URL', 'Repository URL')}<input value={repositoryUrl} onChange={(event) => setRepositoryUrl(event.target.value)} disabled={!canOperate} placeholder="https://github.com/org/repo.git" /></label><label>{tx('docker.branch', 'Branch', 'Branch')}<input value={branch} onChange={(event) => setBranch(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.composePath', 'Compose path', 'Compose path')}<input value={composePath} onChange={(event) => setComposePath(event.target.value)} disabled={!canOperate} /></label><Toggle checked={enabled} onChange={setEnabled} disabled={!canOperate} label={tx('common.enabled', 'Đang bật', 'Enabled')} /></div>
    {credentials ? <SecretReveal title={tx('docker.webhookCredentials', 'Webhook credentials mới', 'New webhook credentials')} values={[['Path', credentials.hookPath], ['Secret', credentials.webhookSecret]]} /> : null}
    {source?.lastRevision ? <p className="stack-automation-meta">{tx('docker.lastGitPush', 'Commit gần nhất:', 'Latest commit:')} <code>{source.lastRevision.slice(0, 12)}</code> · {source.lastAuthor} · {source.lastMessage}</p> : null}
    {canOperate ? <div className="stack-automation-actions"><button className="button button-primary button-small" type="button" disabled={save.isPending || !repositoryUrl} onClick={() => save.mutate()}><Save />{tx('common.save', 'Lưu', 'Save')}</button>{source ? <button className="button button-danger button-small" type="button" disabled={remove.isPending} onClick={() => void confirmDelete(tx('docker.deleteGitSource', 'Xoá Git source?', 'Delete Git source?'), () => remove.mutate())}><Trash2 />{tx('common.delete', 'Xoá', 'Delete')}</button> : null}</div> : null}
  </article>;
}

function WebhookCard({ stackId, webhooks, deliveries, canOperate, onSaved }: { stackId: number; webhooks: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['webhooks']; deliveries: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['deliveries']; canOperate: boolean; onSaved: () => void }) {
  const { formatDate, tx } = useStandaloneI18n();
  const [name, setName] = useState('Deployment webhook');
  const [targetUrl, setTargetUrl] = useState('');
  const [patterns, setPatterns] = useState('deployment.*,stack.health.*,backup.*');
  const [secret, setSecret] = useState('');
  const [createdSecret, setCreatedSecret] = useState('');
  const create = useMutation({ mutationFn: () => dockerApi.createStackWebhook(stackId, { name, targetUrl, secret: secret || undefined, eventPatterns: patterns.split(',').map((value) => value.trim()).filter(Boolean), enabled: true }), onSuccess: (result) => { setCreatedSecret(result.secret ?? ''); setTargetUrl(''); setSecret(''); toast(tx('docker.webhookSaved', 'Đã tạo webhook.', 'Webhook created.'), 'success'); onSaved(); }, onError: showError });
  const remove = useMutation({ mutationFn: (id: number) => dockerApi.deleteStackWebhook(stackId, id), onSuccess: () => { toast(tx('docker.webhookDeleted', 'Đã xoá webhook.', 'Webhook deleted.'), 'success'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<BellRing />} title={tx('docker.outgoingWebhooks', 'Outgoing webhooks', 'Outgoing webhooks')} detail={tx('docker.outgoingWebhooksDetail', 'Delivery có chữ ký HMAC, retry/backoff và lịch sử response.', 'HMAC-signed delivery with retry/backoff and response history.')} />
    <div className="stack-automation-form"><label>{tx('common.name', 'Tên', 'Name')}<input value={name} onChange={(event) => setName(event.target.value)} disabled={!canOperate} /></label><label className="is-wide">Target URL<input value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} disabled={!canOperate} placeholder="https://hooks.example.com/remotee" /></label><label className="is-wide">{tx('docker.eventPatterns', 'Event patterns', 'Event patterns')}<input value={patterns} onChange={(event) => setPatterns(event.target.value)} disabled={!canOperate} /></label><label className="is-wide">Secret<input type="password" value={secret} onChange={(event) => setSecret(event.target.value)} disabled={!canOperate} placeholder={tx('docker.generatedWhenEmpty', 'Để trống để tự tạo', 'Leave empty to generate')} /></label></div>
    {createdSecret ? <SecretReveal title={tx('docker.webhookSecretOnce', 'Webhook secret — chỉ hiển thị lần này', 'Webhook secret — shown once')} values={[['Secret', createdSecret]]} /> : null}
    {canOperate ? <button className="button button-primary button-small" type="button" disabled={create.isPending || !targetUrl} onClick={() => create.mutate()}><Plus />{tx('common.add', 'Thêm', 'Add')}</button> : null}
    <div className="stack-automation-list">{webhooks.map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.name}</strong><small>{item.targetUrl}<br />{item.eventPatterns.join(', ')}</small></div>{canOperate ? <button className="icon-button" type="button" onClick={() => void confirmDelete(tx('docker.deleteWebhook', 'Xoá webhook?', 'Delete webhook?'), () => remove.mutate(item.id))}><Trash2 /></button> : null}</div>)}</div>
    {deliveries.length ? <details className="stack-automation-history"><summary>{tx('docker.deliveryHistory', 'Delivery gần đây', 'Recent deliveries')}</summary>{deliveries.slice(0, 8).map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.eventType}</strong><small>{item.subscription} · {formatDate(item.createdAt)}</small></div><span className={`stack-automation-state is-${item.status}`}>{item.status}{item.responseStatus ? ` · ${item.responseStatus}` : ''}</span></div>)}</details> : null}
  </article>;
}

function HealthCard({ stackId, policy, incidents, canOperate, onSaved }: { stackId: number; policy: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['healthPolicy']; incidents: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['incidents']; canOperate: boolean; onSaved: () => void }) {
  const { formatDate, tx } = useStandaloneI18n();
  const [form, setForm] = useState(defaultHealth);
  useEffect(() => { if (policy) setForm({ mode: policy.mode, serviceName: policy.serviceName, endpointUrl: policy.endpointUrl, intervalSeconds: policy.intervalSeconds, timeoutSeconds: policy.timeoutSeconds, failureThreshold: policy.failureThreshold, recoveryThreshold: policy.recoveryThreshold, enabled: policy.enabled }); }, [policy]);
  const save = useMutation({ mutationFn: () => dockerApi.saveStackHealth(stackId, form), onSuccess: () => { toast(tx('docker.healthSaved', 'Đã lưu health policy.', 'Health policy saved.'), 'success'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<Activity />} title={tx('docker.healthPolicy', 'Application health', 'Application health')} detail={tx('docker.healthPolicyDetail', 'Docker health hoặc HTTP check mở và resolve incident theo threshold.', 'Docker health or HTTP checks open and resolve incidents by threshold.')} />
    <div className="stack-automation-form"><label>{tx('common.type', 'Loại', 'Type')}<select value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value as 'docker' | 'http' })} disabled={!canOperate}><option value="docker">Docker / Compose</option><option value="http">HTTP</option></select></label>{form.mode === 'docker' ? <label>{tx('docker.serviceNameOptional', 'Service (tuỳ chọn)', 'Service (optional)')}<input value={form.serviceName} onChange={(event) => setForm({ ...form, serviceName: event.target.value })} disabled={!canOperate} /></label> : <label className="is-wide">Endpoint URL<input value={form.endpointUrl} onChange={(event) => setForm({ ...form, endpointUrl: event.target.value })} disabled={!canOperate} /></label>}<NumberField label={tx('docker.intervalSeconds', 'Chu kỳ (giây)', 'Interval (seconds)')} value={form.intervalSeconds} min={10} onChange={(value) => setForm({ ...form, intervalSeconds: value })} disabled={!canOperate} /><NumberField label={tx('docker.failureThreshold', 'Ngưỡng lỗi', 'Failure threshold')} value={form.failureThreshold} min={1} onChange={(value) => setForm({ ...form, failureThreshold: value })} disabled={!canOperate} /><NumberField label={tx('docker.recoveryThreshold', 'Ngưỡng hồi phục', 'Recovery threshold')} value={form.recoveryThreshold} min={1} onChange={(value) => setForm({ ...form, recoveryThreshold: value })} disabled={!canOperate} /><Toggle checked={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} disabled={!canOperate} label={tx('common.enabled', 'Đang bật', 'Enabled')} /></div>
    {policy ? <p className="stack-automation-meta">{tx('docker.lastHealth', 'Trạng thái gần nhất:', 'Latest status:')} <strong>{policy.lastStatus}</strong>{policy.lastCheckedAt ? ` · ${formatDate(policy.lastCheckedAt)}` : ''}{policy.lastError ? ` · ${policy.lastError}` : ''}</p> : null}
    {canOperate ? <button className="button button-primary button-small" type="button" disabled={save.isPending} onClick={() => save.mutate()}><Save />{tx('common.save', 'Lưu', 'Save')}</button> : null}
    {incidents.length ? <details className="stack-automation-history"><summary>{tx('docker.incidentHistory', 'Incident history', 'Incident history')}</summary>{incidents.slice(0, 8).map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.cause}</strong><small>{formatDate(item.openedAt)}{item.resolvedAt ? ` → ${formatDate(item.resolvedAt)}` : ''}</small></div><span className={`stack-automation-state is-${item.status}`}>{item.status}</span></div>)}</details> : null}
  </article>;
}

function BackupCard({ stackId, stackKey, secretNames, schedules, runs, canOperate, onSaved }: { stackId: number; stackKey: string; secretNames: string[]; schedules: StackBackupSchedule[]; runs: Awaited<ReturnType<typeof dockerApi.stackAutomation>>['backupRuns']; canOperate: boolean; onSaved: () => void }) {
  const { formatDate, formatBytes, tx } = useStandaloneI18n();
  const [engine, setEngine] = useState<StackBackupSchedule['engine']>('postgres');
  const [serviceName, setServiceName] = useState('postgres');
  const [databaseName, setDatabaseName] = useState('app');
  const [databaseUser, setDatabaseUser] = useState('postgres');
  const [passwordSecretName, setPasswordSecretName] = useState(secretNames[0] ?? '');
  const [destinationType, setDestinationType] = useState<'local' | 's3'>('local');
  const [destination, setDestination] = useState<BackupDestination>({ region: 'us-east-1', forcePathStyle: true });
  const payload = useMemo(() => ({ name: `${databaseName} backup`, engine, serviceName, networkName: `${stackKey}_default`, databaseName, databaseUser, passwordSecretName, databaseHost: serviceName, databasePort: engine === 'postgres' ? 5432 : engine === 'mongodb' ? 27017 : 3306, intervalMinutes: 1440, retentionCount: 7, destinationType, destination, enabled: true }), [databaseName, databaseUser, destination, destinationType, engine, passwordSecretName, serviceName, stackKey]);
  const create = useMutation({ mutationFn: () => dockerApi.createStackBackup(stackId, payload), onSuccess: () => { toast(tx('docker.backupSaved', 'Đã tạo backup schedule.', 'Backup schedule created.'), 'success'); onSaved(); }, onError: showError });
  const remove = useMutation({ mutationFn: (id: number) => dockerApi.deleteStackBackup(stackId, id), onSuccess: () => { toast(tx('docker.backupDeleted', 'Đã xoá backup schedule.', 'Backup schedule deleted.'), 'success'); onSaved(); }, onError: showError });
  const run = useMutation({ mutationFn: (id: number) => dockerApi.runStackBackup(stackId, id), onSuccess: () => { toast(tx('docker.backupQueued', 'Đã queue backup.', 'Backup queued.'), 'success'); onSaved(); }, onError: showError });
  return <article className="stack-automation-card"><CardTitle icon={<DatabaseBackup />} title={tx('docker.resourceBackups', 'Scheduled database backups', 'Scheduled database backups')} detail={tx('docker.resourceBackupsDetail', 'Logical backup bằng helper container giới hạn; hỗ trợ local và S3-compatible.', 'Logical backups through a restricted helper container; supports local and S3-compatible storage.')} />
    <div className="stack-automation-form"><label>Engine<select value={engine} onChange={(event) => setEngine(event.target.value as StackBackupSchedule['engine'])} disabled={!canOperate}><option value="postgres">PostgreSQL</option><option value="mysql">MySQL</option><option value="mariadb">MariaDB</option><option value="mongodb">MongoDB</option></select></label><label>{tx('docker.serviceName', 'Service', 'Service')}<input value={serviceName} onChange={(event) => setServiceName(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.databaseName', 'Database', 'Database')}<input value={databaseName} onChange={(event) => setDatabaseName(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.databaseUser', 'User', 'User')}<input value={databaseUser} onChange={(event) => setDatabaseUser(event.target.value)} disabled={!canOperate} /></label><label>{tx('docker.passwordSecret', 'Password secret', 'Password secret')}<select value={passwordSecretName} onChange={(event) => setPasswordSecretName(event.target.value)} disabled={!canOperate}>{secretNames.map((name) => <option key={name}>{name}</option>)}</select></label><label>{tx('docker.destination', 'Đích', 'Destination')}<select value={destinationType} onChange={(event) => setDestinationType(event.target.value as 'local' | 's3')} disabled={!canOperate}><option value="local">Local stack storage</option><option value="s3">S3-compatible</option></select></label>{destinationType === 's3' ? <><label className="is-wide">Endpoint<input value={destination.endpoint ?? ''} onChange={(event) => setDestination({ ...destination, endpoint: event.target.value })} disabled={!canOperate} /></label><label>Bucket<input value={destination.bucket ?? ''} onChange={(event) => setDestination({ ...destination, bucket: event.target.value })} disabled={!canOperate} /></label><label>Region<input value={destination.region ?? ''} onChange={(event) => setDestination({ ...destination, region: event.target.value })} disabled={!canOperate} /></label><label>Access key<input value={destination.accessKey ?? ''} onChange={(event) => setDestination({ ...destination, accessKey: event.target.value })} disabled={!canOperate} /></label><label>Secret key<input type="password" value={destination.secretKey ?? ''} onChange={(event) => setDestination({ ...destination, secretKey: event.target.value })} disabled={!canOperate} /></label></> : null}</div>
    {canOperate ? <button className="button button-primary button-small" type="button" disabled={create.isPending || !passwordSecretName} onClick={() => create.mutate()}><Plus />{tx('common.add', 'Thêm', 'Add')}</button> : null}
    <div className="stack-automation-list">{schedules.map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.name}</strong><small>{item.engine} · {item.destinationType} · {tx('docker.everyMinutes', 'mỗi {{minutes}} phút', 'every {{minutes}} minutes', { minutes: item.intervalMinutes })}<br />{item.lastRunAt ? `${tx('docker.lastRun', 'Lần cuối', 'Last run')}: ${formatDate(item.lastRunAt)}` : ''}</small></div>{canOperate ? <div className="stack-row-actions"><button className="icon-button" type="button" title={tx('docker.runNow', 'Chạy ngay', 'Run now')} onClick={() => run.mutate(item.id)}><Play /></button><button className="icon-button" type="button" title={tx('common.delete', 'Xoá', 'Delete')} onClick={() => void confirmDelete(tx('docker.deleteBackup', 'Xoá backup schedule?', 'Delete backup schedule?'), () => remove.mutate(item.id))}><Trash2 /></button></div> : null}</div>)}</div>
    {runs.length ? <details className="stack-automation-history"><summary>{tx('docker.backupHistory', 'Backup runs', 'Backup runs')}</summary>{runs.slice(0, 10).map((item) => <div className="stack-automation-row" key={item.id}><div><strong>#{item.id} · {item.status}</strong><small>{formatDate(item.startedAt)} · {item.sizeBytes ? formatBytes(item.sizeBytes) : item.errorMessage}</small></div><span className={`stack-automation-state is-${item.status}`}>{item.status}</span></div>)}</details> : null}
  </article>;
}

function CardTitle({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) { return <header className="stack-automation-card-title"><span>{icon}</span><div><h5>{title}</h5><p>{detail}</p></div></header>; }
function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; label: string }) { return <label className="stack-automation-toggle"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} disabled={disabled} /><span>{label}</span></label>; }
function NumberField({ label, value, min, onChange, disabled }: { label: string; value: number; min: number; onChange: (value: number) => void; disabled?: boolean }) { return <label>{label}<input type="number" value={value} min={min} onChange={(event) => onChange(Number(event.target.value) || min)} disabled={disabled} /></label>; }
function SecretReveal({ title, values }: { title: string; values: Array<[string, string]> }) { const { tx } = useStandaloneI18n(); return <div className="stack-automation-secret"><strong>{title}</strong>{values.map(([label, value]) => <div key={label}><span>{label}</span><code>{value}</code><button className="icon-button" type="button" title={tx('common.copy', 'Sao chép', 'Copy')} onClick={() => void navigator.clipboard.writeText(value)}><Copy /></button></div>)}</div>; }
function showError(error: unknown) { toast(error instanceof Error ? error.message : 'Automation request failed.'); }
async function confirmDelete(message: string, action: () => void) { if (await confirmAction({ title: message, message, confirmText: 'Delete', tone: 'danger' })) action(); }
