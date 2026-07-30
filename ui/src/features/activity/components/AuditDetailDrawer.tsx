import { useEffect, useRef } from 'react';
import { Clipboard, X } from 'lucide-react';
import type { AuditEvent } from '../activity-api';
import { auditCategory, auditCategoryLabel, auditDetailsJson, formatAuditDate } from '../activity-model';

export function AuditDetailDrawer({ event, onClose }: { event: AuditEvent | null; onClose: () => void }) {
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!event) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('react-domain-modal-open');
    const handleKey = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Escape') return;
      keyboardEvent.preventDefault();
      keyboardEvent.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener('keydown', handleKey, true);
    window.setTimeout(() => closeButton.current?.focus(), 0);
    return () => {
      document.body.classList.remove('react-domain-modal-open');
      document.removeEventListener('keydown', handleKey, true);
      previousFocus.current?.isConnected ? previousFocus.current.focus() : document.querySelector<HTMLElement>('#screen-root')?.focus();
    };
  }, [event, onClose]);
  if (!event) return null;
  const category = auditCategory(event.action);
  const details = auditDetailsJson(event.details);
  const copy = async () => {
    try { await navigator.clipboard.writeText(details); window.RemoteeCommandBridge?.toast?.('Đã sao chép audit details.', 'success'); }
    catch { window.RemoteeCommandBridge?.toast?.('Không thể sao chép audit details.', 'error'); }
  };
  return <>
    <button id="audit-detail-backdrop" className="react-audit-detail-backdrop" type="button" tabIndex={-1} aria-label="Đóng chi tiết audit" onClick={onClose} />
    <aside id="audit-detail-drawer" className="react-audit-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="audit-detail-title" data-audit-event-id={event.id}>
      <header><div><p className="eyebrow">AUDIT EVENT</p><h3 id="audit-detail-title">{event.action}</h3></div><button id="audit-detail-close" ref={closeButton} type="button" onClick={onClose} aria-label="Đóng"><X /></button></header>
      <dl id="audit-detail-metadata">{[['Actor', event.actor], ['Category', auditCategoryLabel(category)], ['Target', event.target], ['Created at', formatAuditDate(event.createdAt)], ['Event ID', String(event.id)]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '–'}</dd></div>)}</dl>
      <section><div><strong>Details</strong><button id="audit-copy-details" className="button button-secondary button-small" type="button" onClick={() => void copy()}><Clipboard /> Copy JSON</button></div><pre id="audit-detail-json">{details}</pre></section>
    </aside>
  </>;
}
