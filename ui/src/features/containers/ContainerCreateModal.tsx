import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { dockerApi, type DockerImage } from './docker-api';
import { imageTags, parseContainerEnvironment, parseContainerPorts, toast } from './docker-ui';

interface Props {
  open: boolean;
  images: DockerImage[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ContainerCreateModal({ open, images, onClose, onSaved }: Props) {
  const references = useMemo(() => [...new Set(images.flatMap(imageTags))].sort(), [images]);
  const [name, setName] = useState('');
  const [image, setImage] = useState('');
  const [command, setCommand] = useState('');
  const [environment, setEnvironment] = useState('');
  const [ports, setPorts] = useState('');
  const [restartPolicy, setRestartPolicy] = useState<'no' | 'always' | 'unless-stopped' | 'on-failure'>('unless-stopped');
  const [start, setStart] = useState(true);

  useEffect(() => {
    if (!open) return;
    setName(''); setImage(references[0] || ''); setCommand(''); setEnvironment(''); setPorts(''); setRestartPolicy('unless-stopped'); setStart(true);
  }, [open, references]);

  const mutation = useMutation({
    mutationFn: dockerApi.createContainer,
    onSuccess: async (result) => {
      if (result.warning) toast(result.warning, 'warning');
      else toast(result.started ? `Đã tạo và khởi động container ${name}.` : `Đã tạo container ${name}.`, 'success');
      await onSaved();
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể tạo container.'),
  });

  if (!open) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      mutation.mutate({ name: name.trim(), image: image.trim(), command: command.trim(), environment: parseContainerEnvironment(environment), ports: parseContainerPorts(ports), restartPolicy, start });
    } catch (error) { toast(error instanceof Error ? error.message : String(error)); }
  };
  return <div id="docker-modal-host" className="modal-backdrop react-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div id="container-modal" className="modal-panel react-modal-panel" role="dialog" aria-modal="true" aria-labelledby="container-modal-title"><form id="container-form" className="modal-card modal-card-wide" onSubmit={submit}><div className="modal-heading"><div><p className="eyebrow">DOCKER CONTAINER</p><h3 id="container-modal-title">Tạo container mới</h3></div><button type="button" className="icon-button" onClick={onClose} aria-label="Đóng"><X /></button></div><div className="form-grid"><label>Tên container<input id="container-name" required minLength={2} maxLength={128} pattern="[A-Za-z0-9][A-Za-z0-9_.-]+" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ví dụ: web-nginx" autoFocus /></label><label>Image<input id="container-image" required maxLength={255} list="container-image-options" value={image} onChange={(event) => setImage(event.target.value)} placeholder="Ví dụ: nginx:latest" /><datalist id="container-image-options">{references.map((reference) => <option value={reference} key={reference} />)}</datalist></label></div><label>Lệnh shell (tuỳ chọn)<textarea id="container-command" maxLength={4096} rows={2} value={command} onChange={(event) => setCommand(event.target.value)} placeholder="Ví dụ: nginx -g 'daemon off;'" /></label><div className="form-grid container-options-grid"><label>Biến môi trường (mỗi dòng một biến)<textarea id="container-environment" maxLength={32768} rows={5} value={environment} onChange={(event) => setEnvironment(event.target.value)} placeholder={'NODE_ENV=production\nPORT=3000'} /><span className="field-help">Định dạng: <code>TEN=gia_tri</code>.</span></label><label>Ánh xạ port (mỗi dòng một port)<textarea id="container-ports" maxLength={4096} rows={5} value={ports} onChange={(event) => setPorts(event.target.value)} placeholder={'8080:80/tcp\n5353:53/udp'} /><span className="field-help">Định dạng: <code>port_host:port_container/tcp</code>.</span></label></div><div className="form-grid container-footer-options"><label>Restart policy<select id="container-restart-policy" value={restartPolicy} onChange={(event) => setRestartPolicy(event.target.value as typeof restartPolicy)}><option value="unless-stopped">Unless stopped</option><option value="always">Always</option><option value="on-failure">On failure</option><option value="no">Không tự khởi động lại</option></select></label><label className="checkbox-label"><input id="container-start" type="checkbox" checked={start} onChange={(event) => setStart(event.target.checked)} /> Khởi động ngay sau khi tạo</label></div><div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Huỷ</button><button id="save-container-button" className="button button-primary" type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Đang tạo container…' : 'Tạo container'}</button></div></form></div></div>;
}
