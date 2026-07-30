import { RefreshCw } from 'lucide-react';
import { SearchField } from '../../../components/ui';
import type { AuditCategoryFilter, AuditFilters } from '../activity-model';

export function ActivityFilters({ filters, actors, refreshing, onChange, onRefresh }: {
  filters: AuditFilters;
  actors: string[];
  refreshing: boolean;
  onChange: (filters: AuditFilters) => void;
  onRefresh: () => void;
}) {
  return (
    <section className="panel react-activity-filters">
      <SearchField id="audit-search" value={filters.query} onChange={(query) => onChange({ ...filters, query })} placeholder="Tìm actor, action, target hoặc details…" label="Tìm audit event" />
      <label><span>Category</span><select id="audit-category-filter" value={filters.category} onChange={(event) => onChange({ ...filters, category: event.target.value as AuditCategoryFilter })}><option value="all">Tất cả</option><option value="infrastructure">Infrastructure</option><option value="access">Access & Security</option><option value="storage">Storage</option><option value="system">System</option></select></label>
      <label><span>Actor</span><select id="audit-actor-filter" value={filters.actor} onChange={(event) => onChange({ ...filters, actor: event.target.value })}><option value="all">Tất cả actors</option>{actors.map((actor) => <option value={actor} key={actor}>{actor}</option>)}</select></label>
      <button id="audit-refresh-button" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}><RefreshCw className={refreshing ? 'is-spinning' : ''} /> Refresh</button>
    </section>
  );
}
