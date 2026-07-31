import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Plus, ServerCog } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type ContainerAction, type ContainerListResponse, type StackSummary } from './docker-api';
import { confirmAction, containerStateLabel, portText, toast } from './docker-ui';

interface Props {
  data?: ContainerListResponse;
  stacks: StackSummary[];
  search: string;
  onSearch: (value: string) => void;
  onCreate: () => void;
  onOpenStack: (id: number) => void;
  onShowStacks: () => void;
  onRefresh: () => Promise<void>;
}

export function ContainerWorkspace({ data, stacks, search, onSearch, onCreate, onOpenStack, onShowStacks, onRefresh }: Props) {
  const { tx } = useStandaloneI18n();
  const containers = data?.items ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => containers.filter((container) => [container.name, container.image, container.shortId, container.stackProject, container.stackService]
    .some((value) => String(value || '').toLocaleLowerCase().includes(query))), [containers, query]);
  const mutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ContainerAction }) => dockerApi.containerAction(id, action),
    onSuccess: async (result, variables) => {
      const fallback: Record<ContainerAction, string> = {
        start: tx('docker.action.start', 'Đã khởi động container.', 'Container started.'),
        stop: tx('docker.action.stop', 'Đã dừng container.', 'Container stopped.'),
        restart: tx('docker.action.restart', 'Đã khởi động lại container.', 'Container restarted.'),
        remove: tx('docker.action.remove', 'Đã xoá container.', 'Container removed.'),
      };
      toast(result.message || fallback[variables.action], 'success');
      await onRefresh();
    },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.containerActionFailed', 'Không thể thao tác container.', 'Unable to operate the container.')),
  });

  const operate = async (id: string, name: string, action: ContainerAction) => {
    if (action === 'remove' && !await confirmAction({
      title: tx('docker.removeContainerTitle', 'Xoá container', 'Remove container'),
      message: tx('docker.removeContainerMessage', 'Bạn có chắc muốn xoá container “{{name}}”?', 'Remove container “{{name}}”?', { name }),
      detail: tx('common.irreversible', 'Thao tác này không thể hoàn tác.', 'This action cannot be undone.'),
      confirmText: tx('docker.removeContainerTitle', 'Xoá container', 'Remove container'), tone: 'danger',
    })) return;
    mutation.mutate({ id, action });
  };

  const openProject = (project: string) => {
    const managed = stacks.find((stack) => stack.key === project);
    if (managed) onOpenStack(managed.id);
    else {
      onShowStacks();
      toast(tx('docker.projectNotManaged', 'Project này được phát hiện nhưng chưa được nhập vào Remotee.', 'This project was detected but has not been imported into Remotee.'), 'warning');
    }
  };

  return (
    <section id="docker-containers-view" className="docker-view-panel docker-data-section">
      <header className="docker-data-header"><div><p className="eyebrow">{tx('docker.individualWorkloads', 'WORKLOAD RIÊNG LẺ', 'INDIVIDUAL WORKLOADS')}</p><h3>{tx('docker.containers', 'Container', 'Containers')}</h3><p>{tx('docker.containerDetail', 'Điều tra runtime riêng lẻ; ưu tiên thao tác cấp ứng dụng khi workload thuộc Compose.', 'Inspect individual runtime state; prefer application-level actions for Compose workloads.')}</p></div>{canOperate ? <button id="add-container-button" className="button button-primary" type="button" onClick={onCreate}><Plus /> {tx('docker.createContainer', 'Tạo container', 'Create container')}</button> : null}</header>
      <div className="container-toolbar operations-table-toolbar"><div className="container-count"><span className="workspace-icon"><ServerCog /></span><div><strong id="container-count">{query ? `${visible.length} / ${containers.length}` : containers.length}</strong><small>{tx('docker.workloads', 'Workload', 'Workloads')}</small></div></div><SearchField id="container-search" value={search} onChange={onSearch} placeholder={tx('docker.searchContainers', 'Tìm container, ứng dụng hoặc image', 'Search containers, applications, or images')} label={tx('docker.searchContainerLabel', 'Tìm container', 'Search containers')} /></div>
      <div className="panel table-panel operations-table-panel"><div className="table-wrap"><table><thead><tr><th>{tx('docker.name', 'Tên', 'Name')}</th><th>{tx('docker.application', 'Ứng dụng', 'Application')}</th><th>{tx('docker.image', 'Image', 'Image')}</th><th>{tx('docker.state', 'Trạng thái', 'State')}</th><th>{tx('docker.ports', 'Port', 'Ports')}</th><th>{tx('docker.status', 'Tình trạng', 'Status')}</th><th className="actions-column">{tx('common.actions', 'Thao tác', 'Actions')}</th></tr></thead><tbody id="containers-table">{visible.map((container) => {
        const busy = mutation.isPending && mutation.variables?.id === container.id;
        return <tr key={container.id}><td><span className="table-primary">{container.name}</span><span className="table-secondary">{container.shortId}</span></td><td>{container.stackProject ? <button className="stack-container-link" type="button" onClick={() => openProject(container.stackProject!)}><strong>{container.stackProject}</strong><small>{container.stackService || tx('docker.service', 'dịch vụ', 'service')}</small></button> : <span className="muted">{tx('docker.independent', 'Độc lập', 'Independent')}</span>}</td><td>{container.image}</td><td><StatePill value={container.state} /></td><td className="table-secondary react-port-text">{portText(container.ports)}</td><td>{container.status}</td><td className="actions">{canOperate ? <div className="action-group">{container.state !== 'running' ? <button className="button button-small button-secondary" type="button" onClick={() => void operate(container.id, container.name, 'start')} disabled={busy}>{tx('docker.start', 'Khởi động', 'Start')}</button> : null}{container.state === 'running' ? <button className="button button-small button-danger" type="button" onClick={() => void operate(container.id, container.name, 'stop')} disabled={busy}>{tx('docker.stop', 'Dừng', 'Stop')}</button> : null}<button className="button button-small button-secondary" type="button" onClick={() => void operate(container.id, container.name, 'restart')} disabled={busy}>{tx('docker.restart', 'Khởi động lại', 'Restart')}</button><button className="button button-small button-danger" type="button" onClick={() => void operate(container.id, container.name, 'remove')} disabled={busy}>{tx('docker.remove', 'Xoá', 'Remove')}</button></div> : <span className="muted">{tx('dashboard.viewOnly', 'Chỉ xem', 'View only')}</span>}</td></tr>;
      })}{!visible.length ? <tr><td colSpan={7} className="empty-state">{query ? tx('docker.noMatchingContainers', 'Không có container phù hợp.', 'No matching containers.') : tx('docker.noContainers', 'Không có container.', 'No containers.')}</td></tr> : null}</tbody></table></div></div>
    </section>
  );
}

export function StatePill({ value }: { value: string }) {
  const { tx } = useStandaloneI18n();
  const lower = value.toLowerCase();
  const className = lower === 'running' ? 'state-running' : ['exited', 'dead'].includes(lower) ? 'state-exited' : ['created', 'paused'].includes(lower) ? 'state-created' : 'state-other';
  return <span className={`state-pill ${className}`}>{containerStateLabel(value, tx)}</span>;
}
