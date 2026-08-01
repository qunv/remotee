import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, Download, Layers3, Pencil, Plus, RefreshCw, SquareStack } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type StackAction, type StackHealthFilter, type StackListResponse, type StackSummary } from './docker-api';
import { confirmAction, formatDate, matchesStackFilter, stackStateMeta, toast } from './docker-ui';
import { StackCatalogSection } from './StackCatalogSection';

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
  const { formatDate: localizedDate, tx } = useStandaloneI18n();
  const stacks = data?.items ?? [];
  const discovered = data?.discovered ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly && data.composeAvailable);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => stacks.filter((stack) => matchesStackFilter(stack, filter)
    && [stack.name, stack.key, stack.description].some((value) => String(value || '').toLocaleLowerCase().includes(query))), [filter, query, stacks]);

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: StackAction }) => dockerApi.stackAction(id, action),
    onSuccess: async (result) => {
      toast(result.message || tx('stack.actionComplete', 'Docker Compose đã hoàn tất thao tác.', 'Docker Compose completed the operation.'), 'success');
      await onRefresh();
    },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.stackActionFailed', 'Không thể thao tác stack.', 'Unable to operate the stack.')),
  });
  const importMutation = useMutation({
    mutationFn: dockerApi.importStack,
    onSuccess: async (result) => {
      toast(result.message || tx('stack.imported', 'Đã nhập ứng dụng vào Remotee.', 'Application imported into Remotee.'), 'success');
      await onRefresh();
      if (typeof result.id === 'number') onOpen(result.id);
    },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.importProjectFailed', 'Không thể nhập Compose project.', 'Unable to import the Compose project.')),
  });

  const operate = async (stack: StackSummary, action: StackAction) => {
    const confirmations: Partial<Record<StackAction, { message: string; detail?: string; tone: 'warning' | 'danger' }>> = {
      stop: { message: tx('docker.confirmStopStack', 'Dừng toàn bộ dịch vụ của “{{name}}”?', 'Stop all services in “{{name}}”?', { name: stack.name }), tone: 'warning' },
      down: { message: tx('docker.confirmDownStack', 'Gỡ toàn bộ stack “{{name}}”?', 'Take down the entire stack “{{name}}”?', { name: stack.name }), detail: tx('docker.downStackDetail', 'Container và network của stack sẽ được dừng và gỡ.', 'The stack containers and networks will be stopped and removed.'), tone: 'danger' },
      rebuild: { message: tx('docker.confirmRebuildStack', 'Rebuild và tạo lại “{{name}}”?', 'Rebuild and recreate “{{name}}”?', { name: stack.name }), tone: 'warning' },
      redeploy: { message: tx('docker.confirmRedeployStack', 'Tải image mới và redeploy toàn bộ “{{name}}”?', 'Pull new images and redeploy all of “{{name}}”?', { name: stack.name }), tone: 'warning' },
    };
    const confirmation = confirmations[action];
    if (confirmation && !await confirmAction({
      title: tx('docker.confirmOperation', 'Xác nhận thao tác Docker', 'Confirm Docker operation'),
      message: confirmation.message,
      detail: confirmation.detail,
      confirmText: actionLabel(action, tx),
      tone: confirmation.tone,
    })) return;
    actionMutation.mutate({ id: stack.id, action });
  };

  const importProject = async (stack: StackSummary) => {
    if (!await confirmAction({
      title: tx('docker.importComposeTitle', 'Nhập ứng dụng Compose', 'Import Compose application'),
      message: tx('docker.importComposeMessage', 'Đưa “{{name}}” vào danh sách ứng dụng được quản lý?', 'Add “{{name}}” to the managed application list?', { name: stack.name }),
      detail: tx('docker.importComposeDetail', 'Remotee đọc cấu hình Compose hiện tại và không khởi động lại ứng dụng trong lúc nhập.', 'Remotee reads the current Compose configuration without restarting the application during import.'),
      confirmText: tx('docker.importApplication', 'Nhập ứng dụng', 'Import application'),
      tone: 'info',
    })) return;
    importMutation.mutate(stack.key);
  };

  const filters: Array<[StackHealthFilter, string]> = [
    ['all', tx('common.all', 'Tất cả', 'All')],
    ['attention', tx('docker.filterAttention', 'Cần chú ý', 'Needs attention')],
    ['running', tx('docker.filterRunning', 'Đang chạy', 'Running')],
    ['stopped', tx('docker.filterStopped', 'Đã dừng', 'Stopped')],
    ['pending', tx('docker.filterPending', 'Chưa deploy', 'Pending deploy')],
  ];

  const managedSummary = query || filter !== 'all'
    ? tx('docker.visibleApplications', '{{visible}} / {{total}} ứng dụng', '{{visible}} / {{total}} applications', { visible: visible.length, total: stacks.length })
    : tx('docker.managedCount', '{{count}} ứng dụng được quản lý', '{{count}} managed applications', { count: stacks.length });

  return <section id="docker-stacks-view" className="docker-view-panel react-stack-workspace">
    <section className="application-commandbar" aria-labelledby="applications-commandbar-title">
      <div className="application-commandbar-primary">
        <div className="docker-summary-copy">
          <span className="docker-summary-icon"><Layers3 /></span>
          <div>
            <h3 id="applications-commandbar-title">{tx('docker.composeApplications', 'Ứng dụng Compose', 'Compose applications')}</h3>
            <p>{tx('docker.composeDetail', 'Theo dõi trạng thái, phiên bản và thao tác vận hành từ một màn hình.', 'Monitor state, versions, and operational actions from one workspace.')}</p>
          </div>
        </div>
        {canOperate ? <button id="add-stack-button" className="button button-primary" type="button" onClick={onCreate}><Plus />{tx('docker.createImport', 'Tạo / Nhập stack', 'Create / Import stack')}</button> : null}
      </div>
      <div className="application-commandbar-tools">
        <div className="stack-overview-metrics" aria-label={tx('docker.applicationSummary', 'Tóm tắt ứng dụng', 'Application summary')}>
          <div><strong id="stack-count">{stacks.length}</strong><small>{tx('docker.applications', 'Ứng dụng', 'Applications')}</small></div>
          <div><strong id="stack-running-count">{stacks.filter((stack) => stack.state === 'running' && !stack.hasPendingVersion).length}</strong><small>{tx('docker.healthy', 'Ổn định', 'Healthy')}</small></div>
          <div><strong id="stack-service-count">{stacks.reduce((total, stack) => total + (Number(stack.serviceCount) || 0), 0)}</strong><small>{tx('docker.services', 'Dịch vụ', 'Services')}</small></div>
        </div>
        <div className="stack-control-row">
          <div className="stack-filter-bar" role="group" aria-label={tx('docker.filterLabel', 'Lọc ứng dụng theo trạng thái', 'Filter applications by status')}>
            {filters.map(([value, label]) => <button className={filter === value ? 'is-active' : ''} type="button" data-stack-filter={value} onClick={() => onFilter(value)} key={value}>{label}</button>)}
          </div>
          <SearchField id="stack-search" value={search} onChange={onSearch} placeholder={tx('docker.searchApplications', 'Tìm ứng dụng, project hoặc mô tả', 'Search applications, projects, or descriptions')} label={tx('docker.searchApplicationLabel', 'Tìm ứng dụng Docker', 'Search Docker applications')} />
        </div>
      </div>
    </section>

    {!data?.composeAvailable ? <div id="compose-warning" className="notice"><AlertTriangle />{data?.composeError || tx('stack.composeUnavailable', 'Docker Compose CLI chưa sẵn sàng trên máy chủ.', 'Docker Compose CLI is not available on the server.')}</div> : null}

    <main className="managed-stacks-stage operations-stage" aria-label={tx('docker.managedLabel', 'Ứng dụng Compose được quản lý', 'Managed Compose applications')}>
      <div className="stack-stage-heading">
        <div><p className="eyebrow">{tx('docker.managedApplications', 'ỨNG DỤNG ĐƯỢC QUẢN LÝ', 'MANAGED APPLICATIONS')}</p><h3>{tx('docker.runtimeVersion', 'Runtime và phiên bản', 'Runtime and version')}</h3></div>
        <span id="stack-filter-summary" className="stack-stage-hint">{managedSummary}</span>
      </div>
      <div id="stacks-grid" className="stacks-grid operations-stack-list">
        {loading ? <StackEmpty icon={<RefreshCw className="is-spinning" />} title={tx('docker.loadingStacks', 'Đang tải Docker stack…', 'Loading Docker stacks…')} /> : null}
        {!loading && !visible.length ? <StackEmpty
          icon={<SquareStack />}
          title={query || filter !== 'all' ? tx('docker.noMatchingApplications', 'Không có ứng dụng phù hợp', 'No matching applications') : tx('docker.noComposeApplications', 'Chưa có ứng dụng Compose', 'No Compose applications yet')}
          detail={canOperate ? tx('docker.createOrImportHint', 'Tạo stack mới, nhập Compose project hoặc cài nhanh từ catalog.', 'Create a stack, import a Compose project, or install from the catalog.') : tx('docker.viewOnlyAccount', 'Tài khoản hiện tại chỉ có quyền xem.', 'The current account has view-only access.')}
          action={canOperate && !query && filter === 'all' ? <button className="button button-primary button-small" type="button" onClick={onCreate}><Plus />{tx('docker.createFirstApplication', 'Tạo ứng dụng đầu tiên', 'Create first application')}</button> : undefined}
        /> : null}
        {visible.map((stack) => <StackRow
          stack={stack}
          canOperate={canOperate && (stack.scopeRole === 'admin' || stack.scopeRole === 'operator')}
          busy={actionMutation.isPending && actionMutation.variables?.id === stack.id}
          onAction={(action) => void operate(stack, action)}
          onEdit={() => onEdit(stack.id)}
          onOpen={() => onOpen(stack.id)}
          formatDate={localizedDate}
          key={stack.id}
        />)}
      </div>
    </main>

    {discovered.length ? <section id="discovered-stacks-section" className="discovered-stacks-section" aria-labelledby="discovered-stacks-title">
      <header className="discovered-stacks-banner">
        <span className="discovered-stacks-banner-icon"><Download /></span>
        <div><p className="eyebrow">{tx('docker.discoveredCompose', 'COMPOSE ĐƯỢC PHÁT HIỆN', 'DISCOVERED COMPOSE')}</p><h3 id="discovered-stacks-title">{tx('docker.unmanagedCompose', 'Compose chưa được quản lý', 'Unmanaged Compose')}</h3><p>{tx('docker.unmanagedDetail', 'Các project đang chạy nhưng chưa có cấu hình và lịch sử phiên bản trong Remotee.', 'Running projects without configuration and version history in Remotee.')}</p></div>
        <span id="discovered-stack-count" className="discovered-stack-count">{tx('docker.projectCount', '{{count}} project', '{{count}} projects', { count: discovered.length })}</span>
      </header>
      <div id="discovered-stacks-grid" className="discovered-stack-list">{discovered.map((stack) => <DiscoveredStackRow stack={stack} canOperate={canOperate} busy={importMutation.isPending && importMutation.variables === stack.key} onImport={() => void importProject(stack)} key={stack.key} />)}</div>
    </section> : null}

    <StackCatalogSection canOperate={canOperate} onInstalled={async (id) => { await onRefresh(); onOpen(id); }} />
  </section>;
}

