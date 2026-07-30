import type { ReactNode } from 'react';

export function SecurityPanel({ eyebrow, title, detail, action, children, className = '' }: {
  eyebrow: string; title: string; detail: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`panel react-security-panel ${className}`.trim()}><header><div><p className="eyebrow">{eyebrow}</p><h3>{title}</h3><p className="muted">{detail}</p></div>{action}</header>{children}</section>;
}

export function SecurityEmpty({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={`react-security-empty${error ? ' is-error' : ''}`}>{children}</div>;
}

export function StatePill({ active, activeLabel = 'Active', inactiveLabel = 'Revoked' }: { active: boolean; activeLabel?: string; inactiveLabel?: string }) {
  return <span className={`react-security-state${active ? ' is-active' : ' is-inactive'}`}>{active ? activeLabel : inactiveLabel}</span>;
}
