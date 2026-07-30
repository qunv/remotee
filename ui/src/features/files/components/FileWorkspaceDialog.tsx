import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function FileWorkspaceDialog({ title, summary, eyebrow = 'FILE WORKSPACE', toolbar, footer, className = '', onClose, children }: {
  title: string;
  summary?: string;
  eyebrow?: string;
  toolbar?: ReactNode;
  footer?: ReactNode;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', keydown);
    document.body.classList.add('file-workspace-dialog-open');
    return () => {
      document.removeEventListener('keydown', keydown);
      document.body.classList.remove('file-workspace-dialog-open');
      previousFocus?.focus();
    };
  }, [onClose]);

  return <div className="modal-backdrop react-private-drive-backdrop react-file-workspace-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={`modal-card modal-card-wide private-drive-modal-card react-private-drive-dialog react-file-workspace-dialog ${className}`} role="dialog" aria-modal="true" aria-labelledby="react-file-workspace-dialog-title">
      <header className="private-drive-modal-heading">
        <div><p className="eyebrow">{eyebrow}</p><h3 id="react-file-workspace-dialog-title">{title}</h3>{summary ? <p className="muted">{summary}</p> : null}</div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Đóng"><X /></button>
      </header>
      {toolbar ? <div className="private-drive-modal-toolbar">{toolbar}</div> : null}
      <div className="private-drive-modal-body">{children}</div>
      <footer className="modal-actions">{footer ?? <button type="button" className="button button-secondary" onClick={onClose}>Đóng</button>}</footer>
    </section>
  </div>;
}
