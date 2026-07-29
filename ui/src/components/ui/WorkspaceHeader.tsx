import type { ReactNode } from 'react';

interface WorkspaceHeaderProps {
  eyebrow: string;
  title: string;
  description?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function WorkspaceHeader({ eyebrow, title, description, meta, actions, className = '' }: WorkspaceHeaderProps) {
  return (
    <header className={`ui-workspace-header ${className}`.trim()}>
      <div className="ui-workspace-heading">
        <p className="eyebrow">{eyebrow}</p>
        <h3>{title}</h3>
        {description ? <p className="muted">{description}</p> : null}
      </div>
      <div className="ui-workspace-actions">
        {meta}
        {actions}
      </div>
    </header>
  );
}
