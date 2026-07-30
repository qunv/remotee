import { FormEvent, useEffect, useState } from 'react';
import { Check, Clipboard, LoaderCircle } from 'lucide-react';
import type { TokenInput } from '../security-api';
import { allowedTokenScopes } from '../security-model';
import { SecurityDialogFrame } from './SecurityDialogFrame';

export function TokenDialog({ open, role, busy, onClose, onCreate }: { open: boolean; role: string; busy: boolean; onClose: () => void; onCreate: (input: TokenInput) => Promise<{ rawToken: string; warning: string } | null> }) {
  const [name, setName] = useState('');
  const [days, setDays] = useState(30);
  const [scopes, setScopes] = useState<string[]>(['read']);
  const [rawToken, setRawToken] = useState('');
  useEffect(() => { if (open) { setName(''); setDays(30); setScopes(['read']); setRawToken(''); } }, [open]);
  const toggle = (scope: string) => setScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await onCreate({ name: name.trim(), expiresInDays: days, scopes });
    if (result) setRawToken(result.rawToken);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(rawToken); window.RemoteeCommandBridge?.toast?.('Đã sao chép token.', 'success'); }
    catch { window.RemoteeCommandBridge?.toast?.('Không thể sao chép token.', 'error'); }
  };
  return <SecurityDialogFrame open={open} title="Tạo API token" eyebrow="SCOPED API TOKEN" detail="Chỉ cấp đúng phạm vi cần thiết. Token chỉ được hiển thị một lần." onClose={onClose} initialFocus="#security-token-name">
    <form id="security-token-form" className="react-security-form" onSubmit={(event) => void submit(event)}>
      <label>Tên token<input id="security-token-name" maxLength={100} placeholder="Ví dụ: CI firmware builder" value={name} onChange={(event) => setName(event.target.value)} required /></label>
      <label>Hết hạn sau<select id="security-token-expiry" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={365}>1 năm</option></select></label>
      <fieldset className="react-security-scope-fieldset"><legend>Phạm vi quyền</legend><div>{allowedTokenScopes(role).map(([scope, label]) => <label key={scope}><input type="checkbox" value={scope} checked={scopes.includes(scope)} onChange={() => toggle(scope)} /><span><strong>{label}</strong><small>{scope}</small></span></label>)}</div></fieldset>
      {rawToken ? <div id="security-token-result" className="react-security-secret-result"><strong><Check /> Token chỉ hiển thị một lần</strong><div><input id="security-token-raw" value={rawToken} readOnly /><button id="security-copy-token" className="button button-secondary button-small" type="button" onClick={() => void copy()}><Clipboard /> Sao chép</button></div></div> : null}
      <footer><button className="button button-secondary" type="button" onClick={onClose}>Đóng</button><button id="security-token-submit" className="button button-primary" type="submit" disabled={busy || !name.trim() || !scopes.length}>{busy ? <LoaderCircle className="is-spinning" /> : null}{rawToken ? 'Tạo token khác' : 'Tạo token'}</button></footer>
    </form>
  </SecurityDialogFrame>;
}
