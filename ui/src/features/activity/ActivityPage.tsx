import { useCallback, useMemo, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { QueryNotice, WorkspaceHeader } from '../../components/ui';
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
  const { eventsQuery, integrityQuery } = useActivity();
  const events = eventsQuery.data?.items ?? [];
  const [filters, setFilters] = useState(defaultFilters);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const closeDetail = useCallback(() => setSelectedEvent(null), []);
  const visibleEvents = useMemo(() => filterAuditEvents(events, filters), [events, filters]);
  const actors = useMemo(() => auditActors(events), [events]);

  if (user.role !== 'admin') {
    return <QueryNotice error={new Error('Chức năng này chỉ dành cho quản trị viên.')} fallback="Bạn không có quyền mở Activity." />;
  }

  const refresh = async () => {
    await Promise.all([eventsQuery.refetch(), integrityQuery.refetch()]);
  };

  return (
    <section className="react-activity-page" data-react-activity="true" aria-busy={eventsQuery.isFetching || integrityQuery.isFetching}>
      <WorkspaceHeader
        eyebrow="AUDIT TRAIL"
        title="Activity and change history"
        description="Điều tra ai đã thay đổi gì, trên đối tượng nào và vào thời điểm nào. Dữ liệu audit được bảo vệ bởi hash chain bất biến."
        meta={<span className="mode-label"><ScrollText /> 20 events gần nhất</span>}
        actions={<button className="button button-secondary button-small" type="button" onClick={() => void refresh()} disabled={eventsQuery.isFetching || integrityQuery.isFetching}><RefreshCw className={eventsQuery.isFetching || integrityQuery.isFetching ? 'is-spinning' : ''} /> Làm mới</button>}
      />
      <IntegrityBanner integrity={integrityQuery.data ?? null} loading={integrityQuery.isPending} />
      <ActivitySummary events={events} visible={visibleEvents} />
      <ActivityFilters filters={filters} actors={actors} refreshing={eventsQuery.isFetching || integrityQuery.isFetching} onChange={setFilters} onRefresh={() => void refresh()} />
      {eventsQuery.error ? <QueryNotice error={eventsQuery.error} fallback="Không thể đọc nhật ký hoạt động." /> : null}
      {integrityQuery.error ? <QueryNotice error={integrityQuery.error} fallback="Không thể kiểm tra chuỗi audit." /> : null}
      <ActivityTable events={visibleEvents} loading={eventsQuery.isPending} onInspect={setSelectedEvent} />
      <AuditDetailDrawer event={selectedEvent} onClose={closeDetail} />
    </section>
  );
}
