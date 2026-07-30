import type { AuditEvent } from './activity-api';

export type AuditCategory = 'infrastructure' | 'access' | 'storage' | 'system';
export type AuditCategoryFilter = 'all' | AuditCategory;

export interface AuditFilters {
  query: string;
  category: AuditCategoryFilter;
  actor: string;
}

export function auditCategory(action = ''): AuditCategory {
  const value = action.toLocaleLowerCase();
  if (/(docker|stack|container|image|deploy|restart|rebuild|compose)/.test(value)) return 'infrastructure';
  if (/(user|site|role|session|token|security|allowlist|vault|password|auth|login)/.test(value)) return 'access';
  if (/(file|folder|share|upload|archive|drive|trash)/.test(value)) return 'storage';
  return 'system';
}

export function auditCategoryLabel(category: AuditCategory): string {
  if (category === 'infrastructure') return 'Infrastructure';
  if (category === 'access') return 'Access & Security';
  if (category === 'storage') return 'Storage';
  return 'System';
}

export function filterAuditEvents(events: AuditEvent[], filters: AuditFilters): AuditEvent[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return events.filter((event) => {
    const matchesQuery = !query || [event.actor, event.action, event.target, JSON.stringify(event.details ?? {})]
      .some((value) => String(value ?? '').toLocaleLowerCase().includes(query));
    const category = auditCategory(event.action);
    return matchesQuery
      && (filters.category === 'all' || category === filters.category)
      && (filters.actor === 'all' || event.actor === filters.actor);
  });
}

export function auditActors(events: AuditEvent[]): string[] {
  return [...new Set(events.map((event) => event.actor))].sort((left, right) => left.localeCompare(right));
}

export function auditSummary(events: AuditEvent[], visible: AuditEvent[]) {
  return {
    recent: events.length,
    visible: visible.length,
    actors: new Set(events.map((event) => event.actor)).size,
    categories: new Set(events.map((event) => auditCategory(event.action))).size,
  };
}

export function formatAuditDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'vi', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(date);
}

export function auditDetailsJson(details: unknown): string {
  return JSON.stringify(details ?? {}, null, 2);
}
