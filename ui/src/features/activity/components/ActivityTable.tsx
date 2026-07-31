import { Search } from 'lucide-react';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditEvent } from '../activity-api';
import { auditActionLabel, auditCategory, auditCategoryLabel, formatAuditDate } from '../activity-model';

export function ActivityTable({ events, loading, onInspect }: { events: AuditEvent[]; loading: boolean; onInspect: (event: AuditEvent) => void }) {
  const { formatDate, tx } = useStandaloneI18n();
  return (
    <section className="panel react-activity-table-panel" aria-busy={loading}>
      <div className="table-wrap"><table className="react-activity-table"><thead><tr><th>{tx('audit.time', 'Thời gian', 'Time')}</th><th>{tx('audit.actor', 'Người thực hiện', 'Actor')}</th><th>{tx('audit.category', 'Nhóm', 'Category')}</th><th>{tx('audit.action', 'Hành động', 'Action')}</th><th>{tx('audit.target', 'Đối tượng', 'Target')}</th><th /></tr></thead><tbody id="audit-table-body">
        {events.map((event) => { const category = auditCategory(event.action); return <tr data-audit-event-id={event.id} key={event.id}><td>{formatAuditDate(event.createdAt, formatDate)}</td><td>{event.actor}</td><td><span className={`react-audit-category is-${category}`}>{auditCategoryLabel(category, tx)}</span></td><td><strong className="react-audit-action" title={event.action}>{auditActionLabel(event.action, tx)}</strong></td><td><code className="react-audit-target" title={event.target}>{event.target}</code></td><td><button className="react-audit-inspect" type="button" data-inspect-audit={event.id} onClick={() => onInspect(event)}><Search /> {tx('common.inspect', 'Kiểm tra', 'Inspect')}</button></td></tr>; })}
        {!loading && !events.length ? <tr><td colSpan={6} className="empty-state">{tx('audit.noMatches', 'Không có sự kiện phù hợp với bộ lọc.', 'No events match the filters.')}</td></tr> : null}
        {loading && !events.length ? <tr><td colSpan={6} className="empty-state">{tx('audit.loading', 'Đang tải nhật ký audit…', 'Loading audit log…')}</td></tr> : null}
      </tbody></table></div>
      <footer>{tx('audit.limitDetail', 'API hiện cung cấp {{count}} sự kiện gần nhất. Bộ lọc được áp dụng trên tập dữ liệu này.', 'The API currently provides the latest {{count}} events. Filters are applied to this data set.', { count: 20 })}</footer>
    </section>
  );
}
