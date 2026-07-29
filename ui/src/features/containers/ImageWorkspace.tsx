import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Boxes, Plus } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { dockerApi, type DockerImage, type ImageListResponse } from './docker-api';
import { confirmAction, formatBytes, imageLabel, imageTags, toast } from './docker-ui';

interface Props {
  data?: ImageListResponse;
  search: string;
  onSearch: (value: string) => void;
  onPull: () => void;
  onTag: (image: DockerImage) => void;
  onRefresh: () => Promise<void>;
}

export function ImageWorkspace({ data, search, onSearch, onPull, onTag, onRefresh }: Props) {
  const images = data?.items ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => images.filter((image) => [image.id, image.shortId, ...imageTags(image)].some((value) => String(value || '').toLocaleLowerCase().includes(query))), [images, query]);
  const removeMutation = useMutation({
    mutationFn: dockerApi.removeImage,
    onSuccess: async () => { toast('Đã xoá Docker image.', 'success'); await onRefresh(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể xoá image.'),
  });
  const remove = async (image: DockerImage) => {
    const name = imageLabel(image);
    if (!await confirmAction({ title: 'Xoá Docker image', message: `Bạn có chắc muốn xoá image “${name}”?`, detail: 'Docker sẽ từ chối nếu image vẫn đang được container sử dụng.', confirmText: 'Xoá image', tone: 'danger' })) return;
    removeMutation.mutate(image.id);
  };
  return <section id="docker-images-view" className="docker-view-panel docker-data-section" aria-labelledby="images-heading"><header className="docker-data-header"><div><p className="eyebrow">IMAGE INVENTORY</p><h3 id="images-heading">Docker images</h3><p>Theo dõi tag, dung lượng và mức độ sử dụng trước khi cập nhật hoặc xoá.</p></div>{canOperate ? <button id="add-image-button" className="button button-primary" type="button" onClick={onPull}><Plus /> Thêm image</button> : null}</header><div className="container-toolbar operations-table-toolbar"><div className="container-count"><span className="workspace-icon image-icon"><Boxes /></span><div><strong id="image-count">{query ? `${visible.length} / ${images.length}` : images.length}</strong><small>Images</small></div></div><SearchField id="image-search" value={search} onChange={onSearch} placeholder="Tìm image, repository hoặc tag" label="Tìm Docker image" /></div><div className="panel table-panel operations-table-panel"><div className="table-wrap"><table><thead><tr><th>Image / tag</th><th>Image ID</th><th>Size</th><th>Containers</th><th>State</th><th className="actions-column">Actions</th></tr></thead><tbody id="images-table">{visible.map((image) => { const tags = imageTags(image); const busy = removeMutation.isPending && removeMutation.variables === image.id; return <tr key={image.id}><td><span className="table-primary">{imageLabel(image)}</span><span className="table-secondary">{tags.length > 1 ? `+${tags.length - 1} tag khác` : image.shortId || '–'}</span></td><td className="table-secondary image-id">{image.shortId || image.id}</td><td>{formatBytes(image.size)}</td><td>{image.containers || 0}</td><td><span className={`state-pill ${image.containers > 0 ? 'state-running' : 'state-other'}`}>{image.containers > 0 ? 'In use' : 'Unused'}</span></td><td className="actions">{canOperate ? <div className="action-group"><button className="button button-small button-secondary" type="button" onClick={() => onTag(image)}>Edit tag</button><button className="button button-small button-danger" type="button" onClick={() => void remove(image)} disabled={busy}>Remove</button></div> : <span className="muted">Chỉ xem</span>}</td></tr>; })}{!visible.length ? <tr><td colSpan={6} className="empty-state">{query ? 'Không có image phù hợp.' : 'Không có Docker image.'}</td></tr> : null}</tbody></table></div></div></section>;
}
