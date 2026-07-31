import { RefreshCw } from 'lucide-react';
import { SearchField } from '../../../components/ui';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditCategoryFilter, AuditFilters } from '../activity-model';

export function ActivityFilters({ filters, actors, refreshing, onChange, onRefresh }: {
  filters: AuditFilters;
  actors: string[];
  refreshing: boolean;
  onChange: (filters: AuditFilters) => void;
  onRefresh: () => void;
}) {
  const { tx } = useStandaloneI18n();
  return (
    <section className="panel react-activity-filters">
      <SearchField id="audit-search" value={filters.query} onChange={(query) => onChange({ ...filters, query })} placeholder={tx('audit.searchPlaceholder', 'Tìm người thực hiện, hành động, đối tượng hoặc chi tiết…', 'Search actor, action, target, or details…')} label={tx('audit.searchLabel', 'Tìm sự kiện audit', 'Search audit events')} />
      <label><span>{tx('audit.category', 'Nhóm', 'Category')}</span><select id="audit-category-filter" value={filters.category} onChange={(event) => onChange({ ...filters, category: event.target.value as AuditCategoryFilter })}><option value="all">{tx('common.all', 'Tất cả', 'All')}</option><option value="infrastructure">{tx('audit.infrastructure', 'Hạ tầng', 'Infrastructure')}</option><option value="access">{tx('audit.accessSecurity', 'Truy cập và bảo mật', 'Access & Security')}</option><option value="storage">{tx('audit.storage', 'Lưu trữ', 'Storage')}</option><option value="system">{tx('audit.system', 'Hệ thống', 'System')}</option></select></label>
      <label><span>{tx('audit.actor', 'Người thực hiện', 'Actor')}</span><select id="audit-actor-filter" value={filters.actor} onChange={(event) => onChange({ ...filters, actor: event.target.value })}><option value="all">{tx('audit.allActors', 'Tất cả người thực hiện', 'All actors')}</option>{actors.map((actor) => <option value={actor} key={actor}>{actor}</option>)}</select></label>
      <button id="audit-refresh-button" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}><RefreshCw className={refreshing ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button>
    </section>
  );
}
