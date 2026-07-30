import { Search } from 'lucide-react';
import type { AuditEvent } from '../activity-api';
import { auditCategory, auditCategoryLabel, formatAuditDate } from '../activity-model';

export function ActivityTable({ events, loading, onInspect }: { events: AuditEvent[]; loading: boolean; onInspect: (event: AuditEvent) => void }) {
  return (
    <section className="panel react-activity-table-panel" aria-busy={loading}>
      <div className="table-wrap"><table className="react-activity-table"><thead><tr><th>Time</th><th>Actor</th><th>Category</th><th>Action</th><th>Target</th><th /></tr></thead><tbody id="audit-table-body">
        {events.map((event) => { const category = auditCategory(event.action); return <tr data-audit-event-id={event.id} key={event.id}><td>{formatAuditDate(event.createdAt)}</td><td>{event.actor}</td><td><span className={`react-audit-category is-${category}`}>{auditCategoryLabel(category)}</span></td><td><strong className="react-audit-action">{event.action}</strong></td><td><code className="react-audit-target" title={event.target}>{event.target}</code></td><td><button className="react-audit-inspect" type="button" data-inspect-audit={event.id} onClick={() => onInspect(event)}><Search /> Inspect</button></td></tr>; })}
        {!loading && !events.length ? <tr><td colSpan={6} className="empty-state">Không có audit event phù hợp.</td></tr> : null}
        {loading && !events.length ? <tr><td colSpan={6} className="empty-state">Đang tải audit log…</td></tr> : null}
      </tbody></table></div>
      <footer>API hiện cung cấp 20 event gần nhất. Filters được áp dụng trên tập dữ liệu này.</footer>
    </section>
  );
}
