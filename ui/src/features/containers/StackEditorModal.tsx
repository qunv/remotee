import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileUp, KeyRound, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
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
  ['postgres', 'PG', 'PostgreSQL', 'Database + volume + healthcheck'],
  ['pgadmin', 'PA', 'pgAdmin', 'Web quản trị PostgreSQL'],
  ['redis', 'R', 'Redis', 'Cache có password secret'],
  ['nginx', 'N', 'Nginx', 'Reverse proxy / static web'],
  ['node', 'JS', 'Node.js', 'Ứng dụng từ thư mục ./app'],
] as const;

export function StackEditorModal({ state, user, onClose, onSaved }: Props) {
  const editing = Boolean(state?.id);
  const detailQuery = useQuery({
    queryKey: ['docker', 'stack', state?.id],
    queryFn: () => dockerApi.stack(state!.id!),
    enabled: Boolean(state?.id),
  });
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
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
    const identity = editing ? `edit:${state.id}:${detailQuery.data?.updatedAt}` : `create:${state.discoveredKey || ''}`;
    if (initializedKey.current === identity) return;
    initializedKey.current = identity;
    const detail = detailQuery.data ?? null;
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
  }, [detailQuery.data, editing, state]);

  const saveMutation = useMutation({
    mutationFn: (payload: StackPayload) => editing ? dockerApi.updateStack(state!.id!, payload) : dockerApi.createStack(payload),
    onSuccess: async (result) => {
      toast(result.message || 'Đã lưu Docker stack.', 'success');
      await onSaved(typeof result.id === 'number' ? result.id : state?.id);
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể lưu Docker stack.'),
  });

  if (!state) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const payload: StackPayload = {
        name: name.trim(),
        description: description.trim(),
        composeYaml,
        environment: parseStackEnvironment(environmentText),
        secrets: collectStackSecrets(secrets),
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
    if (file.size > 1024 * 1024) { toast('compose.yaml phải nhỏ hơn 1 MB.'); return; }
    try { setComposeYaml(await file.text()); setMode('compose'); toast(`Đã import ${file.name}.`, 'success'); }
    catch (error) { toast(error instanceof Error ? error.message : 'Không thể đọc file.'); }
  };
  const generate = () => {
    try {
      const result = generateStackCompose({ selected, postgresPort, pgAdminPort, nginxPort, nodePort, environmentText, secrets });
      setComposeYaml(result.composeYaml); setEnvironmentText(result.environmentText); setSecrets(result.secrets); setMode('compose');
      toast('Đã sinh compose.yaml. Hãy kiểm tra port và environment trước khi lưu.', 'success');
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
  };
  const updateSecret = (id: string, field: 'name' | 'value', value: string) => setSecrets((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item));

  return <div className="modal-backdrop react-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saveMutation.isPending) onClose(); }}><div id="stack-editor-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="stack-editor-title"><form id="stack-editor-form" className="modal-card stack-editor-card" onSubmit={submit}><div className="modal-heading"><div><p className="eyebrow">DOCKER COMPOSE</p><h3 id="stack-editor-title">{editing ? `Chỉnh sửa ${detailQuery.data?.name || name || 'stack'}` : 'Tạo ứng dụng / Stack'}</h3><p className="muted">{editing ? `Mỗi lần lưu tạo một phiên bản mới cho project ${detailQuery.data?.key || key}.` : 'Import compose.yaml hoặc tạo nhanh bằng thư viện service.'}</p></div><button type="button" className="icon-button" onClick={onClose} disabled={saveMutation.isPending} aria-label="Đóng"><X /></button></div>
    {detailQuery.isPending && editing ? <div className="stack-detail-loading"><span className="upload-spinner" /><strong>Đang đọc cấu hình stack…</strong></div> : <>
      {user.role !== 'admin' ? <div className="notice react-stack-policy-notice">Operator không thể deploy privileged, host namespace, device/capability hoặc bind mount ngoài thư mục stack.</div> : null}
      <div className="form-grid stack-meta-grid"><label>Tên ứng dụng<input id="stack-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ví dụ: PostgreSQL & pgAdmin" autoFocus /></label><label>Mã project Compose<input id="stack-key" required minLength={2} maxLength={63} pattern="[a-z0-9][a-z0-9_-]+" value={key} onChange={(event) => setKey(event.target.value)} disabled={editing} placeholder="postgres-admin" /></label></div>
      <label>Mô tả<textarea id="stack-description" maxLength={2000} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Mục đích và thành phần chính của ứng dụng" /></label>
      <div className="stack-editor-mode-tabs"><button className={mode === 'compose' ? 'is-active' : ''} type="button" onClick={() => setMode('compose')}>Compose editor</button><button className={mode === 'builder' ? 'is-active' : ''} type="button" onClick={() => setMode('builder')}>Trình tạo stack</button></div>
      {mode === 'compose' ? <section id="stack-compose-editor" className="stack-editor-section"><div className="stack-compose-toolbar"><div><strong>compose.yaml</strong><small>Docker Compose kiểm tra cú pháp và policy trước khi lưu.</small></div><div><input ref={fileInput} className="hidden" type="file" accept=".yaml,.yml,text/yaml,application/yaml" onChange={(event) => void importFile(event)} /><button className="button button-secondary button-small" type="button" onClick={() => fileInput.current?.click()}><FileUp /> Import file</button></div></div><textarea id="stack-compose-yaml" className="stack-code-editor" required maxLength={1048576} spellCheck={false} rows={20} value={composeYaml} onChange={(event) => setComposeYaml(event.target.value)} /></section> : null}
      {mode === 'builder' ? <section id="stack-builder" className="stack-editor-section"><div className="stack-builder-heading"><div><strong>Chọn thành phần</strong><small>Hệ thống sinh Compose có healthcheck, volume, network và secrets.</small></div><button className="button button-primary button-small" type="button" onClick={generate}><Sparkles /> Tạo Compose</button></div><div className="stack-template-grid">{templates.map(([value, icon, title, detail]) => <label className="stack-template-option" key={value}><input type="checkbox" checked={selected.has(value)} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(value); else next.delete(value); return next; })} /><span className="stack-template-icon">{icon}</span><span><strong>{title}</strong><small>{detail}</small></span></label>)}</div><div className="form-grid stack-builder-options"><PortInput label="PostgreSQL host port" value={postgresPort} onChange={setPostgresPort} /><PortInput label="pgAdmin host port" value={pgAdminPort} onChange={setPgAdminPort} /><PortInput label="Nginx host port" value={nginxPort} onChange={setNginxPort} /><PortInput label="Node.js host port" value={nodePort} onChange={setNodePort} /></div></section> : null}
      <div className="stack-config-grid"><label>Environment (.env)<textarea id="stack-environment" rows={7} maxLength={262144} spellCheck={false} value={environmentText} onChange={(event) => setEnvironmentText(event.target.value)} placeholder={'POSTGRES_DB=app\nPOSTGRES_USER=app'} /><span className="field-help">Mỗi dòng dạng <code>TEN=gia_tri</code>.</span></label><section className="stack-secrets-editor"><div className="stack-secrets-heading"><div><strong>Secrets</strong><small>Giá trị được mã hoá và materialize thành file 0600.</small></div><button className="button button-secondary button-small" type="button" onClick={() => setSecrets((current) => [...current, { id: crypto.randomUUID(), name: '', value: '', existing: false }])}><Plus /> Secret</button></div><div id="stack-secret-list" className="stack-secret-list">{secrets.map((secret) => <div className="stack-secret-row" key={secret.id}><input className="stack-secret-name" maxLength={128} value={secret.name} onChange={(event) => updateSecret(secret.id, 'name', event.target.value)} readOnly={secret.existing} placeholder="secret_name" /><input className="stack-secret-value" type="password" maxLength={65536} value={secret.value} onChange={(event) => updateSecret(secret.id, 'value', event.target.value)} placeholder={secret.existing ? 'Để trống để giữ nguyên' : 'Nhập giá trị secret'} autoComplete="new-password" /><button className="icon-button" type="button" onClick={() => setSecrets((current) => current.filter((item) => item.id !== secret.id))} aria-label="Xoá secret"><Trash2 /></button></div>)}</div></section></div>
      <div className="form-grid stack-save-options"><label>Ghi chú phiên bản<input id="stack-version-note" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: cập nhật PostgreSQL 17" /></label><label className="checkbox-label"><input id="stack-deploy-now" type="checkbox" checked={deploy} onChange={(event) => setDeploy(event.target.checked)} /> Deploy ngay sau khi lưu</label></div>
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose} disabled={saveMutation.isPending}>Huỷ</button><button id="save-stack-button" className="button button-primary" type="submit" disabled={saveMutation.isPending}>{saveMutation.isPending ? editing ? 'Đang lưu phiên bản…' : 'Đang tạo stack…' : editing ? 'Lưu phiên bản và deploy' : 'Tạo stack và deploy'}</button></div>
    </>}</form></div></div>;
}

function PortInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label>{label}<input type="number" min={1} max={65535} value={value} onChange={(event) => onChange(Number(event.target.value) || 1)} /></label>;
}
