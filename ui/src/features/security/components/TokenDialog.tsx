import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Clipboard, LoaderCircle } from 'lucide-react';
import { securityApi, type TokenInput, type TokenResourceRole, type TokenResourceScope } from '../security-api';
import { allowedTokenScopes } from '../security-model';
import { SecurityDialogFrame } from './SecurityDialogFrame';

export function TokenDialog({ open, role, busy, onClose, onCreate }: { open: boolean; role: string; busy: boolean; onClose: () => void; onCreate: (input: TokenInput) => Promise<{ rawToken: string; warning: string } | null> }) {
  const options = useQuery({ queryKey: ['security', 'token-scope-options'], queryFn: securityApi.tokenScopeOptions, enabled: open });
  const [name, setName] = useState('');
  const [days, setDays] = useState(30);
  const [scopes, setScopes] = useState<string[]>(['projects:read', 'stacks:read', 'deployments:read']);
  const [projects, setProjects] = useState<Record<number, TokenResourceRole>>({});
  const [stacks, setStacks] = useState<Record<number, TokenResourceRole>>({});
  const [rawToken, setRawToken] = useState('');
  useEffect(() => { if (open) { setName(''); setDays(30); setScopes(['projects:read', 'stacks:read', 'deployments:read']); setProjects({}); setStacks({}); setRawToken(''); } }, [open]);
  const external = useMemo(() => scopes.some((scope) => ['projects:read', 'stacks:read', 'deployments:read', 'deployments:write', 'webhooks:manage', 'integrations:manage', 'mcp:invoke'].includes(scope)), [scopes]);
  const toggle = (scope: string) => setScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);
  const toggleResource = (item: TokenResourceScope, current: Record<number, TokenResourceRole>, setCurrent: (next: Record<number, TokenResourceRole>) => void) => {
    const next = { ...current };
    if (next[item.id]) delete next[item.id]; else next[item.id] = item.role === 'viewer' ? 'viewer' : 'operator';
    setCurrent(next);
  };
  const setResourceRole = (id: number, value: TokenResourceRole, current: Record<number, TokenResourceRole>, setCurrent: (next: Record<number, TokenResourceRole>) => void) => setCurrent({ ...current, [id]: value });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await onCreate({
      name: name.trim(), expiresInDays: days, scopes,
      projectScopes: Object.entries(projects).map(([id, resourceRole]) => ({ id: Number(id), role: resourceRole })),
      stackScopes: Object.entries(stacks).map(([id, resourceRole]) => ({ id: Number(id), role: resourceRole })),
    });
    if (result) setRawToken(result.rawToken);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(rawToken); window.RemoteeCommandBridge?.toast?.('Đã sao chép token.', 'success'); }
    catch { window.RemoteeCommandBridge?.toast?.('Không thể sao chép token.', 'error'); }
  };
  return <SecurityDialogFrame open={open} title="Tạo API token" eyebrow="RESOURCE-SCOPED API TOKEN" detail="Scope hành động và resource role đều phải đủ; token external không thể chạy shell, terminal hay Docker primitive." onClose={onClose} initialFocus="#security-token-name">
    <form id="security-token-form" className="react-security-form" onSubmit={(event) => void submit(event)}>
      <label>Tên token<input id="security-token-name" maxLength={100} placeholder="Ví dụ: production deployment bot" value={name} onChange={(event) => setName(event.target.value)} required /></label>
      <label>Hết hạn sau<select id="security-token-expiry" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={365}>1 năm</option></select></label>
      <fieldset className="react-security-scope-fieldset"><legend>Phạm vi hành động</legend><div>{allowedTokenScopes(role).map(([scope, label]) => <label key={scope}><input type="checkbox" value={scope} checked={scopes.includes(scope)} onChange={() => toggle(scope)} /><span><strong>{label}</strong><small>{scope}</small></span></label>)}</div></fieldset>
      {external ? <><ResourceScopeField title="Project scope" items={options.data?.projects ?? []} selected={projects} onToggle={(item) => toggleResource(item, projects, setProjects)} onRole={(id, value) => setResourceRole(id, value, projects, setProjects)} /><ResourceScopeField title="Stack override (optional)" items={options.data?.stacks ?? []} selected={stacks} onToggle={(item) => toggleResource(item, stacks, setStacks)} onRole={(id, value) => setResourceRole(id, value, stacks, setStacks)} /></> : null}
      {options.error ? <div className="notice">{options.error instanceof Error ? options.error.message : String(options.error)}</div> : null}
      {rawToken ? <div id="security-token-result" className="react-security-secret-result"><strong><Check /> Token chỉ hiển thị một lần</strong><div><input id="security-token-raw" value={rawToken} readOnly /><button id="security-copy-token" className="button button-secondary button-small" type="button" onClick={() => void copy()}><Clipboard /> Sao chép</button></div></div> : null}
      <footer><button className="button button-secondary" type="button" onClick={onClose}>Đóng</button><button id="security-token-submit" className="button button-primary" type="submit" disabled={busy || !name.trim() || !scopes.length || (external && !Object.keys(projects).length && !Object.keys(stacks).length)}>{busy ? <LoaderCircle className="is-spinning" /> : null}{rawToken ? 'Tạo token khác' : 'Tạo token'}</button></footer>
    </form>
  </SecurityDialogFrame>;
}

function ResourceScopeField({ title, items, selected, onToggle, onRole }: { title: string; items: TokenResourceScope[]; selected: Record<number, TokenResourceRole>; onToggle: (item: TokenResourceScope) => void; onRole: (id: number, role: TokenResourceRole) => void }) {
  return <fieldset className="react-security-scope-fieldset"><legend>{title}</legend><div>{items.map((item) => <label key={item.id}><input type="checkbox" checked={Boolean(selected[item.id])} onChange={() => onToggle(item)} /><span><strong>{item.name}</strong><small>{item.key} · current {item.role}</small></span>{selected[item.id] ? <select value={selected[item.id]} onChange={(event) => onRole(item.id, event.target.value as TokenResourceRole)} onClick={(event) => event.stopPropagation()}><option value="viewer">viewer</option>{item.role !== 'viewer' ? <option value="operator">operator</option> : null}{item.role === 'admin' ? <option value="admin">admin</option> : null}</select> : null}</label>)}</div></fieldset>;
}
