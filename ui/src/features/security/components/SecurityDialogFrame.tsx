import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function SecurityDialogFrame({ open, title, eyebrow, detail, children, onClose, initialFocus }: { open: boolean; title: string; eyebrow: string; detail?: string; children: ReactNode; onClose: () => void; initialFocus?: string }) {
  const frame = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('domain-modal-open');
    window.requestAnimationFrame(() => frame.current?.querySelector<HTMLElement>(initialFocus || 'input,button')?.focus());
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[data-react-security-reauth="true"]')) { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => { document.body.classList.remove('domain-modal-open'); document.removeEventListener('keydown', onKey, true); window.requestAnimationFrame(() => previousFocus.current?.isConnected && previousFocus.current.focus()); };
  }, [initialFocus, onClose, open]);
  if (!open) return null;
  return <div className="react-security-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section ref={frame} className="react-security-modal" role="dialog" aria-modal="true" aria-labelledby="react-security-dialog-title"><header><div><p className="eyebrow">{eyebrow}</p><h3 id="react-security-dialog-title">{title}</h3>{detail ? <p className="muted">{detail}</p> : null}</div><button type="button" aria-label="Đóng" onClick={onClose}><X /></button></header>{children}</section></div>;
}
