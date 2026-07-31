import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type DockerImage } from './docker-api';
import { imageLabel, imageTags, splitImageTag, toast } from './docker-ui';

type State = { mode: 'pull' } | { mode: 'tag'; image: DockerImage } | null;

export function ImageModal({ state, onClose, onSaved }: { state: State; onClose: () => void; onSaved: () => Promise<void> }) {
  const { tx } = useStandaloneI18n();
  const [reference, setReference] = useState('');
  const [repository, setRepository] = useState('');
  const [tag, setTag] = useState('latest');
  useEffect(() => {
    if (!state) return;
    setReference('');
    if (state.mode === 'tag') {
      const parts = splitImageTag(imageTags(state.image)[0] || '');
      setRepository(parts.repository); setTag(parts.tag);
    } else { setRepository(''); setTag('latest'); }
  }, [state]);
  const mutation = useMutation({
    mutationFn: async () => state?.mode === 'tag' ? dockerApi.tagImage(state.image.id, repository.trim(), tag.trim()) : dockerApi.pullImage(reference.trim()),
    onSuccess: async (result) => { toast(result.message || (state?.mode === 'tag' ? tx('docker.imageTagged', 'Đã cập nhật tag image.', 'Image tag updated.') : tx('docker.imagePulled', 'Đã tải image.', 'Image pulled.')), 'success'); await onSaved(); },
    onError: (error) => toast(error instanceof Error ? error.message : tx('docker.updateImageFailed', 'Không thể cập nhật image.', 'Unable to update the image.')),
  });
  if (!state) return null;
  const editing = state.mode === 'tag';
  const submit = (event: FormEvent) => { event.preventDefault(); mutation.mutate(); };
  return <div className="modal-backdrop react-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div id="image-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="image-modal-title"><form id="image-form" className="modal-card" onSubmit={submit}><div className="modal-heading"><div><p className="eyebrow">DOCKER IMAGE</p><h3 id="image-modal-title">{editing ? tx('docker.updateImageTag', 'Cập nhật tag image', 'Update image tag') : tx('docker.addRegistryImage', 'Thêm image từ registry', 'Add image from registry')}</h3></div><button type="button" className="icon-button" onClick={onClose} aria-label={tx('common.close', 'Đóng', 'Close')}><X /></button></div>{editing ? <div className="form-grid"><label>{tx('docker.sourceImage', 'Image nguồn', 'Source image')}<input disabled value={`${imageLabel(state.image, tx)} · ${state.image.shortId || state.image.id}`} /></label><label>Repository<input id="image-repository" required maxLength={255} value={repository} onChange={(event) => setRepository(event.target.value)} placeholder={tx('docker.repositoryExample', 'Ví dụ: my-org/nginx', 'Example: my-org/nginx')} autoFocus /></label><label>{tx('docker.newTag', 'Tag mới', 'New tag')}<input id="image-tag" required maxLength={128} value={tag} onChange={(event) => setTag(event.target.value)} placeholder={tx('docker.tagExample', 'Ví dụ: production', 'Example: production')} /></label></div> : <><label>{tx('docker.imageToPull', 'Image cần tải', 'Image to pull')}<input id="image-reference" required maxLength={255} value={reference} onChange={(event) => setReference(event.target.value)} placeholder={tx('docker.imageExample', 'Ví dụ: nginx:latest', 'Example: nginx:latest')} autoFocus /></label><p className="field-help">{tx('docker.registryDetail', 'Image được tải từ registry mà Docker Engine đang cấu hình.', 'The image is pulled from the registry configured for the Docker Engine.')}</p></>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>{tx('common.cancel', 'Huỷ', 'Cancel')}</button><button id="save-image-button" className="button button-primary" type="submit" disabled={mutation.isPending}>{mutation.isPending ? editing ? tx('docker.savingTag', 'Đang lưu tag…', 'Saving tag…') : tx('docker.pullingImage', 'Đang tải image…', 'Pulling image…') : editing ? tx('docker.saveTag', 'Lưu tag', 'Save tag') : tx('docker.pullImage', 'Tải image', 'Pull image')}</button></div></form></div></div>;
}
