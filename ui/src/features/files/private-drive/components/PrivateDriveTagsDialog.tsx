import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Tags } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { normalizePrivateDriveTags } from '../private-drive-model';
import { PrivateDriveDialog } from './PrivateDriveDialog';

export function PrivateDriveTagsDialog({ item, onClose, refreshFiles }: {
  item: FileItem;
  onClose: () => void;
  refreshFiles: () => Promise<unknown>;
}) {
  const client = useQueryClient();
  const metadata = useQuery({ queryKey: privateDriveKeys.metadata(item.path), queryFn: () => privateDriveApi.metadata(item.path) });
  const [value, setValue] = useState('');
  useEffect(() => { if (metadata.data) setValue(metadata.data.tags.join(', ')); }, [metadata.data]);

  const save = useMutation({
    mutationFn: () => privateDriveApi.updateTags(item.path, normalizePrivateDriveTags(value)),
    onSuccess: async () => {
      window.RemoteeCommandBridge?.toast?.(fileTx('files.tagsUpdated', 'Đã cập nhật thẻ.', 'Tags updated.'), 'success');
      await Promise.all([
        client.invalidateQueries({ queryKey: privateDriveKeys.root }),
        client.invalidateQueries({ queryKey: ['files'] }),
      ]);
      await refreshFiles();
      onClose();
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : fileTx('files.tagsUpdateFailed', 'Không thể cập nhật thẻ.', 'Unable to update tags.'), 'error'),
  });

  return <PrivateDriveDialog title={fileTx('files.editTags', 'Gắn thẻ', 'Edit tags')} summary={item.path} onClose={onClose} footer={<>
    <button type="button" className="button button-secondary" onClick={onClose}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button>
    <button type="button" className="button button-primary" onClick={() => save.mutate()} disabled={save.isPending || metadata.isPending}>{save.isPending ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : fileTx('files.saveTags', 'Lưu thẻ', 'Save tags')}</button>
  </>}>
    {metadata.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.loadingTags', 'Đang đọc thẻ…', 'Loading tags…')}</strong></div> : <label className="private-drive-field"><span><Tags /> {fileTx('files.tags', 'Thẻ', 'Tags')}</span><input value={value} onChange={(event) => setValue(event.target.value)} maxLength={840} placeholder={fileTx('files.tagsExample', 'Ví dụ: dự án, quan trọng, khách-hàng', 'Example: project, important, customer')} autoFocus /><small>{fileTx('files.tagsHelp', 'Phân tách thẻ bằng dấu phẩy. Tối đa 20 thẻ, mỗi thẻ 40 ký tự.', 'Separate tags with commas. Up to 20 tags, 40 characters each.')}</small></label>}
  </PrivateDriveDialog>;
}
