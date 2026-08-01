import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CloudCog, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { toast } from './docker-ui';

type IntegrationKind = 'github' | 'gitlab' | 'registry' | 's3' | 'slack' | 'telegram' | 'smtp';
interface ProjectOption { key: string; name: string }
interface IntegrationProfile {
  id: number;
  key: string;
  name: string;
  kind: IntegrationKind;
  config: Record<string, unknown>;
  configured: boolean;
  enabled: boolean;
  connectionStatus: string;
  lastError: string;
  updatedAt: string;
}
interface Envelope<T> { apiVersion: 'v1'; data: T }

const defaults: Record<IntegrationKind, { config: Record<string, unknown>; credentials: Record<string, string> }> = {
  github: { config: { baseUrl: 'https://github.com', appSlug: '', appId: '' }, credentials: { privateKey: '' } },
  gitlab: { config: { baseUrl: 'https://gitlab.com', applicationId: '', redirectUri: '' }, credentials: { applicationSecret: '' } },
  registry: { config: { endpoint: 'https://registry.example.com' }, credentials: { username: '', password: '' } },
  s3: { config: { endpoint: 'https://s3.example.com', bucket: '', region: '' }, credentials: { accessKey: '', secretKey: '' } },
  slack: { config: { username: 'Remotee', iconEmoji: ':satellite:' }, credentials: { webhookUrl: '' } },
  telegram: { config: { apiBaseUrl: 'https://api.telegram.org', defaultChatId: '' }, credentials: { botToken: '' } },
  smtp: { config: { host: 'smtp.example.com', port: 587, fromAddress: 'remotee@example.com', fromName: 'Remotee', encryption: 'starttls' }, credentials: { username: '', password: '' } },
};

export function IntegrationProfilesCard({ projects }: { projects: ProjectOption[] }) {
  const { tx } = useStandaloneI18n();
  const [projectKey, setProjectKey] = useState(projects[0]?.key ?? '');
  const [kind, setKind] = useState<IntegrationKind>('github');
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [configText, setConfigText] = useState(JSON.stringify(defaults.github.config, null, 2));
  const [credentialsText, setCredentialsText] = useState(JSON.stringify(defaults.github.credentials, null, 2));
  useEffect(() => { if (!projects.some((item) => item.key === projectKey)) setProjectKey(projects[0]?.key ?? ''); }, [projectKey, projects]);
  useEffect(() => { setConfigText(JSON.stringify(defaults[kind].config, null, 2)); setCredentialsText(JSON.stringify(defaults[kind].credentials, null, 2)); }, [kind]);
  const query = useQuery({
    queryKey: ['external', 'integrations', projectKey],
    queryFn: () => apiRequest<Envelope<{ items: IntegrationProfile[]; count: number }>>(`/api/v1/projects/${encodeURIComponent(projectKey)}/integrations`),
    enabled: Boolean(projectKey),
  });
  const create = useMutation({
    mutationFn: () => apiRequest<Envelope<IntegrationProfile>>(`/api/v1/projects/${encodeURIComponent(projectKey)}/integrations`, {
      method: 'POST', body: JSON.stringify({ key: key.trim(), name: name.trim(), kind, config: parseObject(configText), credentials: parseStringObject(credentialsText), enabled: true }),
    }),
    onSuccess: async () => { setKey(''); setName(''); toast(tx('docker.integrationSaved', 'Đã lưu integration profile.', 'Integration profile saved.'), 'success'); await query.refetch(); },
    onError: showError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiRequest<Envelope<{ deleted: boolean }>>(`/api/v1/projects/${encodeURIComponent(projectKey)}/integrations/${id}`, { method: 'DELETE' }),
    onSuccess: async () => { toast(tx('docker.integrationDeleted', 'Đã xoá integration profile.', 'Integration profile deleted.'), 'success'); await query.refetch(); },
    onError: showError,
  });
  const connect = useMutation({
    mutationFn: (id: number) => apiRequest<Envelope<{ authorizeUrl: string }>>(`/api/v1/projects/${encodeURIComponent(projectKey)}/integrations/${id}/connection`, { method: 'POST', body: '{}' }),
    onSuccess: (response) => window.open(response.data.authorizeUrl, '_blank', 'noopener,noreferrer'),
    onError: showError,
  });
  return <article className="stack-members-card"><header className="stack-scale-card-title"><span><CloudCog /></span><strong>{tx('docker.integrationProfiles', 'Integration profiles', 'Integration profiles')}</strong></header>
    <select value={projectKey} onChange={(event) => setProjectKey(event.target.value)}>{projects.map((item) => <option value={item.key} key={item.key}>{item.name}</option>)}</select>
    <div className="stack-scale-list">{query.data?.data.items.map((item) => <div className="stack-member-row" key={item.id}><div><strong>{item.name}</strong><small>{item.key} · {item.kind} · {item.connectionStatus}{item.lastError ? ` · ${item.lastError}` : ''}</small></div><div className="stack-profile-actions">{item.kind === 'github' || item.kind === 'gitlab' ? <button className="icon-button" type="button" onClick={() => connect.mutate(item.id)} aria-label="Connect"><ExternalLink /></button> : null}<button className="icon-button" type="button" onClick={() => remove.mutate(item.id)} aria-label="Delete"><Trash2 /></button></div></div>)}{query.data && !query.data.data.items.length ? <div><small>{tx('docker.noIntegrations', 'Chưa có integration profile.', 'No integration profiles yet.')}</small></div> : null}</div>
    <div className="stack-inline-form"><select value={kind} onChange={(event) => setKind(event.target.value as IntegrationKind)}><option value="github">GitHub App</option><option value="gitlab">GitLab App/OAuth</option><option value="registry">Registry</option><option value="s3">S3-compatible</option><option value="slack">Slack webhook</option><option value="telegram">Telegram bot</option><option value="smtp">SMTP email</option></select><input placeholder="profile-key" value={key} onChange={(event) => setKey(event.target.value)} /><input placeholder={tx('common.name', 'Tên', 'Name')} value={name} onChange={(event) => setName(event.target.value)} /><label>Config JSON<textarea rows={5} value={configText} onChange={(event) => setConfigText(event.target.value)} /></label><label>{tx('docker.credentialsWriteOnly', 'Credentials JSON (write-only)', 'Credentials JSON (write-only)')}<textarea rows={5} value={credentialsText} onChange={(event) => setCredentialsText(event.target.value)} /></label><button className="button button-primary button-small" type="button" disabled={!projectKey || !key.trim() || !name.trim() || create.isPending} onClick={() => create.mutate()}><Plus />{tx('common.add', 'Thêm', 'Add')}</button></div>
    {query.error ? <div className="notice">{errorText(query.error)}</div> : null}
  </article>;
}

function parseObject(value: string): Record<string, unknown> { const parsed: unknown = JSON.parse(value); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Config must be a JSON object.'); return parsed as Record<string, unknown>; }
function parseStringObject(value: string): Record<string, string> { const parsed = parseObject(value); const output: Record<string, string> = {}; for (const [key, item] of Object.entries(parsed)) { if (typeof item !== 'string') throw new Error('Credential values must be strings.'); output[key] = item; } return output; }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
function showError(error: unknown) { toast(errorText(error)); }
