import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { dockerApi, type DockerImage } from './docker-api';
import { imageLabel, imageTags, splitImageTag, toast } from './docker-ui';

type State = { mode: 'pull' } | { mode: 'tag'; image: DockerImage } | null;

export function ImageModal({ state, onClose, onSaved }: { state: State; onClose: () => void; onSaved: () => Promise<void> }) {
  const [reference, setReference] = useState('');
  const [repository, setRepository] = useState('');
  const [tag, setTag] = useState('latest');
  useEffect(() => {
    if (!state) return;
    setReference('');
    if (state.mode === 'tag') {
      const parts = splitImageTag(imageTags(state.image)[0] || '');
      setRepository(parts.repository);
      setTag(parts.tag);
    } else {
      setRepository('');
      setTag('latest');
    }
  }, [state]);
  const mutation = useMutation({
    mutationFn: async () => state?.mode === 'tag'
      ? dockerApi.tagImage(state.image.id, repository.trim(), tag.trim())
      : dockerApi.pullImage(reference.trim()),
    onSuccess: async () => { toast(state?.mode === 'tag' ? 'Đã cập nhật tag image.' : 'Đã tải image.', 'success'); await onSaved(); },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể cập nhật image.'),
  });
  if (!state) return null;
  const editing = state.mode === 'tag';
  const submit = (event: FormEvent) => { event.preventDefault(); mutation.mutate(); };
  return <div className="modal-backdrop react-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div id="image-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="image-modal-title"><form id="image-form" className="modal-card" onSubmit={submit}><div className="modal-heading"><div><p className="eyebrow">DOCKER IMAGE</p><h3 id="image-modal-title">{editing ? 'Cập nhật tag image' : 'Thêm image từ registry'}</h3></div><button type="button" className="icon-button" onClick={onClose} aria-label="Đóng"><X /></button></div>{editing ? <div className="form-grid"><label>Image nguồn<input disabled value={`${imageLabel(state.image)} · ${state.image.shortId || state.image.id}`} /></label><label>Repository<input id="image-repository" required maxLength={255} value={repository} onChange={(event) => setRepository(event.target.value)} placeholder="Ví dụ: my-org/nginx" autoFocus /></label><label>Tag mới<input id="image-tag" required maxLength={128} value={tag} onChange={(event) => setTag(event.target.value)} placeholder="Ví dụ: production" /></label></div> : <><label>Image cần tải<input id="image-reference" required maxLength={255} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Ví dụ: nginx:latest" autoFocus /></label><p className="field-help">Image được tải từ registry mà Docker Engine đang cấu hình.</p></>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Huỷ</button><button id="save-image-button" className="button button-primary" type="submit" disabled={mutation.isPending}>{mutation.isPending ? editing ? 'Đang lưu tag…' : 'Đang tải image…' : editing ? 'Lưu tag' : 'Tải image'}</button></div></form></div></div>;
}
