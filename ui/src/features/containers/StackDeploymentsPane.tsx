import { AlertTriangle, Ban, CheckCircle2, Clock3, RefreshCw, Rocket, RotateCcw, TimerReset, XCircle } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import type { StackDeployment, StackDeploymentsResponse } from './docker-api';

interface Props {
  data?: StackDeploymentsResponse;
  loading: boolean;
  error: unknown;
  canOperate: boolean;
  busyDeploymentId?: number;
  onRefresh: () => void;
  onCancel: (deployment: StackDeployment) => void;
  onRetry: (deployment: StackDeployment) => void;
}

export function StackDeploymentsPane({ data, loading, error, canOperate, busyDeploymentId, onRefresh, onCancel, onRetry }: Props) {
  const { formatDate, tx } = useStandaloneI18n();
  const items = data?.items ?? [];
  return <section id="stack-detail-deployments" className="stack-detail-pane stack-deployments-pane">
    <header className="stack-deployments-heading">
      <div><p className="eyebrow">{tx('docker.deploymentHistoryEyebrow', 'LỊCH SỬ TRIỂN KHAI', 'DEPLOYMENT HISTORY')}</p><h4>{tx('docker.deploymentHistory', 'Các lần triển khai gần đây', 'Recent deployments')}</h4><p>{tx('docker.deploymentHistoryDetail', 'Theo dõi queue, action, phiên bản, thời gian và output đã được che secret.', 'Track queue state, actions, versions, duration, and secret-redacted output.')}</p></div>
      <button className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={loading}><RefreshCw className={loading ? 'is-spinning' : ''} /> {tx('common.refresh', 'Làm mới', 'Refresh')}</button>
    </header>
    {error ? <div className="notice stack-deployment-notice"><AlertTriangle />{error instanceof Error ? error.message : tx('docker.deploymentHistoryFailed', 'Không thể tải lịch sử triển khai.', 'Unable to load deployment history.')}</div> : null}
    <div id="stack-deployment-list" className="stack-deployment-list" aria-busy={loading}>
      {loading && !items.length ? <div className="stack-deployment-empty"><RefreshCw className="is-spinning" /><strong>{tx('docker.loadingDeployments', 'Đang tải lịch sử triển khai…', 'Loading deployment history…')}</strong></div> : null}
      {!loading && !items.length ? <div className="stack-deployment-empty"><Rocket /><strong>{tx('docker.noDeployments', 'Chưa có lần triển khai nào', 'No deployments yet')}</strong><p>{tx('docker.noDeploymentsDetail', 'Các thao tác deploy, rebuild, redeploy và rollback sẽ xuất hiện tại đây.', 'Deploy, rebuild, redeploy, and rollback operations will appear here.')}</p></div> : null}
      {items.map((item) => <DeploymentItem item={item} formatDate={formatDate} canOperate={canOperate} busy={busyDeploymentId === item.id} onCancel={onCancel} onRetry={onRetry} key={item.id} />)}
    </div>
  </section>;
}

