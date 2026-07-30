import { useCallback, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { QueryNotice, WorkspaceHeader } from '../../components/ui';
import type { AllowlistItem, SecuritySession, SecurityToken, TokenInput, VaultInput, VaultItem } from './security-api';
import { buildSecurityChecks, postureLevel } from './security-model';
import { useSecurityCenter } from './hooks/useSecurityCenter';
import { useSecurityMutations } from './hooks/useSecurityMutations';
import { SecurityPosture } from './components/SecurityPosture';
import { SecuritySummary } from './components/SecuritySummary';
import { SessionsPanel } from './components/SessionsPanel';
import { NotificationsPanel } from './components/NotificationsPanel';
import { TokensPanel } from './components/TokensPanel';
import { AllowlistPanel } from './components/AllowlistPanel';
import { VaultPanel } from './components/VaultPanel';
import { AuditIntegrityPanel } from './components/AuditIntegrityPanel';
import { TokenDialog } from './components/TokenDialog';
import { AllowlistDialog } from './components/AllowlistDialog';
import { VaultDialog } from './components/VaultDialog';
import './security.css';

export function SecurityPage({ user }: { user: RemoteeUser }) {
  const admin = user.role === 'admin';
  const queries = useSecurityCenter(admin);
  const mutations = useSecurityMutations();
  const [tokenOpen, setTokenOpen] = useState(false);
  const [allowlistOpen, setAllowlistOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const closeToken = useCallback(() => setTokenOpen(false), []);
  const closeAllowlist = useCallback(() => setAllowlistOpen(false), []);
  const closeVault = useCallback(() => setVaultOpen(false), []);
  const sessions = queries.sessionsQuery.data?.items ?? [];
  const notifications = queries.notificationsQuery.data?.items ?? [];
  const tokens = queries.tokensQuery.data?.items ?? [];
  const allowlist = queries.allowlistQuery.data?.items ?? [];
  const vault = queries.vaultQuery.data?.items ?? [];
  const audit = queries.auditQuery.data ?? null;
  const allQueries = [queries.sessionsQuery, queries.notificationsQuery, queries.tokensQuery, ...(admin ? [queries.allowlistQuery, queries.vaultQuery, queries.auditQuery] : [])];
  const refreshing = allQueries.some((query) => query.isFetching);
  const failures = [
    queries.sessionsQuery.error && 'Phiên đăng nhập', queries.notificationsQuery.error && 'Cảnh báo', queries.tokensQuery.error && 'API tokens',
    admin && queries.allowlistQuery.error && 'IP allowlist', admin && queries.vaultQuery.error && 'Secrets Vault', admin && queries.auditQuery.error && 'Audit integrity',
  ].filter(Boolean) as string[];
  const checks = useMemo(() => buildSecurityChecks({
    sessions: queries.sessionsQuery.error ? undefined : sessions,
    notifications: queries.notificationsQuery.error ? undefined : notifications,
    tokens: queries.tokensQuery.error ? undefined : tokens,
    allowlistCount: admin && !queries.allowlistQuery.error ? allowlist.filter((item) => item.enabled).length : undefined,
    audit: admin && !queries.auditQuery.error ? audit : null,
    admin, failures,
  }), [admin, allowlist, audit, failures.join('|'), notifications, queries.allowlistQuery.error, queries.auditQuery.error, queries.notificationsQuery.error, queries.sessionsQuery.error, queries.tokensQuery.error, sessions, tokens]);

  const refresh = async () => { await Promise.all(allQueries.map((query) => query.refetch())); };
  const confirm = useCallback(async (options: { title: string; message: string; detail?: string; tone?: 'warning' | 'danger'; confirmText: string }) => window.RemoteeCommandBridge?.confirmAction ? window.RemoteeCommandBridge.confirmAction(options) : window.confirm(options.message), []);
  const revokeSession = async (item: SecuritySession) => { if (await confirm({ title: 'Thu hồi phiên đăng nhập', message: `Thu hồi phiên trên “${item.deviceName || item.ipAddress}”?`, confirmText: 'Thu hồi phiên', tone: 'danger' })) try { await mutations.revokeSession.mutateAsync(item.sessionId); } catch { /* hook reports */ } };
  const revokeOthers = async () => { if (await confirm({ title: 'Đăng xuất thiết bị khác', message: 'Thu hồi tất cả phiên đăng nhập ngoại trừ phiên hiện tại?', confirmText: 'Đăng xuất thiết bị khác', tone: 'warning' })) try { await mutations.revokeOthers.mutateAsync(); } catch { /* hook reports */ } };
  const revokeToken = async (item: SecurityToken) => { if (await confirm({ title: 'Thu hồi API token', message: `Thu hồi token “${item.name}”?`, detail: 'Ứng dụng đang dùng token sẽ mất quyền truy cập ngay.', confirmText: 'Thu hồi token', tone: 'danger' })) try { await mutations.revokeToken.mutateAsync(item.id); } catch { /* hook reports */ } };
  const deleteAllowlist = async (item: AllowlistItem) => { if (await confirm({ title: 'Xoá CIDR khỏi allowlist', message: `Xoá ${item.cidr} khỏi chính sách mạng?`, confirmText: 'Xoá CIDR', tone: 'danger' })) try { await mutations.deleteAllowlist.mutateAsync(item.id); } catch { /* hook reports */ } };
  const deleteVault = async (item: VaultItem) => { if (await confirm({ title: 'Xoá secret khỏi Vault', message: `Xoá secret “${item.name}” vĩnh viễn?`, detail: 'Dịch vụ đang tham chiếu secret có thể ngừng hoạt động.', confirmText: 'Xoá secret', tone: 'danger' })) try { await mutations.deleteVault.mutateAsync(item.id); } catch { /* hook reports */ } };
  const createToken = async (input: TokenInput) => { try { const data = await mutations.createToken.mutateAsync(input); window.RemoteeCommandBridge?.toast?.('API token đã được tạo.', 'success'); return data; } catch { return null; } };
  const createAllowlist = async (input: { cidr: string; label: string }) => { try { await mutations.createAllowlist.mutateAsync(input); window.RemoteeCommandBridge?.toast?.('CIDR đã được thêm.', 'success'); return true; } catch { return false; } };
  const saveVault = async (input: VaultInput) => { try { await mutations.upsertVault.mutateAsync(input); window.RemoteeCommandBridge?.toast?.('Secret đã được mã hoá và lưu.', 'success'); return true; } catch { return false; } };

  return <section className="react-security-page" data-react-security="true" aria-busy={refreshing || mutations.busy}>
    <WorkspaceHeader eyebrow="SECURITY CENTER" title="Identity, policy and audit protection" description="Review sessions, scoped API access, login alerts and administrative controls from one operational workspace." meta={<span className="mode-label"><ShieldCheck /> {admin ? 'Admin security workspace' : 'Personal security'}</span>} actions={<button className="button button-secondary button-small" type="button" onClick={() => void refresh()} disabled={refreshing}><RefreshCw className={refreshing ? 'is-spinning' : ''} /> Làm mới</button>} />
    <SecurityPosture level={postureLevel(checks)} checks={checks} refreshing={refreshing} onRefresh={() => void refresh()} />
    <SecuritySummary sessions={sessions} tokens={tokens} notifications={notifications} allowlistCount={allowlist.filter((item) => item.enabled).length} audit={audit} admin={admin} />
    {failures.map((failure) => <QueryNotice key={failure} error={new Error(`Không thể tải ${failure}.`)} fallback={`Không thể tải ${failure}.`} />)}
    <NotificationsPanel notifications={notifications} loading={queries.notificationsQuery.isPending} busy={mutations.readNotifications.isPending} onRead={() => void mutations.readNotifications.mutateAsync().catch(() => {})} />
    <SessionsPanel sessions={sessions} loading={queries.sessionsQuery.isPending} busy={mutations.revokeSession.isPending || mutations.revokeOthers.isPending} onRevoke={(item) => void revokeSession(item)} onRevokeOthers={() => void revokeOthers()} />
    <TokensPanel tokens={tokens} loading={queries.tokensQuery.isPending} busy={mutations.revokeToken.isPending} onCreate={() => setTokenOpen(true)} onRevoke={(item) => void revokeToken(item)} />
    {admin ? <><section className="react-security-admin-grid"><AllowlistPanel items={allowlist} currentIp={queries.allowlistQuery.data?.currentIp ?? ''} loading={queries.allowlistQuery.isPending} busy={mutations.deleteAllowlist.isPending} onCreate={() => setAllowlistOpen(true)} onDelete={(item) => void deleteAllowlist(item)} /><VaultPanel items={vault} loading={queries.vaultQuery.isPending} busy={mutations.deleteVault.isPending} onCreate={() => setVaultOpen(true)} onDelete={(item) => void deleteVault(item)} /></section><AuditIntegrityPanel integrity={audit} loading={queries.auditQuery.isFetching} onRefresh={() => void queries.auditQuery.refetch()} /></> : null}
    <TokenDialog open={tokenOpen} role={user.role} busy={mutations.createToken.isPending} onClose={closeToken} onCreate={createToken} />
    <AllowlistDialog open={allowlistOpen} busy={mutations.createAllowlist.isPending} onClose={closeAllowlist} onCreate={createAllowlist} />
    <VaultDialog open={vaultOpen} busy={mutations.upsertVault.isPending} onClose={closeVault} onSave={saveVault} />
  </section>;
}
