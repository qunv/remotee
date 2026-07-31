import type { StandaloneTranslate } from '../i18n/useStandaloneI18n';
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

export function auditCategoryLabel(category: AuditCategory, tx: StandaloneTranslate): string {
  if (category === 'infrastructure') return tx('audit.infrastructure', 'Hạ tầng', 'Infrastructure');
  if (category === 'access') return tx('audit.accessSecurity', 'Truy cập và bảo mật', 'Access & Security');
  if (category === 'storage') return tx('audit.storage', 'Lưu trữ', 'Storage');
  return tx('audit.system', 'Hệ thống', 'System');
}

const actionFallbacks: Record<string, [string, string]> = {
  'settings.preferences.update': ['Cập nhật tùy chọn', 'Updated preferences'],
  'security.reauthenticate': ['Xác minh lại danh tính', 'Reauthenticated identity'],
  'security.session.revoke': ['Thu hồi phiên đăng nhập', 'Revoked session'],
  'security.sessions.revoke_others': ['Thu hồi các phiên khác', 'Revoked other sessions'],
  'security.token.create': ['Tạo API token', 'Created API token'],
  'security.token.revoke': ['Thu hồi API token', 'Revoked API token'],
  'security.allowlist.create': ['Thêm quy tắc allowlist', 'Added allowlist rule'],
  'security.allowlist.delete': ['Xoá quy tắc allowlist', 'Deleted allowlist rule'],
  'security.vault.upsert': ['Lưu bí mật', 'Saved secret'],
  'security.vault.delete': ['Xoá bí mật', 'Deleted secret'],
  'auth.login': ['Đăng nhập', 'Signed in'],
  'auth.logout': ['Đăng xuất', 'Signed out'],
  'docker.create': ['Tạo container', 'Created container'],
  'docker.start': ['Khởi động container', 'Started container'],
  'docker.stop': ['Dừng container', 'Stopped container'],
  'docker.restart': ['Khởi động lại container', 'Restarted container'],
  'docker.remove': ['Xoá container', 'Removed container'],
  'docker.image.pull': ['Tải image', 'Pulled image'],
  'docker.image.tag': ['Gắn tag image', 'Tagged image'],
  'docker.image.remove': ['Xoá image', 'Removed image'],
  'sites.create': ['Tạo site', 'Created site'],
  'sites.update': ['Cập nhật site', 'Updated site'],
  'sites.delete': ['Xoá site', 'Deleted site'],
  'files.text.update': ['Cập nhật tệp văn bản', 'Updated text file'],
  'profile.update': ['Cập nhật hồ sơ', 'Updated profile'],
  'profile.media.update': ['Cập nhật ảnh hồ sơ', 'Updated profile media'],
  'profile.media.delete': ['Xoá ảnh hồ sơ', 'Deleted profile media'],
  'profile.password_change': ['Đổi mật khẩu', 'Changed password'],
  'users.create': ['Tạo người dùng', 'Created user'],
  'users.update': ['Cập nhật người dùng', 'Updated user'],
  'users.delete': ['Xoá người dùng', 'Deleted user'],
};

export function auditActionLabel(action: string, tx: StandaloneTranslate): string {
  const fallback = actionFallbacks[action];
  if (!fallback) return action;
  return tx(`audit.action.${action}`, fallback[0], fallback[1]);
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

export function auditActors(events: AuditEvent[], compare: (left: unknown, right: unknown) => number): string[] {
  return [...new Set(events.map((event) => event.actor))].sort(compare);
}

export function auditSummary(events: AuditEvent[], visible: AuditEvent[]) {
  return {
    recent: events.length,
    visible: visible.length,
    actors: new Set(events.map((event) => event.actor)).size,
    categories: new Set(events.map((event) => auditCategory(event.action))).size,
  };
}

export function formatAuditDate(value: string, formatDate: (value: unknown, options?: Intl.DateTimeFormatOptions) => string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return formatDate(date, {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

export function auditDetailsJson(details: unknown): string {
  return JSON.stringify(details ?? {}, null, 2);
}
