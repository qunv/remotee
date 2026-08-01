import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileUp, KeyRound, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type StackPayload } from './docker-api';
import {
  collectStackSecrets,
  defaultStackCompose,
  formatStackEnvironment,
  generateStackCompose,
  initialSecrets,
  parseStackEnvironment,
  toast,
  type SecretDraft,
} from './docker-ui';

interface EditorState { id?: number; discoveredKey?: string }
interface Props {
  state: EditorState | null;
  user: RemoteeUser;
  onClose: () => void;
  onSaved: (id?: number) => Promise<void>;
}

type EditorMode = 'compose' | 'builder';

const templates = [
  ['postgres', 'PG', 'PostgreSQL', 'Cơ sở dữ liệu + volume + healthcheck', 'Database + volume + health check'],
  ['pgadmin', 'PA', 'pgAdmin', 'Web quản trị PostgreSQL', 'PostgreSQL administration UI'],
  ['redis', 'R', 'Redis', 'Cache có mật khẩu secret', 'Cache with a password secret'],
  ['nginx', 'N', 'Nginx', 'Reverse proxy / web tĩnh', 'Reverse proxy / static web'],
  ['node', 'JS', 'Node.js', 'Ứng dụng từ thư mục ./app', 'Application from the ./app directory'],
] as const;

