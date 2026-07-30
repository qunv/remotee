import { Boxes, Eye, UserRound, UsersRound } from 'lucide-react';
import type { AuditEvent } from '../activity-api';
import { auditSummary } from '../activity-model';

export function ActivitySummary({ events, visible }: { events: AuditEvent[]; visible: AuditEvent[] }) {
  const summary = auditSummary(events, visible);
  const items = [
    { id: 'audit-count', value: summary.recent, label: 'Recent events', icon: Boxes },
    { id: 'audit-visible-count', value: summary.visible, label: 'Events hiển thị', icon: Eye },
    { id: 'audit-actor-count', value: summary.actors, label: 'Actors', icon: UsersRound },
    { id: 'audit-category-count', value: summary.categories, label: 'Categories', icon: UserRound },
  ];
  return <section className="react-activity-summary" aria-label="Tổng quan audit">{items.map(({ id, value, label, icon: Icon }) => <article key={id}><span><Icon /></span><div><strong id={id}>{value}</strong><small>{label}</small></div></article>)}</section>;
}