function StackRow({ stack, canOperate, busy, onAction, onEdit, onOpen, formatDate: dateFormatter }: { stack: StackSummary; canOperate: boolean; busy: boolean; onAction: (action: StackAction) => void; onEdit: () => void; onOpen: () => void; formatDate: (value: unknown, options?: Intl.DateTimeFormatOptions) => string }) {
  const { tx } = useStandaloneI18n();
  const status = stackStateMeta(stack.state, tx);
  const rowClass = stack.state === 'partial' ? 'is-critical' : stack.state !== 'running' || stack.hasPendingVersion ? 'is-attention' : '';
  return <article className={`stack-operation-row ${rowClass}`}>
    <div className="stack-operation-identity"><span className="stack-operation-icon"><Layers3 /></span><div className="stack-operation-copy"><strong>{stack.name}</strong><small>{stack.key}</small><p>{stack.description || tx('docker.noDescription', 'Chưa có mô tả.', 'No description.')}</p></div></div>
    <div className="stack-operation-cell"><span className={`stack-runtime-pill ${status.className}`}><i />{status.label}</span><small>{tx('docker.containerCount', '{{count}} container', '{{count}} containers', { count: stack.containerCount || 0 })}</small></div>
    <div className="stack-operation-cell"><strong>{stack.runningCount || 0}/{stack.serviceCount || 0}</strong><small>{tx('docker.serviceRunning', 'dịch vụ đang chạy', 'services running')}</small></div>
    <div className="stack-operation-version"><strong>v{stack.version || 0}</strong>{stack.hasPendingVersion ? <span className="stack-pending-version">{tx('docker.pendingDeploy', 'Chờ deploy', 'Pending deploy')}</span> : null}</div>
    <div className="stack-operation-cell"><strong>{formatDate(stack.updatedAt, dateFormatter)}</strong><small>{tx('docker.lastUpdated', 'Cập nhật gần nhất', 'Last updated')}</small></div>
    <div className="stack-operation-actions">
      {canOperate && (stack.state === 'running' || stack.state === 'partial') ? <button className="button button-small button-secondary" type="button" onClick={() => onAction('restart')} disabled={busy}>{tx('docker.restart', 'Khởi động lại', 'Restart')}</button> : null}
      {canOperate && !['running', 'partial'].includes(stack.state) ? <button className="button button-small button-primary" type="button" onClick={() => onAction('start')} disabled={busy}>{tx('docker.start', 'Khởi động', 'Start')}</button> : null}
      {canOperate ? <button className="button button-small button-secondary react-stack-edit" type="button" onClick={onEdit} aria-label={tx('docker.editApplicationLabel', 'Chỉnh sửa {{name}}', 'Edit {{name}}', { name: stack.name })}><Pencil /></button> : null}
      <button className="button button-small button-primary" type="button" data-stack-open={stack.id} onClick={onOpen}>{tx('common.open', 'Mở', 'Open')}</button>
    </div>
  </article>;
}

