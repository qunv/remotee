import { useQuery } from '@tanstack/react-query';
import { CheckCheck, Copy, LoaderCircle } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { PrivateDriveDialog } from './PrivateDriveDialog';

export function PrivateDriveChecksumDialog({ item, onClose }: { item: FileItem; onClose: () => void }) {
  const checksum = useQuery({ queryKey: privateDriveKeys.checksum(item.path), queryFn: () => privateDriveApi.checksum(item.path) });

  return <PrivateDriveDialog title={fileTx('files.checksumSha256', 'Checksum SHA-256', 'SHA-256 checksum')} summary={item.path} onClose={onClose}>
    {checksum.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.calculatingChecksum', 'Đang tính checksum…', 'Calculating checksum…')}</strong></div> : null}
    {checksum.error ? <div className="private-drive-empty"><strong>{fileTx('files.checksumFailed', 'Không thể tính checksum', 'Unable to calculate checksum')}</strong><p>{checksum.error instanceof Error ? checksum.error.message : fileTx('api.requestFailed', 'Yêu cầu không thành công.', 'The request failed.')}</p></div> : null}
    {checksum.data ? <div className="private-drive-checksum"><CheckCheck /><div><span>{checksum.data.algorithm}</span><code>{checksum.data.checksum}</code></div><button className="button button-secondary" type="button" onClick={() => void navigator.clipboard.writeText(checksum.data.checksum)}><Copy /> {fileTx('common.copy', 'Sao chép', 'Copy')}</button></div> : null}
  </PrivateDriveDialog>;
}
