import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Plus, ServerCog } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { dockerApi, type ContainerAction, type ContainerListResponse, type StackSummary } from './docker-api';
import { confirmAction, portText, toast } from './docker-ui';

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
  const containers = data?.items ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => containers.filter((container) => [container.name, container.image, container.shortId, container.stackProject, container.stackService]
    .some((value) => String(value || '').toLocaleLowerCase().includes(query))), [containers, query]);
  const mutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ContainerAction }) => dockerApi.containerAction(id, action),
    onSuccess: async (result, variables) => {
      toast(result.message || `Đã ${variables.action} container.`, 'success');
      await onRefresh();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể thao tác container.'),
  });

  const operate = async (id: string, name: string, action: ContainerAction) => {
    if (action === 'remove' && !await confirmAction({ title: 'Xoá container', message: `Bạn có chắc muốn xoá container “${name}”?`, detail: 'Thao tác này không thể hoàn tác.', confirmText: 'Xoá container', tone: 'danger' })) return;
    mutation.mutate({ id, action });
  };

  const openProject = (project: string) => {
    const managed = stacks.find((stack) => stack.key === project);
    if (managed) onOpenStack(managed.id);
    else {
      onShowStacks();
      toast('Project này được phát hiện nhưng chưa được nhập vào Remotee.', 'warning');
    }
  };

  return (
    <section id="docker-containers-view" className="docker-view-panel docker-data-section">
      <header className="docker-data-header"><div><p className="eyebrow">INDIVIDUAL WORKLOADS</p><h3>Containers</h3><p>Điều tra runtime riêng lẻ; ưu tiên thao tác cấp application khi workload thuộc Compose.</p></div>{canOperate ? <button id="add-container-button" className="button button-primary" type="button" onClick={onCreate}><Plus /> Tạo container</button> : null}</header>
      <div className="container-toolbar operations-table-toolbar"><div className="container-count"><span className="workspace-icon"><ServerCog /></span><div><strong id="container-count">{query ? `${visible.length} / ${containers.length}` : containers.length}</strong><small>Workloads</small></div></div><SearchField id="container-search" value={search} onChange={onSearch} placeholder="Tìm container, application hoặc image" label="Tìm container" /></div>
      <div className="panel table-panel operations-table-panel"><div className="table-wrap"><table><thead><tr><th>Name</th><th>Application</th><th>Image</th><th>State</th><th>Ports</th><th>Status</th><th className="actions-column">Actions</th></tr></thead><tbody id="containers-table">{visible.map((container) => {
        const busy = mutation.isPending && mutation.variables?.id === container.id;
        return <tr key={container.id}><td><span className="table-primary">{container.name}</span><span className="table-secondary">{container.shortId}</span></td><td>{container.stackProject ? <button className="stack-container-link" type="button" onClick={() => openProject(container.stackProject!)}><strong>{container.stackProject}</strong><small>{container.stackService || 'service'}</small></button> : <span className="muted">Independent</span>}</td><td>{container.image}</td><td><StatePill value={container.state} /></td><td className="table-secondary react-port-text">{portText(container.ports)}</td><td>{container.status}</td><td className="actions">{canOperate ? <div className="action-group">{container.state !== 'running' ? <button className="button button-small button-secondary" type="button" onClick={() => void operate(container.id, container.name, 'start')} disabled={busy}>Start</button> : null}{container.state === 'running' ? <button className="button button-small button-danger" type="button" onClick={() => void operate(container.id, container.name, 'stop')} disabled={busy}>Stop</button> : null}<button className="button button-small button-secondary" type="button" onClick={() => void operate(container.id, container.name, 'restart')} disabled={busy}>Restart</button><button className="button button-small button-danger" type="button" onClick={() => void operate(container.id, container.name, 'remove')} disabled={busy}>Remove</button></div> : <span className="muted">Chỉ xem</span>}</td></tr>;
      })}{!visible.length ? <tr><td colSpan={7} className="empty-state">{query ? 'Không có container phù hợp.' : 'Không có container.'}</td></tr> : null}</tbody></table></div></div>
    </section>
  );
}

export function StatePill({ value }: { value: string }) {
  const lower = value.toLowerCase();
  const className = lower === 'running' ? 'state-running' : ['exited', 'dead'].includes(lower) ? 'state-exited' : ['created', 'paused'].includes(lower) ? 'state-created' : 'state-other';
  return <span className={`state-pill ${className}`}>{value}</span>;
}