function DiscoveredStackRow({ stack, canOperate, busy, onImport }: { stack: StackSummary; canOperate: boolean; busy: boolean; onImport: () => void }) {
  const { tx } = useStandaloneI18n();
  const status = stackStateMeta(stack.state, tx);
  return <article className="discovered-stack-row">
    <div className="discovered-stack-identity"><span className="discovered-stack-icon"><Download /></span><div><div className="discovered-stack-title"><h4>{stack.name}</h4><span className={`stack-runtime-pill ${status.className}`}><i />{status.label}</span></div><code>{stack.key}</code><p>{stack.descriptionKey ? tx(stack.descriptionKey, 'Stack được Docker Compose phát hiện nhưng chưa được nhập vào Remotee.', 'Docker Compose detected this stack, but it has not been imported into Remotee.') : stack.description}</p>{stack.importError ? <p className="discovered-stack-error">{stack.importError}</p> : null}</div></div>
    <div className="discovered-stack-metrics"><div><strong>{stack.runningCount || 0}</strong><small>{tx('docker.filterRunning', 'Đang chạy', 'Running')}</small></div><div><strong>{stack.serviceCount || 0}</strong><small>{tx('docker.services', 'Dịch vụ', 'Services')}</small></div><div><strong>{stack.containerCount || 0}</strong><small>{tx('docker.containers', 'Container', 'Containers')}</small></div></div>
    <div className="discovered-stack-actions">{canOperate && stack.importable !== false ? <button className="button button-primary button-small" type="button" data-stack-import-project={stack.key} onClick={onImport} disabled={busy}>{busy ? tx('docker.importing', 'Đang nhập…', 'Importing…') : tx('docker.manageApplication', 'Quản lý ứng dụng', 'Manage application')}</button> : <span className="muted">{canOperate ? tx('docker.composeUnreadable', 'Không thể đọc Compose', 'Compose cannot be read') : tx('dashboard.viewOnly', 'Chỉ xem', 'View only')}</span>}</div>
  </article>;
}

function actionLabel(action: StackAction, tx: ReturnType<typeof useStandaloneI18n>['tx']): string {
  const labels: Record<StackAction, string> = {
    start: tx('docker.start', 'Khởi động', 'Start'), stop: tx('docker.stop', 'Dừng', 'Stop'), restart: tx('docker.restart', 'Khởi động lại', 'Restart'),
    rebuild: tx('docker.rebuild', 'Rebuild', 'Rebuild'), pull: tx('docker.pull', 'Tải image', 'Pull'), redeploy: tx('docker.redeploy', 'Redeploy', 'Redeploy'), down: tx('docker.down', 'Gỡ stack', 'Down'),
  };
  return labels[action];
}

function StackEmpty({ icon, title, detail, action }: { icon: React.ReactNode; title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="stack-empty"><span>{icon}</span><strong>{title}</strong>{detail ? <p>{detail}</p> : null}{action ? <div className="stack-empty-action">{action}</div> : null}</div>;
}
