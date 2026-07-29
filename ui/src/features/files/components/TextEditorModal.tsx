import { useEffect, useState } from 'react';
import { AlertTriangle, LoaderCircle, RefreshCw, Save, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../lib/api';
import type { FileItem } from '../files-api';
import { fileMutationsApi, filesApi } from '../files-api';
import { fileToast } from '../files-feedback';
import { formatBytes } from '../files-model';

export function TextEditorModal({ item, volume, onClose }: { item: FileItem | null; volume: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['files', 'text-editor', volume, item?.path], queryFn: () => filesApi.text(volume, item!.path), enabled: Boolean(item) });
  const [content, setContent] = useState('');
  const [revision, setRevision] = useState('');
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    if (!query.data) return;
    setContent(query.data.content);
    setRevision(query.data.revision);
    setConflict(false);
  }, [query.data]);
  const mutation = useMutation({
    mutationFn: () => fileMutationsApi.saveText(volume, { path: item!.path, content, revision }),
    onSuccess: async (result) => {
      setRevision(result.revision);
      setConflict(false);
      queryClient.setQueryData(['files', 'text-editor', volume, item?.path], query.data ? {
        ...query.data,
        content,
        size: result.size,
        modifiedAt: result.modifiedAt,
        revision: result.revision,
      } : query.data);
      fileToast('Đã lưu tệp văn bản.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) setConflict(true);
      fileToast(error instanceof Error ? error.message : 'Không thể lưu tệp văn bản.');
    },
  });
  if (!item) return null;
  const modified = Boolean(query.data && content !== query.data.content);
  return <div className="react-file-modal-backdrop" role="presentation"><section id="react-text-editor-modal" className="react-text-editor-modal" role="dialog" aria-modal="true" aria-labelledby="react-text-editor-title"><header><div><p className="eyebrow">TEXT EDITOR</p><h3 id="react-text-editor-title">{item.name}</h3><p className="muted">{item.path}</p></div><button className="icon-button" type="button" onClick={onClose} disabled={mutation.isPending} aria-label="Đóng"><X /></button></header>{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>Đang mở tệp…</strong></div> : null}{query.error ? <div className="notice"><AlertTriangle />{query.error instanceof Error ? query.error.message : 'Không thể mở tệp.'}</div> : null}{query.data ? <><div className="react-text-editor-status"><span>{formatBytes(new Blob([content]).size)} / {formatBytes(query.data.maxBytes)}</span><span>{modified ? 'Có thay đổi chưa lưu' : 'Đã đồng bộ'}</span></div>{conflict ? <div className="notice react-text-conflict"><AlertTriangle /><div><strong>Tệp đã thay đổi ở nơi khác.</strong><p>Tải lại phiên bản mới trước khi tiếp tục chỉnh sửa.</p></div><button className="button button-secondary button-small" type="button" onClick={() => void query.refetch()}><RefreshCw /> Tải lại</button></div> : null}<textarea id="react-text-editor-content" value={content} onChange={(event) => setContent(event.target.value)} spellCheck={false} maxLength={query.data.maxBytes} /></> : null}<footer><button className="button button-secondary" type="button" onClick={onClose} disabled={mutation.isPending}>Đóng</button><button id="react-text-save" className="button button-primary" type="button" onClick={() => mutation.mutate()} disabled={!modified || mutation.isPending || conflict}><Save />{mutation.isPending ? 'Đang lưu…' : 'Lưu thay đổi'}</button></footer></section></div>;
}
