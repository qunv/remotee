import { Download, LoaderCircle, Pencil, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FileItem } from '../../files-api';
import { previewKind } from '../../files-model';
import { readClientFile } from '../client-drive-api';
import type { ClientDirectoryHandle } from '../client-drive-types';

export function ClientDrivePreviewModal({ root, rootLabel, item, onClose, onEdit, onDownload }: {
  root: ClientDirectoryHandle | null;
  rootLabel: string;
  item: FileItem | null;
  onClose: () => void;
  onEdit: (item: FileItem) => void;
  onDownload: (item: FileItem) => void;
}) {
  const kind = item ? previewKind(item) : '';
  const query = useQuery({
    queryKey: ['files', 'client-drive', 'preview', rootLabel, item?.path, item?.modifiedAt],
    queryFn: () => readClientFile(root!, item!),
    enabled: Boolean(root && item && kind),
  });
  const objectUrl = useObjectUrl(query.data ?? null);
  if (!item || !kind) return null;
  return <div className="file-viewer-backdrop react-file-modal-backdrop" role="presentation"><section id="client-drive-preview-modal" className={`react-file-preview-modal is-${kind}`} role="dialog" aria-modal="true" aria-labelledby="client-drive-preview-title"><header><div><p className="eyebrow">CLIENT DRIVE PREVIEW</p><h3 id="client-drive-preview-title">{item.name}</h3><p className="muted">{item.path}</p></div><div className="react-preview-actions">{kind === 'text' ? <button className="button button-secondary button-small" type="button" onClick={() => { onClose(); onEdit(item); }}><Pencil /> Chỉnh sửa</button> : null}<button className="button button-secondary button-small" type="button" onClick={() => onDownload(item)}><Download /> Tải xuống</button><button className="icon-button" type="button" onClick={onClose} aria-label="Đóng"><X /></button></div></header><div className="react-file-preview-stage">{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>Đang đọc tệp cục bộ…</strong></div> : null}{query.error ? <div className="notice">{query.error instanceof Error ? query.error.message : 'Không thể đọc tệp.'}</div> : null}{query.data ? <ClientPreviewContent file={query.data} kind={kind} objectUrl={objectUrl} /> : null}</div></section></div>;
}

function ClientPreviewContent({ file, kind, objectUrl }: { file: File; kind: string; objectUrl: string }) {
  const [scale, setScale] = useState(1);
  const [text, setText] = useState('');
  useEffect(() => { if (kind === 'text') void file.text().then(setText); }, [file, kind]);
  if (kind === 'text') return <pre className="react-text-preview">{text}</pre>;
  if (!objectUrl) return null;
  if (kind === 'image') return <div className="react-image-preview"><div className="react-image-toolbar"><button className="icon-button" type="button" onClick={() => setScale((value) => Math.max(.1, value / 1.25))} aria-label="Thu nhỏ"><ZoomOut /></button><span>{Math.round(scale * 100)}%</span><button className="icon-button" type="button" onClick={() => setScale((value) => Math.min(8, value * 1.25))} aria-label="Phóng to"><ZoomIn /></button></div><div className="react-image-stage"><img src={objectUrl} alt={file.name} style={{ transform: `scale(${scale})` }} /></div></div>;
  if (kind === 'video') return <div className="react-video-preview"><video src={objectUrl} controls preload="metadata" autoPlay /></div>;
  if (kind === 'audio') return <div className="react-audio-preview"><span aria-hidden="true">♪</span><h4>{file.name}</h4><audio src={objectUrl} controls preload="metadata" autoPlay /></div>;
  if (kind === 'pdf') return <iframe className="react-document-preview" src={objectUrl} title={file.name} />;
  return <div className="react-files-empty is-compact"><strong>Không có preview cục bộ cho định dạng này.</strong></div>;
}

function useObjectUrl(file: File | null): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
