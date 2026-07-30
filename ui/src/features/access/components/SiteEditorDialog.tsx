import { useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import type { ManagedSite, SiteEditorInput } from '../access-api';
import { AccessDialogFrame } from './AccessDialogFrame';

export function SiteEditorDialog({ open, site, busy, onClose, onSave }: {
  open: boolean;
  site: ManagedSite | null;
  busy: boolean;
  onClose: () => void;
  onSave: (id: number | null, input: SiteEditorInput) => Promise<boolean>;
}) {
  const editing = Boolean(site);
  const [siteKey, setSiteKey] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [url, setUrl] = useState('');
  const [active, setActive] = useState(true);
  useEffect(() => {
    if (!open) return;
    setSiteKey(site?.siteKey ?? ''); setDisplayName(site?.displayName ?? ''); setUrl(site?.url ?? ''); setActive(site?.active ?? true);
  }, [open, site]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input: SiteEditorInput = { displayName: displayName.trim(), url: url.trim(), active };
    if (!editing) input.siteKey = siteKey.trim();
    if (await onSave(site?.id ?? null, input)) onClose();
  };
  return (
    <AccessDialogFrame open={open} titleId="react-site-editor-title" title={editing ? `Chỉnh sửa ${site?.siteKey}` : 'Thêm site'} eyebrow="SITE DIRECTORY" description="Site key là định danh scope và không thể đổi sau khi tạo." busy={busy} onClose={onClose}>
      <form id="react-site-form" className="react-access-form" onSubmit={(event) => void submit(event)}>
        <div className="react-access-form-grid"><label>Mã site<input id="site-key" required minLength={2} maxLength={64} pattern="[a-z0-9][a-z0-9-]+" value={siteKey} onChange={(event) => setSiteKey(event.target.value)} disabled={editing} autoFocus={!editing} placeholder="monitoring" /></label><label>Tên hiển thị<input id="site-display-name" required maxLength={100} value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoFocus={editing} /></label></div>
        <label>Địa chỉ site (tuỳ chọn)<input id="site-url" type="url" maxLength={255} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" /></label>
        <label className="react-access-checkbox"><input id="site-active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> <span>Site đang hoạt động</span></label>
        <footer><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Huỷ</button><button id="save-site-button" className="button button-primary" type="submit" disabled={busy || !displayName.trim() || (!editing && !siteKey.trim())}><Save /> {busy ? 'Đang lưu…' : 'Lưu site'}</button></footer>
      </form>
    </AccessDialogFrame>
  );
}
