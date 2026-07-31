import { useEffect, useState } from 'react';
import { AlertTriangle, LoaderCircle, RefreshCw, Save, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../lib/api';
import type { FileItem } from '../files-api';
import { fileMutationsApi, filesApi } from '../files-api';
import { fileToast } from '../files-feedback';
import { formatBytes } from '../files-model';
import { fileTx } from '../files-i18n';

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
      fileToast(fileTx('files.textSaved', 'Đã lưu tệp văn bản.', 'Text file saved.'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) setConflict(true);
      fileToast(error instanceof Error ? error.message : fileTx('files.textSaveFailed', 'Không thể lưu tệp văn bản.', 'Unable to save the text file.'));
    },
  });
  if (!item) return null;
  const modified = Boolean(query.data && content !== query.data.content);
  return <div className="react-file-modal-backdrop" role="presentation"><section id="react-text-editor-modal" className="react-text-editor-modal" role="dialog" aria-modal="true" aria-labelledby="react-text-editor-title"><header><div><p className="eyebrow">{fileTx('files.textEditorKicker', 'TRÌNH SOẠN VĂN BẢN', 'TEXT EDITOR')}</p><h3 id="react-text-editor-title">{item.name}</h3><p className="muted">{item.path}</p></div><button className="icon-button" type="button" onClick={onClose} disabled={mutation.isPending} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header>{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.openingFile', 'Đang mở tệp…', 'Opening file…')}</strong></div> : null}{query.error ? <div className="notice"><AlertTriangle />{query.error instanceof Error ? query.error.message : fileTx('files.openFailed', 'Không thể mở tệp.', 'Unable to open the file.')}</div> : null}{query.data ? <><div className="react-text-editor-status"><span>{formatBytes(new Blob([content]).size)} / {formatBytes(query.data.maxBytes)}</span><span>{modified ? fileTx('files.unsavedChanges', 'Có thay đổi chưa lưu', 'Unsaved changes') : fileTx('files.synced', 'Đã đồng bộ', 'Synced')}</span></div>{conflict ? <div className="notice react-text-conflict"><AlertTriangle /><div><strong>{fileTx('files.changedElsewhere', 'Tệp đã thay đổi ở nơi khác.', 'The file changed elsewhere.')}</strong><p>{fileTx('files.reloadBeforeEditing', 'Tải lại phiên bản mới trước khi tiếp tục chỉnh sửa.', 'Reload the latest version before continuing to edit.')}</p></div><button className="button button-secondary button-small" type="button" onClick={() => void query.refetch()}><RefreshCw /> {fileTx('common.reload', 'Tải lại', 'Reload')}</button></div> : null}<textarea id="react-text-editor-content" value={content} onChange={(event) => setContent(event.target.value)} spellCheck={false} maxLength={query.data.maxBytes} /></> : null}<footer><button className="button button-secondary" type="button" onClick={onClose} disabled={mutation.isPending}>{fileTx('common.close', 'Đóng', 'Close')}</button><button id="react-text-save" className="button button-primary" type="button" onClick={() => mutation.mutate()} disabled={!modified || mutation.isPending || conflict}><Save />{mutation.isPending ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : fileTx('files.saveChanges', 'Lưu thay đổi', 'Save changes')}</button></footer></section></div>;
}
