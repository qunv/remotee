import { Download, LoaderCircle, Pencil, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { filesApi } from '../files-api';
import { previewKind } from '../files-model';
import { fileTx } from '../files-i18n';

interface Props {
  item: FileItem | null;
  volume: string;
  canModify: boolean;
  onClose: () => void;
  onEdit: (item: FileItem) => void;
}

export function FilePreviewModal({ item, volume, canModify, onClose, onEdit }: Props) {
  const kind = item ? previewKind(item) : '';
  if (!item || !kind) return null;
  return <div className="file-viewer-backdrop react-file-modal-backdrop" role="presentation"><section id="react-file-preview-modal" className={`react-file-preview-modal is-${kind}`} role="dialog" aria-modal="true" aria-labelledby="react-file-preview-title"><header><div><p className="eyebrow">{fileTx('files.previewKicker', 'XEM TRƯỚC TỆP', 'FILE PREVIEW')}</p><h3 id="react-file-preview-title">{item.name}</h3><p className="muted">{item.path}</p></div><div className="react-preview-actions">{kind === 'text' && canModify ? <button className="button button-secondary button-small" type="button" data-react-file-edit={item.path} onClick={() => { onClose(); onEdit(item); }}><Pencil /> {fileTx('files.edit', 'Chỉnh sửa', 'Edit')}</button> : null}<a className="button button-secondary button-small" href={filesApi.downloadUrl(volume, item.path)} download={item.name}><Download /> {fileTx('common.download', 'Tải xuống', 'Download')}</a><button className="icon-button" type="button" onClick={onClose} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></div></header><div className="react-file-preview-stage">{kind === 'text' ? <TextPreview item={item} volume={volume} /> : null}{kind === 'image' ? <ImagePreview item={item} volume={volume} /> : null}{kind === 'video' ? <VideoPreview item={item} volume={volume} /> : null}{kind === 'audio' ? <AudioPreview item={item} volume={volume} /> : null}{kind === 'pdf' || kind === 'office' ? <DocumentPreview item={item} volume={volume} office={kind === 'office'} /> : null}</div></section></div>;
}

function TextPreview({ item, volume }: { item: FileItem; volume: string }) {
  const query = useQuery({ queryKey: ['files', 'text', volume, item.path], queryFn: () => filesApi.text(volume, item.path) });
  if (query.isPending) return <PreviewLoading label={fileTx('files.readingContent', 'Đang đọc nội dung…', 'Reading contents…')} />;
  if (query.error) return <div className="notice">{query.error instanceof Error ? query.error.message : fileTx('files.readFailed', 'Không thể đọc tệp.', 'Unable to read the file.')}</div>;
  return <pre className="react-text-preview">{query.data.content}</pre>;
}

function ImagePreview({ item, volume }: { item: FileItem; volume: string }) {
  const [scale, setScale] = useState(1);
  return <div className="react-image-preview"><div className="react-image-toolbar"><button className="icon-button" type="button" onClick={() => setScale((value) => Math.max(.1, value / 1.25))} aria-label={fileTx('files.zoomOut', 'Thu nhỏ', 'Zoom out')}><ZoomOut /></button><span>{Math.round(scale * 100)}%</span><button className="icon-button" type="button" onClick={() => setScale((value) => Math.min(8, value * 1.25))} aria-label={fileTx('files.zoomIn', 'Phóng to', 'Zoom in')}><ZoomIn /></button><button className="icon-button" type="button" onClick={() => setScale(1)} aria-label={fileTx('common.reset', 'Đặt lại', 'Reset')}><RotateCcw /></button></div><div className="react-image-stage"><img src={filesApi.mediaUrl(volume, item.path)} alt={item.name} style={{ transform: `scale(${scale})` }} /></div></div>;
}

function AudioPreview({ item, volume }: { item: FileItem; volume: string }) {
  return <div className="react-audio-preview"><span aria-hidden="true">♪</span><h4>{item.name}</h4><audio src={filesApi.mediaUrl(volume, item.path)} controls preload="metadata" autoPlay /></div>;
}

function DocumentPreview({ item, volume, office }: { item: FileItem; volume: string; office: boolean }) {
  const source = office ? filesApi.officePreviewUrl(item.path) : filesApi.mediaUrl(volume, item.path);
  return <iframe className="react-document-preview" src={source} title={item.name} />;
}

function VideoPreview({ item, volume }: { item: FileItem; volume: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const progressQuery = useQuery({ queryKey: ['files', 'video-progress', volume, item.path], queryFn: () => filesApi.videoProgress(volume, item.path) });
  const saveMutation = useMutation({ mutationFn: (payload: { path: string; positionSeconds: number; durationSeconds: number }) => filesApi.saveVideoProgress(volume, payload) });
  const lastSaved = useRef(0);
  useEffect(() => {
    const element = video.current;
    if (!element || !progressQuery.data?.hasProgress || progressQuery.data.completed) return;
    const restore = () => { if (progressQuery.data.positionSeconds >= 5 && progressQuery.data.positionSeconds < element.duration - 5) element.currentTime = progressQuery.data.positionSeconds; };
    element.addEventListener('loadedmetadata', restore, { once: true });
    return () => element.removeEventListener('loadedmetadata', restore);
  }, [progressQuery.data]);
  const persist = () => {
    const element = video.current;
    if (!element || !Number.isFinite(element.duration)) return;
    const now = Date.now();
    if (now - lastSaved.current < 10_000 && !element.paused) return;
    lastSaved.current = now;
    saveMutation.mutate({ path: item.path, positionSeconds: element.currentTime, durationSeconds: element.duration });
  };
  return <div className="react-video-preview"><video ref={video} src={filesApi.mediaUrl(volume, item.path)} controls preload="metadata" autoPlay onTimeUpdate={persist} onPause={persist} /></div>;
}

function PreviewLoading({ label }: { label: string }) {
  return <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>{label}</strong></div>;
}
