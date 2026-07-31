import { useCallback, useMemo, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { QueryNotice, WorkspaceHeader } from '../../components/ui';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import type { AuditEvent } from './activity-api';
import { auditActors, filterAuditEvents, type AuditFilters } from './activity-model';
import { useActivity } from './hooks/useActivity';
import { ActivityFilters } from './components/ActivityFilters';
import { ActivitySummary } from './components/ActivitySummary';
import { ActivityTable } from './components/ActivityTable';
import { AuditDetailDrawer } from './components/AuditDetailDrawer';
import { IntegrityBanner } from './components/IntegrityBanner';
import './activity.css';

const defaultFilters: AuditFilters = { query: '', category: 'all', actor: 'all' };

export function ActivityPage({ user }: { user: RemoteeUser }) {
  const { compare, tx } = useStandaloneI18n();
  const { eventsQuery, integrityQuery } = useActivity();
  const events = eventsQuery.data?.items ?? [];
  const [filters, setFilters] = useState(defaultFilters);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const closeDetail = useCallback(() => setSelectedEvent(null), []);
  const visibleEvents = useMemo(() => filterAuditEvents(events, filters), [events, filters]);
  const actors = useMemo(() => auditActors(events, compare), [compare, events]);

  if (user.role !== 'admin') {
    const message = tx('audit.adminOnly', 'Chức năng này chỉ dành cho quản trị viên.', 'This feature is available to administrators only.');
    return <QueryNotice error={new Error(message)} fallback={tx('audit.noAccess', 'Bạn không có quyền mở trang Hoạt động.', 'You do not have permission to open Activity.')} />;
  }

  const refresh = async () => {
    await Promise.all([eventsQuery.refetch(), integrityQuery.refetch()]);
  };

  return (
    <section className="react-activity-page" data-react-activity="true" aria-busy={eventsQuery.isFetching || integrityQuery.isFetching}>
      <WorkspaceHeader
        eyebrow={tx('audit.headerKicker', 'NHẬT KÝ AUDIT', 'AUDIT TRAIL')}
        title={tx('audit.header', 'Lịch sử hoạt động và thay đổi', 'Activity and change history')}
        description={tx('audit.headerDetail', 'Điều tra ai đã thay đổi gì, trên đối tượng nào và vào thời điểm nào. Dữ liệu audit được bảo vệ bởi chuỗi băm bất biến.', 'Investigate who changed what, on which target, and when. Audit data is protected by an immutable hash chain.')}
        meta={<span className="mode-label"><ScrollText /> {tx('audit.latestCount', '{{count}} sự kiện gần nhất', 'Latest {{count}} events', { count: 20 })}</span>}
        actions={<button className="button button-secondary button-small" type="button" onClick={() => void refresh()} disabled={eventsQuery.isFetching || integrityQuery.isFetching}><RefreshCw className={eventsQuery.isFetching || integrityQuery.isFetching ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button>}
      />
      <IntegrityBanner integrity={integrityQuery.data ?? null} loading={integrityQuery.isPending} />
      <ActivitySummary events={events} visible={visibleEvents} />
      <ActivityFilters filters={filters} actors={actors} refreshing={eventsQuery.isFetching || integrityQuery.isFetching} onChange={setFilters} onRefresh={() => void refresh()} />
      {eventsQuery.error ? <QueryNotice error={eventsQuery.error} fallback={tx('audit.cannotRead', 'Không thể đọc nhật ký hoạt động.', 'Unable to read the activity log.')} /> : null}
      {integrityQuery.error ? <QueryNotice error={integrityQuery.error} fallback={tx('audit.integrityFailed', 'Không thể kiểm tra chuỗi audit.', 'Unable to verify the audit chain.')} /> : null}
      <ActivityTable events={visibleEvents} loading={eventsQuery.isPending} onInspect={setSelectedEvent} />
      <AuditDetailDrawer event={selectedEvent} onClose={closeDetail} />
    </section>
  );
}
