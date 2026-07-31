import { Boxes, Eye, UserRound, UsersRound } from 'lucide-react';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditEvent } from '../activity-api';
import { auditSummary } from '../activity-model';

export function ActivitySummary({ events, visible }: { events: AuditEvent[]; visible: AuditEvent[] }) {
  const { tx } = useStandaloneI18n();
  const summary = auditSummary(events, visible);
  const items = [
    { id: 'audit-count', value: summary.recent, label: tx('audit.recentEvents', 'Sự kiện gần đây', 'Recent events'), icon: Boxes },
    { id: 'audit-visible-count', value: summary.visible, label: tx('audit.visibleEvents', 'Sự kiện hiển thị', 'Visible events'), icon: Eye },
    { id: 'audit-actor-count', value: summary.actors, label: tx('audit.actors', 'Người thực hiện', 'Actors'), icon: UsersRound },
    { id: 'audit-category-count', value: summary.categories, label: tx('audit.categories', 'Nhóm sự kiện', 'Categories'), icon: UserRound },
  ];
  return <section className="react-activity-summary" aria-label={tx('audit.overviewLabel', 'Tổng quan audit', 'Audit overview')}>{items.map(({ id, value, label, icon: Icon }) => <article key={id}><span><Icon /></span><div><strong id={id}>{value}</strong><small>{label}</small></div></article>)}</section>;
}
