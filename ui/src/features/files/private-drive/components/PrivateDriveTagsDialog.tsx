import { useEffect, useState } from 'react';
import { Tags, X } from 'lucide-react';
import type { FileItem } from '../../files-api';
import { fileTx } from '../../files-i18n';
import { normalizePrivateDriveTags } from '../private-drive-model';

export function PrivateDriveTagsDialog({ item, initialTags, saving, onClose, onSave }: { item: FileItem | null; initialTags: string[]; saving: boolean; onClose: () => void; onSave: (tags: string[]) => void }) {
  const [value, setValue] = useState('');
  useEffect(() => setValue(initialTags.join(', ')), [initialTags, item]);
  if (!item) return null;
  return <div className="modal-backdrop react-modal-backdrop"><section className="modal-card private-drive-small-dialog" role="dialog" aria-modal="true" aria-labelledby="private-drive-tags-title"><header className="modal-heading"><div><p className="eyebrow">{fileTx('files.tagsKicker', 'PHÂN LOẠI', 'ORGANIZE')}</p><h3 id="private-drive-tags-title">{fileTx('files.tagsTitle', 'Thẻ cho “{{name}}”', 'Tags for “{{name}}”', { name: item.name })}</h3></div><button className="icon-button" type="button" onClick={onClose} aria-label={fileTx('common.close', 'Đóng', 'Close')}><X /></button></header><label>{fileTx('files.tagsCommaSeparated', 'Các thẻ, phân cách bằng dấu phẩy', 'Tags, separated by commas')}<div className="private-drive-tags-input"><Tags /><input value={value} onChange={(event) => setValue(event.target.value)} placeholder={fileTx('files.tagsExample', 'Ví dụ: hợp đồng, quan trọng', 'Example: contract, important')} autoFocus /></div></label><p className="field-help">{fileTx('files.tagsHelp', 'Tối đa 20 thẻ cho mỗi mục.', 'Up to 20 tags per item.')}</p><footer className="modal-actions"><button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button><button className="button button-primary" type="button" onClick={() => onSave(normalizePrivateDriveTags(value))} disabled={saving}>{saving ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : fileTx('files.saveTags', 'Lưu thẻ', 'Save tags')}</button></footer></section></div>;
}
