import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, Download, Layers3, Pencil, Play, RefreshCw, SquareStack } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { dockerApi, type StackAction, type StackHealthFilter, type StackListResponse, type StackSummary } from './docker-api';
import { confirmAction, formatDate, matchesStackFilter, stackStateMeta, toast } from './docker-ui';

interface Props {
  data?: StackListResponse;
  loading: boolean;
  filter: StackHealthFilter;
  search: string;
  onFilter: (filter: StackHealthFilter) => void;
  onSearch: (value: string) => void;
  onCreate: () => void;
  onEdit: (id: number) => void;
  onOpen: (id: number) => void;
  onRefresh: () => Promise<void>;
}

export function StackWorkspace({ data, loading, filter, search, onFilter, onSearch, onCreate, onEdit, onOpen, onRefresh }: Props) {
  const stacks = data?.items ?? [];
  const discovered = data?.discovered ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly && data.composeAvailable);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => stacks.filter((stack) => matchesStackFilter(stack, filter)
    && [stack.name, stack.key, stack.description].some((value) => String(value || '').toLocaleLowerCase().includes(query))), [filter, query, stacks]);

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: StackAction }) => dockerApi.stackAction(id, action),
    onSuccess: async (result) => {
      toast(result.message || 'Docker Compose đã hoàn tất thao tác.', 'success');
      await onRefresh();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể thao tác stack.'),
  });
  const importMutation = useMutation({
    mutationFn: dockerApi.importStack,
    onSuccess: async (result) => {
      toast(result.message || 'Đã nhập ứng dụng vào Remotee.', 'success');
      await onRefresh();
      if (typeof result.id === 'number') onOpen(result.id);
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể nhập Compose project.'),
  });

  const operate = async (stack: StackSummary, action: StackAction) => {
    const confirmations: Partial<Record<StackAction, { message: string; detail?: string; tone: 'warning' | 'danger' }>> = {
      stop: { message: `Dừng toàn bộ service của “${stack.name}”?`, tone: 'warning' },
      down: { message: `Down toàn bộ stack “${stack.name}”?`, detail: 'Containers và network của stack sẽ được dừng và gỡ.', tone: 'danger' },
      rebuild: { message: `Rebuild và recreate “${stack.name}”?`, tone: 'warning' },
      redeploy: { message: `Pull image mới và redeploy toàn bộ “${stack.name}”?`, tone: 'warning' },
    };
    const confirmation = confirmations[action];
    if (confirmation && !await confirmAction({ title: 'Xác nhận thao tác Docker', message: confirmation.message, detail: confirmation.detail, confirmText: action, tone: confirmation.tone })) return;
    actionMutation.mutate({ id: stack.id, action });
  };

  const importProject = async (stack: StackSummary) => {
    if (!await confirmAction({
      title: 'Nhập ứng dụng Compose',
      message: `Đưa “${stack.name}” vào danh sách ứng dụng được quản lý?`,
      detail: 'Remotee đọc cấu hình Compose hiện tại và không restart ứng dụng trong lúc nhập.',
      confirmText: 'Nhập ứng dụng',
      tone: 'info',
    })) return;
    importMutation.mutate(stack.key);
  };

  return (
    <section id="docker-stacks-view" className="docker-view-panel react-stack-workspace">
      <div className="docker-application-summary">
        <div className="docker-summary-copy"><span className="docker-summary-icon"><Layers3 /></span><div><h3>Compose applications</h3><p>Ưu tiên workload degraded, cấu hình pending và thao tác cấp application.</p></div></div>
        {canOperate ? <button id="add-stack-button" className="button button-primary" type="button" onClick={onCreate}>＋ Tạo / Import stack</button> : null}
      </div>

      {!data?.composeAvailable ? <div id="compose-warning" className="notice"><AlertTriangle />{data?.composeError || 'Docker Compose CLI chưa sẵn sàng trên máy chủ.'}</div> : null}

      <div className="stack-toolbar operations-toolbar">
        <div className="stack-overview-metrics">
          <div><strong id="stack-count">{stacks.length}</strong><small>Applications</small></div>
          <div><strong id="stack-running-count">{stacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length}</strong><small>Healthy</small></div>
          <div><strong id="stack-service-count">{stacks.reduce((total, stack) => total + (Number(stack.serviceCount) || 0), 0)}</strong><small>Services</small></div>
        </div>
        <div className="stack-control-row">
          <div className="stack-filter-bar" role="group" aria-label="Lọc ứng dụng theo trạng thái">
            {([['all', 'Tất cả'], ['attention', 'Cần chú ý'], ['running', 'Đang chạy'], ['stopped', 'Đã dừng'], ['pending', 'Chưa deploy']] as Array<[StackHealthFilter, string]>).map(([value, label]) => (
              <button className={filter === value ? 'is-active' : ''} type="button" data-stack-filter={value} onClick={() => onFilter(value)} key={value}>{label}</button>
            ))}
          </div>
          <SearchField id="stack-search" value={search} onChange={onSearch} placeholder="Tìm application, project hoặc mô tả" label="Tìm Docker application" />
        </div>
      </div>

      <main className="managed-stacks-stage operations-stage" aria-label="Ứng dụng Compose được quản lý">
        <div className="stack-stage-heading"><div><p className="eyebrow">MANAGED APPLICATIONS</p><h3>Runtime và phiên bản</h3></div><span id="stack-filter-summary" className="stack-stage-hint">{query || filter !== 'all' ? `${visible.length} / ${stacks.length} applications` : `${stacks.length} applications được quản lý`}</span></div>
        <div id="stacks-grid" className="stacks-grid operations-stack-list">
          {loading ? <StackEmpty icon={<RefreshCw className="is-spinning" />} title="Đang tải Docker stacks…" /> : null}
          {!loading && !visible.length ? <StackEmpty icon={<SquareStack />} title={query || filter !== 'all' ? 'Không có application phù hợp' : 'Chưa có Compose application'} detail={canOperate ? 'Tạo stack mới hoặc nhập project Compose được phát hiện.' : 'Tài khoản hiện tại chỉ có quyền xem.'} /> : null}
          {visible.map((stack) => <StackRow stack={stack} canOperate={canOperate} busy={actionMutation.isPending && actionMutation.variables?.id === stack.id} onAction={(action) => void operate(stack, action)} onEdit={() => onEdit(stack.id)} onOpen={() => onOpen(stack.id)} key={stack.id} />)}
        </div>
      </main>

      {discovered.length ? (
        <section id="discovered-stacks-section" className="discovered-stacks-section" aria-labelledby="discovered-stacks-title">
          <header className="discovered-stacks-banner"><span className="discovered-stacks-banner-icon"><Download /></span><div><p className="eyebrow">DISCOVERED COMPOSE</p><h3 id="discovered-stacks-title">Compose chưa được quản lý</h3><p>Các project đang chạy nhưng chưa có cấu hình và lịch sử phiên bản trong Remotee.</p></div><span id="discovered-stack-count" className="discovered-stack-count">{discovered.length} project</span></header>
          <div id="discovered-stacks-grid" className="discovered-stack-list">{discovered.map((stack) => <DiscoveredStackRow stack={stack} canOperate={canOperate} busy={importMutation.isPending && importMutation.variables === stack.key} onImport={() => void importProject(stack)} key={stack.key} />)}</div>
        </section>
      ) : null}
    </section>
  );
}