function DeploymentItem({ item, formatDate, canOperate, busy, onCancel, onRetry }: {
  item: StackDeployment;
  formatDate: (value: unknown, options?: Intl.DateTimeFormatOptions) => string;
  canOperate: boolean;
  busy: boolean;
  onCancel: (deployment: StackDeployment) => void;
  onRetry: (deployment: StackDeployment) => void;
}) {
  const { tx } = useStandaloneI18n();
  const status = deploymentStatus(item, tx);
  const details = [item.errorMessage, item.output].filter(Boolean).join('\n\n');
  return <article className={`stack-deployment-item is-${item.status}`} data-stack-deployment={item.id}>
    <div className={`stack-deployment-status is-${item.status}`}>{status.icon}<span>{status.label}</span></div>
    <div className="stack-deployment-main"><div className="stack-deployment-title"><strong>{deploymentAction(item.action, tx)}</strong><span>v{item.version || '–'}</span>{item.attempt > 1 ? <span>{tx('docker.deploymentAttempt', 'lần {{attempt}}', 'attempt {{attempt}}', { attempt: item.attempt })}</span> : null}</div><small>{item.actor || tx('audit.deletedUser', 'Người dùng đã xoá', 'Deleted user')} · {formatDate(item.startedAt)}{item.sourceRevision ? ` · ${item.sourceRevision.slice(0, 12)}${item.sourceAuthor ? ` · ${item.sourceAuthor}` : ''}` : ''}</small>{item.sourceMessage ? <small className="stack-deployment-source-message">{item.sourceMessage}</small> : null}</div>
    <div className="stack-deployment-duration"><Clock3 /><strong>{item.status === 'queued' ? tx('docker.waiting', 'Đang chờ', 'Waiting') : formatDuration(item.durationMs)}</strong><small>{item.cancelRequestedAt ? tx('docker.cancelling', 'Đang huỷ', 'Cancelling') : item.finishedAt ? tx('docker.completed', 'Đã hoàn tất', 'Completed') : item.status === 'queued' ? tx('docker.queued', 'Trong hàng đợi', 'Queued') : tx('docker.inProgress', 'Đang thực hiện', 'In progress')}</small></div>
    <div className="stack-deployment-controls">
      {details ? <details className="stack-deployment-output"><summary>{item.status === 'failed' ? tx('docker.viewDeploymentError', 'Xem lỗi và output', 'View error and output') : tx('docker.viewDeploymentOutput', 'Xem output', 'View output')}</summary><pre>{details}</pre></details> : <span className="stack-deployment-no-output">{tx('docker.noDeploymentOutput', 'Không có output', 'No output')}</span>}
      {canOperate && item.cancellable ? <button className="button button-danger button-small" type="button" onClick={() => onCancel(item)} disabled={busy}><Ban /> {busy ? tx('docker.cancelling', 'Đang huỷ', 'Cancelling') : tx('common.cancel', 'Huỷ', 'Cancel')}</button> : null}
      {canOperate && item.retryable ? <button className="button button-secondary button-small" type="button" onClick={() => onRetry(item)} disabled={busy}><RotateCcw /> {busy ? tx('docker.retrying', 'Đang thử lại', 'Retrying') : tx('common.retry', 'Thử lại', 'Retry')}</button> : null}
    </div>
  </article>;
}

function deploymentStatus(item: StackDeployment, tx: ReturnType<typeof useStandaloneI18n>['tx']) {
  if (item.status === 'succeeded') return { label: tx('docker.deploymentSucceeded', 'Thành công', 'Succeeded'), icon: <CheckCircle2 /> };
  if (item.status === 'failed') return { label: tx('docker.deploymentFailed', 'Thất bại', 'Failed'), icon: <XCircle /> };
  if (item.status === 'cancelled') return { label: tx('docker.deploymentCancelled', 'Đã huỷ', 'Cancelled'), icon: <Ban /> };
  if (item.status === 'queued') return { label: tx('docker.deploymentQueued', 'Đang chờ', 'Queued'), icon: <TimerReset /> };
  return { label: tx('docker.deploymentRunning', 'Đang chạy', 'Running'), icon: <Clock3 /> };
}

function deploymentAction(action: string, tx: ReturnType<typeof useStandaloneI18n>['tx']): string {
  const labels: Record<string, string> = {
    create: tx('docker.deploymentCreate', 'Tạo và deploy', 'Create and deploy'),
    update: tx('docker.deploymentUpdate', 'Deploy phiên bản mới', 'Deploy new version'),
    start: tx('docker.startApplication', 'Khởi động ứng dụng', 'Start application'),
    rebuild: tx('docker.rebuild', 'Rebuild', 'Rebuild'),
    redeploy: tx('docker.redeploy', 'Redeploy', 'Redeploy'),
    rollback: tx('docker.rollback', 'Rollback', 'Roll back'),
  };
  return labels[action] || action;
}

function formatDuration(value: number): string {
  const milliseconds = Math.max(0, Number(value) || 0);
  if (milliseconds < 1000) return `${milliseconds} ms`;
  const seconds = milliseconds / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}
