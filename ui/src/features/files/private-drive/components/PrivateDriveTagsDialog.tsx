import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Tags } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { normalizePrivateDriveTags } from '../private-drive-model';
import { PrivateDriveDialog } from './PrivateDriveDialog';

export function PrivateDriveTagsDialog({ item, onClose, refreshFiles }: { item: FileItem; onClose: () => void; refreshFiles: () => Promise<unknown> }) {
  const client = useQueryClient();
  const metadata = useQuery({ queryKey: privateDriveKeys.metadata(item.path), queryFn: () => privateDriveApi.metadata(item.path) });
  const [value, setValue] = useState('');
  useEffect(() => { if (metadata.data) setValue(metadata.data.tags.join(', ')); }, [metadata.data]);
  const save = useMutation({
    mutationFn: () => privateDriveApi.updateTags(item.path, normalizePrivateDriveTags(value)),
    onSuccess: async () => {
      window.RemoteeCommandBridge?.toast?.('Đã cập nhật tag.', 'success');
      await Promise.all([client.invalidateQueries({ queryKey: privateDriveKeys.root }), client.invalidateQueries({ queryKey: ['files'] })]);
      await refreshFiles();
      onClose();
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật tag.', 'error'),
  });
  return <PrivateDriveDialog title="Gắn tag" summary={item.path} onClose={onClose} footer={<><button type="button" className="button button-secondary" onClick={onClose}>Huỷ</button><button type="button" className="button button-primary" onClick={() => save.mutate()} disabled={save.isPending || metadata.isPending}>{save.isPending ? 'Đang lưu…' : 'Lưu tag'}</button></>}>
    {metadata.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang đọc tag…</strong></div> : <label className="private-drive-field"><span><Tags /> Tags</span><input value={value} onChange={(event) => setValue(event.target.value)} maxLength={840} placeholder="Ví dụ: dự án, quan trọng, khách-hàng" autoFocus /><small>Phân tách tag bằng dấu phẩy. Tối đa 20 tag, mỗi tag 40 ký tự.</small></label>}
  </PrivateDriveDialog>;
}
