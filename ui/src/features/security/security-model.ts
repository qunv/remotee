import type { AuditIntegrity, SecurityNotification, SecuritySession, SecurityToken } from './security-api';

export type SecurityLevel = 'healthy' | 'warning' | 'critical';
export interface SecurityCheck { level: SecurityLevel; title: string; detail: string }

const broadScopes = new Set(['docker:write', 'files:write', 'users:manage', 'settings:manage', 'security:manage', 'all']);

export function buildSecurityChecks(input: {
  sessions?: SecuritySession[];
  notifications?: SecurityNotification[];
  tokens?: SecurityToken[];
  allowlistCount?: number;
  audit?: AuditIntegrity | null;
  admin: boolean;
  failures: string[];
}): SecurityCheck[] {
  const checks: SecurityCheck[] = [];
  if (input.failures.length) checks.push({ level: 'warning', title: `${input.failures.length} nguồn dữ liệu chưa tải được`, detail: input.failures.join(', ') });
  if (input.sessions) {
    const active = input.sessions.filter((item) => item.active);
    const staleCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const stale = active.filter((item) => !item.current && new Date(item.lastSeenAt || 0).getTime() < staleCutoff);
    checks.push(stale.length
      ? { level: 'warning', title: `${stale.length} phiên lâu không hoạt động`, detail: 'Review và thu hồi các thiết bị không còn tin cậy.' }
      : { level: 'healthy', title: 'Phiên đăng nhập được kiểm soát', detail: `${active.length} phiên đang hoạt động.` });
  }
  if (input.tokens) {
    const active = input.tokens.filter((item) => item.active);
    const broad = active.filter((item) => item.scopes.some((scope) => broadScopes.has(scope)));
    checks.push(broad.length
      ? { level: 'warning', title: `${broad.length} token có quyền rộng`, detail: 'Review theo nguyên tắc least privilege.' }
      : { level: 'healthy', title: 'API token theo least privilege', detail: `${active.length} token đang hoạt động.` });
  }
  if (input.notifications) {
    const unread = input.notifications.filter((item) => !item.read).length;
    checks.push(unread
      ? { level: 'warning', title: `${unread} cảnh báo đăng nhập chưa đọc`, detail: 'Review thiết bị và địa chỉ đăng nhập mới.' }
      : { level: 'healthy', title: 'Cảnh báo đăng nhập đã được review', detail: 'Không có cảnh báo chưa đọc.' });
  }
  if (input.admin && input.allowlistCount !== undefined) {
    checks.push(input.allowlistCount
      ? { level: 'healthy', title: 'Admin IP allowlist đang hoạt động', detail: `${input.allowlistCount} CIDR được bật.` }
      : { level: 'warning', title: 'Admin IP allowlist đang trống', detail: 'Admin có thể đăng nhập từ mọi địa chỉ mạng.' });
  }
  if (input.admin && input.audit) {
    checks.push(input.audit.valid
      ? { level: 'healthy', title: 'Audit hash chain hợp lệ', detail: `${input.audit.entryCount} bản ghi đã được xác minh.` }
      : { level: 'critical', title: 'Audit hash chain không hợp lệ', detail: 'Dữ liệu audit có dấu hiệu bị sửa hoặc xoá.' });
  }
  return checks;
}

export function postureLevel(checks: SecurityCheck[]): SecurityLevel {
  if (checks.some((item) => item.level === 'critical')) return 'critical';
  if (checks.some((item) => item.level === 'warning')) return 'warning';
  return 'healthy';
}

export function securityDate(value: string): string {
  if (!value) return '–';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '–' : date.toLocaleString();
}

export const tokenScopes = [
  ['read', 'Đọc dữ liệu cơ bản'], ['docker:read', 'Đọc Docker'], ['files:read', 'Đọc tệp'], ['settings:read', 'Đọc cài đặt'], ['security:read', 'Đọc bảo mật'],
  ['projects:read', 'Đọc project'], ['stacks:read', 'Đọc stack'], ['deployments:read', 'Đọc deployment'], ['deployments:write', 'Tạo và huỷ deployment'],
  ['webhooks:manage', 'Quản lý outgoing webhook'], ['integrations:manage', 'Quản lý provider profile'], ['mcp:invoke', 'Gọi MCP tools an toàn'],
  ['docker:write', 'Vận hành Docker'], ['files:write', 'Thay đổi tệp'], ['users:manage', 'Quản lý người dùng'], ['settings:manage', 'Quản lý cài đặt'], ['security:manage', 'Quản lý bảo mật'], ['audit:read', 'Đọc audit'],
] as const;

export function allowedTokenScopes(role: string) {
  return tokenScopes.filter(([scope]) => role === 'admin' || !['users:manage', 'settings:manage', 'security:manage', 'audit:read'].includes(scope));
}
