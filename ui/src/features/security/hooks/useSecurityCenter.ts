import { useQuery } from '@tanstack/react-query';
import { securityApi } from '../security-api';

export const securityKeys = {
  sessions: ['security', 'sessions'] as const,
  notifications: ['security', 'notifications'] as const,
  tokens: ['security', 'tokens'] as const,
  allowlist: ['security', 'allowlist'] as const,
  vault: ['security', 'vault'] as const,
  audit: ['security', 'audit-integrity'] as const,
};

export function useSecurityCenter(admin: boolean) {
  const sessionsQuery = useQuery({ queryKey: securityKeys.sessions, queryFn: securityApi.sessions, refetchInterval: 30_000 });
  const notificationsQuery = useQuery({ queryKey: securityKeys.notifications, queryFn: securityApi.notifications, refetchInterval: 30_000 });
  const tokensQuery = useQuery({ queryKey: securityKeys.tokens, queryFn: securityApi.tokens, refetchInterval: 30_000 });
  const allowlistQuery = useQuery({ queryKey: securityKeys.allowlist, queryFn: securityApi.allowlist, enabled: admin });
  const vaultQuery = useQuery({ queryKey: securityKeys.vault, queryFn: securityApi.vault, enabled: admin });
  const auditQuery = useQuery({ queryKey: securityKeys.audit, queryFn: securityApi.auditIntegrity, enabled: admin });
  return { sessionsQuery, notificationsQuery, tokensQuery, allowlistQuery, vaultQuery, auditQuery };
}
