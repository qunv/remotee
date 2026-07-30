import type { ReactNode } from 'react';

export function SettingsSection({ id, eyebrow, title, description, badge = 'Cá nhân', children }: {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="panel react-settings-section" tabIndex={-1}>
      <header><div><p className="eyebrow">{eyebrow}</p><h3>{title}</h3><p className="muted">{description}</p></div><span>{badge}</span></header>
      <div className="react-settings-section-body">{children}</div>
    </section>
  );
}
