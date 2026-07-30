import { BellRing, KeyRound, Network, ScrollText, Smartphone } from 'lucide-react';
import type { AuditIntegrity, SecurityNotification, SecuritySession, SecurityToken } from '../security-api';

export function SecuritySummary({ sessions, tokens, notifications, allowlistCount, audit, admin }: {
  sessions: SecuritySession[]; tokens: SecurityToken[]; notifications: SecurityNotification[]; allowlistCount: number; audit: AuditIntegrity | null; admin: boolean;
}) {
  const items = [
    { icon: Smartphone, value: sessions.filter((item) => item.active).length, label: 'Phiên đang hoạt động' },
    { icon: KeyRound, value: tokens.filter((item) => item.active).length, label: 'API token còn hiệu lực' },
    { icon: BellRing, value: notifications.filter((item) => !item.read).length, label: 'Cảnh báo chưa đọc' },
    ...(admin ? [{ icon: Network, value: allowlistCount, label: 'Network rules' }, { icon: ScrollText, value: audit?.valid ? 'Valid' : audit ? 'Invalid' : '–', label: 'Audit hash chain' }] : []),
  ];
  return <section className={`react-security-summary${admin ? ' is-admin' : ''}`}>{items.map(({ icon: Icon, value, label }) => <article key={label}><span><Icon /></span><div><strong>{value}</strong><small>{label}</small></div></article>)}</section>;
}
