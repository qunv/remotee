import { AlertTriangle, LoaderCircle, RefreshCw, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../../files-api';
import { fileToast } from '../../files-feedback';
import { fileTx } from '../../files-i18n';
import { formatBytes } from '../../files-model';
import { readClientText, writeClientText } from '../client-drive-api';
import { clientTextLimit } from '../client-drive-model';
import type { ClientDirectoryHandle } from '../client-drive-types';
import { clientDriveQueryPrefix } from '../hooks/useClientDrive';

export function ClientDriveTextEditorModal({ root, rootLabel, item, onClose }: { root: ClientDirectoryHandle | null; rootLabel: string; item: FileItem | null; onClose: () => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['files', 'client-drive', 'text', rootLabel, item?.path], queryFn: () => readClientText(root!, item!), enabled: Boolean(root && item) });
  const [content, setContent] = useState('');
  const [revision, setRevision] = useState('');
  const [original, setOriginal] = useState('');
  const [conflict, setConflict] = useState(false);
  useEffect(() => { if (query.data) { setContent(query.data.content); setOriginal(query.data.content); setRevision(query.data.revision); setConflict(false); } }, [query.data]);
  const mutation = useMutation({
    mutationFn: () => writeClientText(root!, item!, content, revision),
    onSuccess: async (result) => { setOriginal(content); setRevision(result.revision); setConflict(false); fileToast(fileTx('files.clientTextSaved', 'Đã lưu tệp trên Client Drive.', 'File saved to Client Drive.'), 'success'); await client.invalidateQueries({ queryKey: clientDriveQueryPrefix }); },
    onError: (error) => { if (error instanceof Error && error.name === 'ClientDriveConflict') setConflict(true); fileToast(error instanceof Error ? error.message : fileTx('files.textSaveFailed', 'Không thể lưu tệp.', 'Unable to save the file.')); },
  });
  if (!item) return null;
  const bytes = new Blob([content]).size;
  const modified = content !== original;
  return <div className="react-file-modal-backdrop" role="presentation"><section id="client-drive-text-editor-modal" className="react-text-editor-modal" role="dialog" aria-modal="true" aria-labelledby="client-drive-text-title"><header><div><p className="eyebrow">{fileTx('files.clientTextEditorKicker', 'TRÌNH SOẠN CLIENT DRIVE', 'CLIENT DRIVE TEXT EDITOR')}</p><h3 id="client-drive-text-title">{item.name}</h3><p className="muted">{item.path}</p></div><button className="icon-button" type="button" onClick={onClose} disabled={mutation.isPending} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header>{query.isPending ? <div className="react-file-modal-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.openingFile', 'Đang mở tệp…', 'Opening file…')}</strong></div> : null}{query.error ? <div className="notice"><AlertTriangle />{query.error instanceof Error ? query.error.message : fileTx('files.openFailed', 'Không thể mở tệp.', 'Unable to open the file.')}</div> : null}{query.data ? <><div className="react-text-editor-status"><span>{formatBytes(bytes)} / {formatBytes(clientTextLimit)}</span><span>{modified ? fileTx('files.unsavedChanges', 'Có thay đổi chưa lưu', 'Unsaved changes') : fileTx('files.syncedWithDevice', 'Đã đồng bộ với thiết bị', 'Synced with device')}</span></div>{conflict ? <div className="notice react-text-conflict"><AlertTriangle /><div><strong>{fileTx('files.changedElsewhere', 'Tệp đã thay đổi ở nơi khác.', 'The file changed elsewhere.')}</strong><p>{fileTx('files.reloadLatestBeforeContinue', 'Tải lại phiên bản mới trước khi tiếp tục.', 'Reload the latest version before continuing.')}</p></div><button className="button button-secondary button-small" type="button" onClick={() => void query.refetch()}><RefreshCw /> {fileTx('common.reload', 'Tải lại', 'Reload')}</button></div> : null}<textarea id="client-drive-text-content" value={content} onChange={(event) => setContent(event.target.value)} spellCheck={false} maxLength={clientTextLimit} /></> : null}<footer><button className="button button-secondary" type="button" onClick={onClose} disabled={mutation.isPending}>{fileTx('common.close', 'Đóng', 'Close')}</button><button id="client-drive-text-save" className="button button-primary" type="button" onClick={() => mutation.mutate()} disabled={!modified || mutation.isPending || conflict || bytes > clientTextLimit}><Save />{mutation.isPending ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : fileTx('files.saveChanges', 'Lưu thay đổi', 'Save changes')}</button></footer></section></div>;
}
