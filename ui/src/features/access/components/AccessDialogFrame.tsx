import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function AccessDialogFrame({ open, titleId, title, eyebrow, description, wide = false, busy, onClose, children }: {
  open: boolean;
  titleId: string;
  title: string;
  eyebrow: string;
  description?: string;
  wide?: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('react-domain-modal-open');
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener('keydown', close, true);
    return () => {
      document.body.classList.remove('react-domain-modal-open');
      document.removeEventListener('keydown', close, true);
    };
  }, [busy, onClose, open]);
  if (!open) return null;
  return (
    <div className="react-access-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className={`react-access-modal${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header>
          <div><p className="eyebrow">{eyebrow}</p><h3 id={titleId}>{title}</h3>{description ? <p className="muted">{description}</p> : null}</div>
          <button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Đóng"><X /></button>
        </header>
        {children}
      </section>
    </div>
  );
}
