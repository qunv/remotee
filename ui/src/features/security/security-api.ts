import { apiRequest } from '../../lib/api';

export interface SecuritySession {
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  deviceName: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string;
  active: boolean;
}

export interface SecurityNotification {
  id: number;
  kind: string;
  title: string;
  message: string;
  details?: unknown;
  read: boolean;
  createdAt: string;
}

export type TokenResourceRole = 'admin' | 'operator' | 'viewer';
export interface TokenResourceScope { id: number; key: string; name: string; role: TokenResourceRole }

export interface SecurityToken {
  id: number;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  projectScopes: TokenResourceScope[];
  stackScopes: TokenResourceScope[];
  expiresAt: string;
  lastUsedAt: string;
  revokedAt: string;
  createdAt: string;
  active: boolean;
}

export interface AllowlistItem {
  id: number;
  cidr: string;
  label: string;
  enabled: boolean;
  createdAt: string;
}

export interface VaultItem {
  id: number;
  name: string;
  description: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditIntegrity {
  valid: boolean;
  entryCount: number;
  headHash: string;
  brokenAt?: number;
}

export interface TokenInput { name: string; scopes: string[]; projectScopes: Array<{ id: number; role: TokenResourceRole }>; stackScopes: Array<{ id: number; role: TokenResourceRole }>; expiresInDays: number }
export interface AllowlistInput { cidr: string; label: string }
export interface VaultInput { name: string; description: string; secret: string }

export const securityApi = {
  reauthenticate: (password: string) => apiRequest<{ ok: boolean; validForSeconds: number }>('/api/security/reauth', { method: 'POST', body: JSON.stringify({ password }) }),
  sessions: () => apiRequest<{ items: SecuritySession[] }>('/api/security/sessions'),
  revokeSession: (sessionId: string) => apiRequest<{ ok: boolean }>(`/api/security/sessions?sessionId=${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
  revokeOtherSessions: () => apiRequest<{ ok: boolean; revokedCount: number }>('/api/security/sessions/revoke-others', { method: 'POST' }),
  notifications: () => apiRequest<{ items: SecurityNotification[] }>('/api/security/notifications'),
  markNotificationsRead: () => apiRequest<{ ok: boolean }>('/api/security/notifications/read', { method: 'POST' }),
  tokens: () => apiRequest<{ items: SecurityToken[] }>('/api/security/tokens'),
  tokenScopeOptions: () => apiRequest<{ projects: TokenResourceScope[]; stacks: TokenResourceScope[] }>('/api/security/token-scopes'),
  createToken: (input: TokenInput) => apiRequest<{ token: SecurityToken; rawToken: string; warning: string }>('/api/security/tokens', { method: 'POST', body: JSON.stringify(input) }),
  revokeToken: (id: number) => apiRequest<{ ok: boolean }>(`/api/security/tokens/${id}`, { method: 'DELETE' }),
  allowlist: () => apiRequest<{ items: AllowlistItem[]; currentIp: string }>('/api/security/allowlist'),
  createAllowlist: (input: AllowlistInput) => apiRequest<{ id: number; cidr: string; label: string }>('/api/security/allowlist', { method: 'POST', body: JSON.stringify(input) }),
  deleteAllowlist: (id: number) => apiRequest<{ ok: boolean }>(`/api/security/allowlist/${id}`, { method: 'DELETE' }),
  vault: () => apiRequest<{ items: VaultItem[] }>('/api/security/vault'),
  upsertVault: (input: VaultInput) => apiRequest<{ id: number; name: string; description: string }>('/api/security/vault', { method: 'POST', body: JSON.stringify(input) }),
  deleteVault: (id: number) => apiRequest<{ ok: boolean }>(`/api/security/vault/${id}`, { method: 'DELETE' }),
  auditIntegrity: () => apiRequest<AuditIntegrity>('/api/security/audit-integrity'),
};
