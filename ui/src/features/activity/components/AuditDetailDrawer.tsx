import { useEffect, useRef } from 'react';
import { Clipboard, X } from 'lucide-react';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditEvent } from '../activity-api';
import { auditActionLabel, auditCategory, auditCategoryLabel, auditDetailsJson, formatAuditDate } from '../activity-model';

export function AuditDetailDrawer({ event, onClose }: { event: AuditEvent | null; onClose: () => void }) {
  const { formatDate, tx } = useStandaloneI18n();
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
    try { await navigator.clipboard.writeText(details); window.RemoteeCommandBridge?.toast?.(tx('audit.copySuccess', 'Đã sao chép chi tiết audit.', 'Audit details copied.'), 'success'); }
    catch { window.RemoteeCommandBridge?.toast?.(tx('audit.copyFailed', 'Không thể sao chép chi tiết audit.', 'Unable to copy audit details.'), 'error'); }
  };
  const metadata = [
    [tx('audit.actor', 'Người thực hiện', 'Actor'), event.actor],
    [tx('audit.category', 'Nhóm', 'Category'), auditCategoryLabel(category, tx)],
    [tx('audit.target', 'Đối tượng', 'Target'), event.target],
    [tx('audit.createdAt', 'Thời điểm tạo', 'Created at'), formatAuditDate(event.createdAt, formatDate)],
    [tx('audit.eventId', 'Mã sự kiện', 'Event ID'), String(event.id)],
  ];
  return <>
    <button id="audit-detail-backdrop" className="react-audit-detail-backdrop" type="button" tabIndex={-1} aria-label={tx('audit.closeDetail', 'Đóng chi tiết audit', 'Close audit details')} onClick={onClose} />
    <aside id="audit-detail-drawer" className="react-audit-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="audit-detail-title" data-audit-event-id={event.id}>
      <header><div><p className="eyebrow">{tx('audit.event', 'SỰ KIỆN AUDIT', 'AUDIT EVENT')}</p><h3 id="audit-detail-title" title={event.action}>{auditActionLabel(event.action, tx)}</h3></div><button id="audit-detail-close" ref={closeButton} type="button" onClick={onClose} aria-label={tx('common.close', 'Đóng', 'Close')}><X /></button></header>
      <dl id="audit-detail-metadata">{metadata.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '–'}</dd></div>)}</dl>
      <section><div><strong>{tx('audit.details', 'Chi tiết', 'Details')}</strong><button id="audit-copy-details" className="button button-secondary button-small" type="button" onClick={() => void copy()}><Clipboard /> {tx('audit.copyJson', 'Sao chép JSON', 'Copy JSON')}</button></div><pre id="audit-detail-json">{details}</pre></section>
    </aside>
  </>;
}
