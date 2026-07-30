import { useMutation, useQueryClient } from '@tanstack/react-query';
import { securityApi, type AllowlistInput, type TokenInput, type VaultInput } from '../security-api';
import { securityKeys } from './useSecurityCenter';

function report(error: unknown) {
  window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Thao tác bảo mật không thành công.', 'error');
}

export function useSecurityMutations() {
  const client = useQueryClient();
  const invalidate = (...keys: ReadonlyArray<readonly unknown[]>) => Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
  const revokeSession = useMutation({ mutationFn: securityApi.revokeSession, onSuccess: () => invalidate(securityKeys.sessions), onError: report });
  const revokeOthers = useMutation({ mutationFn: securityApi.revokeOtherSessions, onSuccess: (data) => { window.RemoteeCommandBridge?.toast?.(`Đã thu hồi ${data.revokedCount} phiên khác.`, 'success'); return invalidate(securityKeys.sessions); }, onError: report });
  const readNotifications = useMutation({ mutationFn: securityApi.markNotificationsRead, onSuccess: () => invalidate(securityKeys.notifications), onError: report });
  const createToken = useMutation({ mutationFn: (input: TokenInput) => securityApi.createToken(input), onSuccess: () => invalidate(securityKeys.tokens), onError: report });
  const revokeToken = useMutation({ mutationFn: securityApi.revokeToken, onSuccess: () => invalidate(securityKeys.tokens), onError: report });
  const createAllowlist = useMutation({ mutationFn: (input: AllowlistInput) => securityApi.createAllowlist(input), onSuccess: () => invalidate(securityKeys.allowlist), onError: report });
  const deleteAllowlist = useMutation({ mutationFn: securityApi.deleteAllowlist, onSuccess: () => invalidate(securityKeys.allowlist), onError: report });
  const upsertVault = useMutation({ mutationFn: (input: VaultInput) => securityApi.upsertVault(input), onSuccess: () => invalidate(securityKeys.vault), onError: report });
  const deleteVault = useMutation({ mutationFn: securityApi.deleteVault, onSuccess: () => invalidate(securityKeys.vault), onError: report });
  return {
    revokeSession, revokeOthers, readNotifications, createToken, revokeToken,
    createAllowlist, deleteAllowlist, upsertVault, deleteVault,
    busy: [revokeSession, revokeOthers, readNotifications, createToken, revokeToken, createAllowlist, deleteAllowlist, upsertVault, deleteVault].some((mutation) => mutation.isPending),
  };
}