function StackRow({ stack, canOperate, busy, onAction, onEdit, onOpen }: { stack: StackSummary; canOperate: boolean; busy: boolean; onAction: (action: StackAction) => void; onEdit: () => void; onOpen: () => void }) {
  const status = stackStateMeta(stack.state);
  const rowClass = stack.state === 'partial' ? 'is-critical' : stack.state !== 'running' || stack.hasPendingVersion ? 'is-attention' : '';
  return (
    <article className={`stack-operation-row ${rowClass}`}>
      <div className="stack-operation-identity"><span className="stack-operation-icon"><Layers3 /></span><div className="stack-operation-copy"><strong>{stack.name}</strong><small>{stack.key}</small><p>{stack.description || 'Chưa có mô tả.'}</p></div></div>
      <div className="stack-operation-cell"><span className={`stack-runtime-pill ${status.className}`}><i />{status.label}</span><small>{stack.containerCount || 0} containers</small></div>
      <div className="stack-operation-cell"><strong>{stack.runningCount || 0}/{stack.serviceCount || 0}</strong><small>service running</small></div>
      <div className="stack-operation-version"><strong>v{stack.version || 0}</strong>{stack.hasPendingVersion ? <span className="stack-pending-version">Pending deploy</span> : null}</div>
      <div className="stack-operation-cell"><strong>{formatDate(stack.updatedAt)}</strong><small>Last updated</small></div>
      <div className="stack-operation-actions">
        {canOperate && (stack.state === 'running' || stack.state === 'partial') ? <button className="button button-small button-secondary" type="button" onClick={() => onAction('restart')} disabled={busy}>Restart</button> : null}
        {canOperate && !['running', 'partial'].includes(stack.state) ? <button className="button button-small button-primary" type="button" onClick={() => onAction('start')} disabled={busy}>Start</button> : null}
        {canOperate ? <button className="button button-small button-secondary react-stack-edit" type="button" onClick={onEdit} aria-label={`Chỉnh sửa ${stack.name}`}><Pencil /></button> : null}
        <button className="button button-small button-primary" type="button" data-stack-open={stack.id} onClick={onOpen}>Mở</button>
      </div>
    </article>
  );
}

function DiscoveredStackRow({ stack, canOperate, busy, onImport }: { stack: StackSummary; canOperate: boolean; busy: boolean; onImport: () => void }) {
  const status = stackStateMeta(stack.state);
  return <article className="discovered-stack-row"><div className="discovered-stack-identity"><span className="discovered-stack-icon"><Download /></span><div><div className="discovered-stack-title"><h4>{stack.name}</h4><span className={`stack-runtime-pill ${status.className}`}><i />{status.label}</span></div><code>{stack.key}</code><p>{stack.description}</p>{stack.importError ? <p className="discovered-stack-error">{stack.importError}</p> : null}</div></div><div className="discovered-stack-metrics"><div><strong>{stack.runningCount || 0}</strong><small>Running</small></div><div><strong>{stack.serviceCount || 0}</strong><small>Services</small></div><div><strong>{stack.containerCount || 0}</strong><small>Containers</small></div></div><div className="discovered-stack-actions">{canOperate && stack.importable !== false ? <button className="button button-primary button-small" type="button" data-stack-import-project={stack.key} onClick={onImport} disabled={busy}>{busy ? 'Đang nhập…' : 'Quản lý ứng dụng'}</button> : <span className="muted">{canOperate ? 'Compose không thể đọc' : 'Chỉ xem'}</span>}</div></article>;
}

function StackEmpty({ icon, title, detail }: { icon: React.ReactNode; title: string; detail?: string }) {
  return <div className="stack-empty"><span>{icon}</span><strong>{title}</strong>{detail ? <p>{detail}</p> : null}</div>;
}
