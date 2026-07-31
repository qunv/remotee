import { Copy, Hash, X } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';

export function PrivateDriveChecksumDialog({ item, checksum, loading, onClose, onCopy }: { item: FileItem | null; checksum: string; loading: boolean; onClose: () => void; onCopy: () => void }) {
  if (!item) return null;
  return <div className="modal-backdrop react-modal-backdrop"><section className="modal-card private-drive-small-dialog" role="dialog" aria-modal="true" aria-labelledby="private-drive-checksum-title"><header className="modal-heading"><div><p className="eyebrow">SHA-256</p><h3 id="private-drive-checksum-title">{fileTx('files.checksumTitle', 'Checksum “{{name}}”', 'Checksum “{{name}}”', { name: item.name })}</h3></div><button className="icon-button" type="button" onClick={onClose} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header><div className="private-drive-checksum"><Hash /><code>{loading ? fileTx('files.calculatingChecksum', 'Đang tính checksum…', 'Calculating checksum…') : checksum || '–'}</code></div><footer className="modal-actions"><button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.close', 'Đóng', 'Close')}</button><button className="button button-primary" type="button" onClick={onCopy} disabled={!checksum || loading}><Copy /> {fileTx('common.copy', 'Sao chép', 'Copy')}</button></footer></section></div>;
}
