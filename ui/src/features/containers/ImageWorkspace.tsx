import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Boxes, Plus } from 'lucide-react';
import { SearchField } from '../../components/ui';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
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
  const { tx } = useStandaloneI18n();
  const images = data?.items ?? [];
  const canOperate = Boolean(data?.canOperate && !data.readOnly);
  const query = search.trim().toLocaleLowerCase();
  const visible = useMemo(() => images.filter((image) => [image.id, image.shortId, ...imageTags(image)].some((value) => String(value || '').toLocaleLowerCase().includes(query))), [images, query]);
  const removeMutation = useMutation({
    mutationFn: dockerApi.removeImage,
    onSuccess: async (result) => { toast(result.message || tx('docker.imageRemoved', 'Đã xoá Docker image.', 'Docker image removed.'), 'success'); await onRefresh(); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.removeImageFailed', 'Không thể xoá image.', 'Unable to remove the image.')),
  });
  const remove = async (image: DockerImage) => {
    const name = imageLabel(image, tx);
    if (!await confirmAction({ title: tx('docker.removeImageTitle', 'Xoá Docker image', 'Remove Docker image'), message: tx('docker.removeImageMessage', 'Bạn có chắc muốn xoá image “{{name}}”?', 'Remove image “{{name}}”?', { name }), detail: tx('docker.removeImageDetail', 'Docker sẽ từ chối nếu image vẫn đang được container sử dụng.', 'Docker will reject the operation if a container is still using the image.'), confirmText: tx('docker.removeImageTitle', 'Xoá image', 'Remove image'), tone: 'danger' })) return;
    removeMutation.mutate(image.id);
  };
  return <section id="docker-images-view" className="docker-view-panel docker-data-section" aria-labelledby="images-heading"><header className="docker-data-header"><div><p className="eyebrow">{tx('docker.imageInventory', 'KHO IMAGE', 'IMAGE INVENTORY')}</p><h3 id="images-heading">{tx('docker.imagesTitle', 'Docker image', 'Docker images')}</h3><p>{tx('docker.imagesDetail', 'Theo dõi tag, dung lượng và mức độ sử dụng trước khi cập nhật hoặc xoá.', 'Track tags, size, and usage before updating or removing images.')}</p></div>{canOperate ? <button id="add-image-button" className="button button-primary" type="button" onClick={onPull}><Plus /> {tx('docker.addImage', 'Thêm image', 'Add image')}</button> : null}</header><div className="container-toolbar operations-table-toolbar"><div className="container-count"><span className="workspace-icon image-icon"><Boxes /></span><div><strong id="image-count">{query ? `${visible.length} / ${images.length}` : images.length}</strong><small>{tx('docker.images', 'Image', 'Images')}</small></div></div><SearchField id="image-search" value={search} onChange={onSearch} placeholder={tx('docker.searchImages', 'Tìm image, repository hoặc tag', 'Search images, repositories, or tags')} label={tx('docker.searchImageLabel', 'Tìm Docker image', 'Search Docker images')} /></div><div className="panel table-panel operations-table-panel"><div className="table-wrap"><table><thead><tr><th>{tx('docker.imageTag', 'Image / tag', 'Image / tag')}</th><th>{tx('docker.imageId', 'Mã image', 'Image ID')}</th><th>{tx('docker.size', 'Dung lượng', 'Size')}</th><th>{tx('docker.containers', 'Container', 'Containers')}</th><th>{tx('docker.state', 'Trạng thái', 'State')}</th><th className="actions-column">{tx('common.actions', 'Thao tác', 'Actions')}</th></tr></thead><tbody id="images-table">{visible.map((image) => { const tags = imageTags(image); const busy = removeMutation.isPending && removeMutation.variables === image.id; return <tr key={image.id}><td><span className="table-primary">{imageLabel(image, tx)}</span><span className="table-secondary">{tags.length > 1 ? tx('docker.moreTags', '+{{count}} tag khác', '+{{count}} more tags', { count: tags.length - 1 }) : image.shortId || '–'}</span></td><td className="table-secondary image-id">{image.shortId || image.id}</td><td>{formatBytes(image.size)}</td><td>{image.containers || 0}</td><td><span className={`state-pill ${image.containers > 0 ? 'state-running' : 'state-other'}`}>{image.containers > 0 ? tx('docker.inUse', 'Đang sử dụng', 'In use') : tx('docker.unused', 'Chưa sử dụng', 'Unused')}</span></td><td className="actions">{canOperate ? <div className="action-group"><button className="button button-small button-secondary" type="button" onClick={() => onTag(image)}>{tx('docker.editTag', 'Sửa tag', 'Edit tag')}</button><button className="button button-small button-danger" type="button" onClick={() => void remove(image)} disabled={busy}>{tx('docker.remove', 'Xoá', 'Remove')}</button></div> : <span className="muted">{tx('dashboard.viewOnly', 'Chỉ xem', 'View only')}</span>}</td></tr>; })}{!visible.length ? <tr><td colSpan={6} className="empty-state">{query ? tx('docker.noMatchingImages', 'Không có image phù hợp.', 'No matching images.') : tx('docker.noImages', 'Không có Docker image.', 'No Docker images.')}</td></tr> : null}</tbody></table></div></div></section>;
}
