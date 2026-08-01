import { KeyRound, Plus } from 'lucide-react';
import type { SecurityToken } from '../security-api';
import { securityDate } from '../security-model';
import { SecurityEmpty, SecurityPanel, StatePill } from './SecurityPanel';

export function TokensPanel({ tokens, loading, busy, onCreate, onRevoke }: { tokens: SecurityToken[]; loading: boolean; busy: boolean; onCreate: () => void; onRevoke: (item: SecurityToken) => void }) {
  return <SecurityPanel eyebrow="SCOPED API ACCESS" title="API tokens" detail="Token chỉ hiển thị một lần, có thời hạn và scope riêng." action={<button id="security-open-token-form" className="button button-primary button-small" type="button" onClick={onCreate}><Plus /> Tạo token</button>}>
    <div id="security-token-list" className="react-security-list">{loading ? <SecurityEmpty>Đang tải API token…</SecurityEmpty> : tokens.length ? tokens.map((item) => <article key={item.id}><span><KeyRound /></span><div><div><strong>{item.name}</strong><StatePill active={item.active} /></div><small>{item.tokenPrefix} · {item.scopes.join(', ')}</small><small>{item.projectScopes.length ? `Projects: ${item.projectScopes.map((scope) => `${scope.key}:${scope.role}`).join(', ')}` : 'No project scope'}{item.stackScopes.length ? ` · Stacks: ${item.stackScopes.map((scope) => `${scope.key}:${scope.role}`).join(', ')}` : ''}</small><small>Hết hạn {securityDate(item.expiresAt)}{item.lastUsedAt ? ` · dùng gần nhất ${securityDate(item.lastUsedAt)}` : ''}</small></div>{item.active ? <button className="button button-danger button-small" type="button" data-security-revoke-token={item.id} onClick={() => onRevoke(item)} disabled={busy}>Thu hồi</button> : null}</article>) : <SecurityEmpty>Chưa có API token.</SecurityEmpty>}</div>
  </SecurityPanel>;
}
