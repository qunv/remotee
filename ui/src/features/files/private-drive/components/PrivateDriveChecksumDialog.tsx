import { useQuery } from '@tanstack/react-query';
import { CheckCheck, Copy, LoaderCircle } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { PrivateDriveDialog } from './PrivateDriveDialog';

export function PrivateDriveChecksumDialog({ item, onClose }: { item: FileItem; onClose: () => void }) {
  const checksum = useQuery({ queryKey: privateDriveKeys.checksum(item.path), queryFn: () => privateDriveApi.checksum(item.path) });
  return <PrivateDriveDialog title="Checksum SHA-256" summary={item.path} onClose={onClose}>
    {checksum.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang tính checksum…</strong></div> : null}
    {checksum.error ? <div className="private-drive-empty"><strong>Không thể tính checksum</strong><p>{checksum.error instanceof Error ? checksum.error.message : 'Yêu cầu không thành công.'}</p></div> : null}
    {checksum.data ? <div className="private-drive-checksum"><CheckCheck /><div><span>{checksum.data.algorithm}</span><code>{checksum.data.checksum}</code></div><button className="button button-secondary" type="button" onClick={() => void navigator.clipboard.writeText(checksum.data.checksum)}><Copy /> Sao chép</button></div> : null}
  </PrivateDriveDialog>;
}