export function StackEditorModal({ state, user, onClose, onSaved }: Props) {
  const { tx } = useStandaloneI18n();
  const editing = Boolean(state?.id);
  const detailQuery = useQuery({
    queryKey: ['docker', 'stack', state?.id],
    queryFn: () => dockerApi.stack(state!.id!),
    enabled: Boolean(state?.id),
  });
  const scaleQuery = useQuery({ queryKey: ['docker', 'scale'], queryFn: dockerApi.scale, enabled: Boolean(state) });
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [projectId, setProjectId] = useState(0);
  const [environmentId, setEnvironmentId] = useState(0);
  const [serverId, setServerId] = useState(0);
  const [description, setDescription] = useState('');
  const [composeYaml, setComposeYaml] = useState(defaultStackCompose());
  const [environmentText, setEnvironmentText] = useState('APP_PORT=8080');
  const [note, setNote] = useState('');
  const [deploy, setDeploy] = useState(true);
  const [mode, setMode] = useState<EditorMode>('compose');
  const [secrets, setSecrets] = useState<SecretDraft[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [postgresPort, setPostgresPort] = useState(5432);
  const [pgAdminPort, setPgAdminPort] = useState(5050);
  const [nginxPort, setNginxPort] = useState(8080);
  const [nodePort, setNodePort] = useState(3000);
  const fileInput = useRef<HTMLInputElement>(null);
  const initializedKey = useRef('');

  useEffect(() => {
    if (!state) { initializedKey.current = ''; return; }
    if (editing && !detailQuery.data) return;
    if (!editing && !scaleQuery.data) return;
    const identity = editing ? `edit:${state.id}:${detailQuery.data?.updatedAt}` : `create:${state.discoveredKey || ''}`;
    if (initializedKey.current === identity) return;
    initializedKey.current = identity;
    const detail = detailQuery.data ?? null;
    const defaultProject = scaleQuery.data?.projects[0];
    const selectedProjectId = detail?.scope.projectId ?? defaultProject?.id ?? 0;
    const defaultEnvironment = scaleQuery.data?.environments.find((item) => item.projectId === selectedProjectId && item.kind === 'production') ?? scaleQuery.data?.environments.find((item) => item.projectId === selectedProjectId && !item.ephemeral);
    const defaultServer = scaleQuery.data?.servers.find((item) => item.enabled && item.healthStatus !== 'unhealthy') ?? scaleQuery.data?.servers.find((item) => item.enabled);
    setProjectId(selectedProjectId);
    setEnvironmentId(detail?.scope.environmentId ?? defaultEnvironment?.id ?? 0);
    setServerId(detail?.scope.serverId ?? defaultServer?.id ?? 0);
    setName(detail?.name ?? state.discoveredKey ?? '');
    setKey(detail?.key ?? state.discoveredKey ?? '');
    setDescription(detail?.description ?? '');
    setComposeYaml(detail?.composeYaml ?? defaultStackCompose());
    setEnvironmentText(detail ? formatStackEnvironment(detail.environment) : 'APP_PORT=8080');
    setNote('');
    setDeploy(true);
    setMode('compose');
    setSecrets(initialSecrets(detail));
    setSelected(new Set());
    setPostgresPort(5432); setPgAdminPort(5050); setNginxPort(8080); setNodePort(3000);
  }, [detailQuery.data, editing, scaleQuery.data, state]);

  const saveMutation = useMutation({
    mutationFn: (payload: StackPayload) => editing ? dockerApi.updateStack(state!.id!, payload) : dockerApi.createStack(payload),
    onSuccess: async (result) => {
      toast(result.message || tx('docker.stackSaved', 'Đã lưu Docker stack.', 'Docker stack saved.'), 'success');
      await onSaved(typeof result.id === 'number' ? result.id : state?.id);
    },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.stackSaveFailed', 'Không thể lưu Docker stack.', 'Unable to save the Docker stack.')),
  });

  if (!state) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const payload: StackPayload = {
        projectId,
        environmentId,
        serverId,
        name: name.trim(),
        description: description.trim(),
        composeYaml,
        environment: parseStackEnvironment(environmentText, tx),
        secrets: collectStackSecrets(secrets, tx),
        note: note.trim(),
        deploy,
      };
      if (!editing) payload.key = key.trim().toLowerCase();
      saveMutation.mutate(payload);
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
  };
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { toast(tx('docker.composeTooLarge', 'compose.yaml phải nhỏ hơn 1 MB.', 'compose.yaml must be smaller than 1 MB.')); return; }
    try { setComposeYaml(await file.text()); setMode('compose'); toast(tx('docker.fileImported', 'Đã nhập {{name}}.', 'Imported {{name}}.', { name: file.name }), 'success'); }
    catch (error) { toast(error instanceof Error ? error.message : tx('docker.fileReadFailed', 'Không thể đọc tệp.', 'Unable to read the file.')); }
  };
  const generate = () => {
    try {
      const result = generateStackCompose({ selected, postgresPort, pgAdminPort, nginxPort, nodePort, environmentText, secrets }, tx);
      setComposeYaml(result.composeYaml); setEnvironmentText(result.environmentText); setSecrets(result.secrets); setMode('compose');
      toast(tx('docker.composeGenerated', 'Đã sinh compose.yaml. Hãy kiểm tra port và environment trước khi lưu.', 'compose.yaml generated. Review ports and environment before saving.'), 'success');
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
  };
  const updateSecret = (id: string, field: 'name' | 'value', value: string) => setSecrets((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item));

  return <div className="modal-backdrop react-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saveMutation.isPending) onClose(); }}><div id="stack-editor-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="stack-editor-title"><form id="stack-editor-form" className="modal-card stack-editor-card" onSubmit={submit}><div className="modal-heading"><div><p className="eyebrow">DOCKER COMPOSE</p><h3 id="stack-editor-title">{editing ? tx('docker.editStackTitle', 'Chỉnh sửa {{name}}', 'Edit {{name}}', { name: detailQuery.data?.name || name || 'stack' }) : tx('docker.createStackTitle', 'Tạo ứng dụng / Stack', 'Create application / Stack')}</h3><p className="muted">{editing ? tx('docker.newVersionDetail', 'Mỗi lần lưu tạo một phiên bản mới cho project {{key}}.', 'Each save creates a new version for project {{key}}.', { key: detailQuery.data?.key || key }) : tx('docker.createStackDetail', 'Nhập compose.yaml hoặc tạo nhanh bằng thư viện dịch vụ.', 'Import compose.yaml or build quickly from the service library.')}</p></div><button type="button" className="icon-button" onClick={onClose} disabled={saveMutation.isPending} aria-label={tx('common.close', 'Đóng', 'Close')}><X /></button></div>
    {detailQuery.isPending && editing ? <div className="stack-detail-loading"><span className="upload-spinner" /><strong>{tx('docker.loadingStackConfig', 'Đang đọc cấu hình stack…', 'Loading stack configuration…')}</strong></div> : <>
      {user.role !== 'admin' ? <div className="notice react-stack-policy-notice">{tx('docker.operatorPolicy', 'Vận hành viên không thể deploy privileged, host namespace, device/capability hoặc bind mount ngoài thư mục stack.', 'Operators cannot deploy privileged services, host namespaces, devices/capabilities, or bind mounts outside the stack directory.')}</div> : null}
      <div className="form-grid stack-scope-grid"><label>{tx('docker.projectScope', 'Project', 'Project')}<select value={projectId} disabled={editing} onChange={(event) => { const nextProject = Number(event.target.value); setProjectId(nextProject); const nextEnvironment = scaleQuery.data?.environments.find((item) => item.projectId === nextProject && item.kind === 'production') ?? scaleQuery.data?.environments.find((item) => item.projectId === nextProject && !item.ephemeral); setEnvironmentId(nextEnvironment?.id ?? 0); }}>{scaleQuery.data?.projects.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.role}</option>)}</select></label><label>{tx('docker.environmentScope', 'Environment', 'Environment')}<select value={environmentId} disabled={editing} onChange={(event) => setEnvironmentId(Number(event.target.value))}>{scaleQuery.data?.environments.filter((item) => item.projectId === projectId && !item.ephemeral).map((item) => <option value={item.id} key={item.id}>{item.name} · {item.kind}</option>)}</select></label><label>{tx('docker.serverTarget', 'Docker target', 'Docker target')}<select value={serverId} disabled={editing} onChange={(event) => setServerId(Number(event.target.value))}>{scaleQuery.data?.servers.filter((item) => item.enabled).map((item) => <option value={item.id} key={item.id}>{item.name} · {item.healthStatus}</option>)}</select></label></div>
      <div className="form-grid stack-meta-grid"><label>{tx('docker.applicationName', 'Tên ứng dụng', 'Application name')}<input id="stack-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder={tx('docker.applicationNameExample', 'Ví dụ: PostgreSQL & pgAdmin', 'Example: PostgreSQL & pgAdmin')} autoFocus /></label><label>{tx('docker.composeProjectKey', 'Mã project Compose', 'Compose project key')}<input id="stack-key" required minLength={2} maxLength={63} pattern="[a-z0-9][a-z0-9_-]+" value={key} onChange={(event) => setKey(event.target.value)} disabled={editing} placeholder="postgres-admin" /></label></div>
      <label>{tx('docker.description', 'Mô tả', 'Description')}<textarea id="stack-description" maxLength={2000} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={tx('docker.descriptionPlaceholder', 'Mục đích và thành phần chính của ứng dụng', 'Purpose and main components of the application')} /></label>
      <div className="stack-editor-mode-tabs"><button className={mode === 'compose' ? 'is-active' : ''} type="button" onClick={() => setMode('compose')}>{tx('docker.composeEditor', 'Trình soạn Compose', 'Compose editor')}</button><button className={mode === 'builder' ? 'is-active' : ''} type="button" onClick={() => setMode('builder')}>{tx('docker.stackBuilder', 'Trình tạo stack', 'Stack builder')}</button></div>
      {mode === 'compose' ? <section id="stack-compose-editor" className="stack-editor-section"><div className="stack-compose-toolbar"><div><strong>compose.yaml</strong><small>{tx('docker.composeValidationDetail', 'Docker Compose kiểm tra cú pháp và chính sách trước khi lưu.', 'Docker Compose validates syntax and policy before saving.')}</small></div><div><input ref={fileInput} className="hidden" type="file" accept=".yaml,.yml,text/yaml,application/yaml" onChange={(event) => void importFile(event)} /><button className="button button-secondary button-small" type="button" onClick={() => fileInput.current?.click()}><FileUp /> {tx('docker.importFile', 'Nhập tệp', 'Import file')}</button></div></div><textarea id="stack-compose-yaml" className="stack-code-editor" required maxLength={1048576} spellCheck={false} rows={20} value={composeYaml} onChange={(event) => setComposeYaml(event.target.value)} /></section> : null}
      {mode === 'builder' ? <section id="stack-builder" className="stack-editor-section"><div className="stack-builder-heading"><div><strong>{tx('docker.selectComponents', 'Chọn thành phần', 'Select components')}</strong><small>{tx('docker.builderDetail', 'Hệ thống sinh Compose có healthcheck, volume, network và secret.', 'The builder generates Compose with health checks, volumes, networks, and secrets.')}</small></div><button className="button button-primary button-small" type="button" onClick={generate}><Sparkles /> {tx('docker.generateCompose', 'Tạo Compose', 'Generate Compose')}</button></div><div className="stack-template-grid">{templates.map(([value, icon, title, detailVi, detailEn]) => <label className="stack-template-option" key={value}><input type="checkbox" checked={selected.has(value)} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(value); else next.delete(value); return next; })} /><span className="stack-template-icon">{icon}</span><span><strong>{title}</strong><small>{tx(`docker.template.${value}.detail`, detailVi, detailEn)}</small></span></label>)}</div><div className="form-grid stack-builder-options"><PortInput label={tx('docker.postgresHostPort', 'Port host PostgreSQL', 'PostgreSQL host port')} value={postgresPort} onChange={setPostgresPort} /><PortInput label={tx('docker.pgadminHostPort', 'Port host pgAdmin', 'pgAdmin host port')} value={pgAdminPort} onChange={setPgAdminPort} /><PortInput label={tx('docker.nginxHostPort', 'Port host Nginx', 'Nginx host port')} value={nginxPort} onChange={setNginxPort} /><PortInput label={tx('docker.nodeHostPort', 'Port host Node.js', 'Node.js host port')} value={nodePort} onChange={setNodePort} /></div></section> : null}
      <div className="stack-config-grid"><label>Environment (.env)<textarea id="stack-environment" rows={7} maxLength={262144} spellCheck={false} value={environmentText} onChange={(event) => setEnvironmentText(event.target.value)} placeholder={'POSTGRES_DB=app\nPOSTGRES_USER=app'} /><span className="field-help">{tx('docker.environmentFormatHelp', 'Mỗi dòng dạng', 'One entry per line using')} <code>NAME=value</code>.</span></label><section className="stack-secrets-editor"><div className="stack-secrets-heading"><div><strong>{tx('docker.secrets', 'Secret', 'Secrets')}</strong><small>{tx('docker.secretsDetail', 'Giá trị được mã hoá và materialize thành tệp 0600.', 'Values are encrypted and materialized as 0600 files.')}</small></div><button className="button button-secondary button-small" type="button" onClick={() => setSecrets((current) => [...current, { id: crypto.randomUUID(), name: '', value: '', existing: false }])}><Plus /> {tx('docker.secret', 'Secret', 'Secret')}</button></div><div id="stack-secret-list" className="stack-secret-list">{secrets.map((secret) => <div className="stack-secret-row" key={secret.id}><input className="stack-secret-name" maxLength={128} value={secret.name} onChange={(event) => updateSecret(secret.id, 'name', event.target.value)} readOnly={secret.existing} placeholder="secret_name" /><input className="stack-secret-value" type="password" maxLength={65536} value={secret.value} onChange={(event) => updateSecret(secret.id, 'value', event.target.value)} placeholder={secret.existing ? tx('docker.keepSecretPlaceholder', 'Để trống để giữ nguyên', 'Leave blank to keep the current value') : tx('docker.secretValuePlaceholder', 'Nhập giá trị secret', 'Enter secret value')} autoComplete="new-password" /><button className="icon-button" type="button" onClick={() => setSecrets((current) => current.filter((item) => item.id !== secret.id))} aria-label={tx('docker.deleteSecret', 'Xoá secret', 'Delete secret')}><Trash2 /></button></div>)}</div></section></div>
      <div className="form-grid stack-save-options"><label>{tx('docker.versionNote', 'Ghi chú phiên bản', 'Version note')}<input id="stack-version-note" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} placeholder={tx('docker.versionNoteExample', 'Ví dụ: cập nhật PostgreSQL 17', 'Example: update PostgreSQL 17')} /></label><label className="checkbox-label"><input id="stack-deploy-now" type="checkbox" checked={deploy} onChange={(event) => setDeploy(event.target.checked)} /> {tx('docker.deployAfterSave', 'Deploy ngay sau khi lưu', 'Deploy immediately after saving')}</label></div>
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose} disabled={saveMutation.isPending}>{tx('common.cancel', 'Huỷ', 'Cancel')}</button><button id="save-stack-button" className="button button-primary" type="submit" disabled={saveMutation.isPending || (!editing && (!projectId || !environmentId || !serverId))}>{saveMutation.isPending ? editing ? tx('docker.savingVersion', 'Đang lưu phiên bản…', 'Saving version…') : tx('docker.creatingStack', 'Đang tạo stack…', 'Creating stack…') : editing ? tx('docker.saveVersionDeploy', 'Lưu phiên bản và deploy', 'Save version and deploy') : tx('docker.createStackDeploy', 'Tạo stack và deploy', 'Create stack and deploy')}</button></div>
    </>}</form></div></div>;
}

function PortInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label>{label}<input type="number" min={1} max={65535} value={value} onChange={(event) => onChange(Number(event.target.value) || 1)} /></label>;
}
