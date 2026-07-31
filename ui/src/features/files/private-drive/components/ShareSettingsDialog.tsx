import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LoaderCircle, QrCode } from 'lucide-react';
import { fileTx } from '../../files-i18n';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import type { PrivateDriveShareOptionsInput } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';

const emptyOptions: PrivateDriveShareOptionsInput = {
  token: '', maxDownloads: 0, allowUpload: false, uploadOnly: false,
  passwordProtected: false, password: '', title: '', message: '', accent: '#3d6df2', companyName: '', logoUrl: '',
};

export function ShareSettingsDialog({ token, onClose }: { token: string; onClose: () => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: privateDriveKeys.shareOptions(token), queryFn: () => privateDriveApi.shareOptions(token) });
  const [form, setForm] = useState<PrivateDriveShareOptionsInput>({ ...emptyOptions, token });
  useEffect(() => { if (query.data) setForm({ ...query.data, token, password: '' }); }, [query.data, token]);
  const update = <K extends keyof PrivateDriveShareOptionsInput>(key: K, value: PrivateDriveShareOptionsInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () => privateDriveApi.saveShareOptions({ ...form, allowUpload: form.allowUpload || form.uploadOnly, passwordProtected: form.passwordProtected || Boolean(form.password) }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: privateDriveKeys.shareOptions(token) });
      window.RemoteeCommandBridge?.toast?.(fileTx('files.shareOptionsUpdated', 'Đã cập nhật tuỳ chọn link.', 'Share link options updated.'), 'success');
      onClose();
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : fileTx('files.shareOptionsUpdateFailed', 'Không thể cập nhật link.', 'Unable to update the share link.'), 'error'),
  });
  const validPassword = !form.password || form.password.length >= 4;

  return <PrivateDriveDialog title={fileTx('files.customizeShareLink', 'Tuỳ chỉnh link chia sẻ', 'Customize share link')} summary={`Token ${token}`} onClose={onClose} footer={<><button className="button button-secondary" type="button" onClick={() => window.open(privateDriveApi.shareQrUrl(token), '_blank', 'noopener')}><QrCode /> QR code</button><button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button><button className="button button-primary" type="button" onClick={() => save.mutate()} disabled={save.isPending || query.isPending || !validPassword}>{save.isPending ? fileTx('common.saving', 'Đang lưu…', 'Saving…') : fileTx('files.saveOptions', 'Lưu tuỳ chọn', 'Save options')}</button></>}>
    {query.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>{fileTx('files.loadingOptions', 'Đang tải tuỳ chọn…', 'Loading options…')}</strong></div> : null}
    {query.error ? <div className="private-drive-empty"><strong>{fileTx('files.optionsLoadFailed', 'Không thể tải tuỳ chọn', 'Unable to load options')}</strong><p>{query.error instanceof Error ? query.error.message : fileTx('api.requestFailed', 'Yêu cầu không thành công.', 'The request failed.')}</p></div> : null}
    {query.data ? <div className="private-drive-share-settings-grid">
      <section><h4>{fileTx('files.accessPermissions', 'Quyền truy cập', 'Access permissions')}</h4><label className="private-drive-field"><span>{fileTx('files.downloadLimit', 'Giới hạn lượt tải', 'Download limit')}</span><input type="number" min={0} max={100000} value={form.maxDownloads} onChange={(event) => update('maxDownloads', Number(event.target.value) || 0)} /><small>{fileTx('files.zeroUnlimited', '0 là không giới hạn.', '0 means unlimited.')}</small></label><label className="private-drive-field"><span>{fileTx('files.newPassword', 'Mật khẩu mới', 'New password')}</span><input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} minLength={4} maxLength={128} placeholder={form.passwordProtected ? fileTx('files.keepCurrentPassword', 'Để trống để giữ mật khẩu hiện tại', 'Leave blank to keep the current password') : fileTx('files.optional', 'Không bắt buộc', 'Optional')} /></label>{form.passwordProtected ? <label className="private-drive-check"><input type="checkbox" checked={form.passwordProtected} onChange={(event) => update('passwordProtected', event.target.checked)} /><span>{fileTx('files.keepPasswordProtection', 'Giữ bảo vệ mật khẩu hiện tại', 'Keep current password protection')}</span></label> : null}<label className="private-drive-check"><input type="checkbox" checked={form.allowUpload} onChange={(event) => update('allowUpload', event.target.checked)} /><span>{fileTx('files.allowRecipientUpload', 'Cho phép người nhận upload', 'Allow recipient uploads')}</span></label><label className="private-drive-check"><input type="checkbox" checked={form.uploadOnly} onChange={(event) => update('uploadOnly', event.target.checked)} /><span>{fileTx('files.uploadOnly', 'Chỉ upload, không hiển thị nội dung thư mục', 'Upload only; hide folder contents')}</span></label></section>
      <section><h4>{fileTx('files.sharePage', 'Trang chia sẻ', 'Share page')}</h4><label className="private-drive-field"><span>{fileTx('files.title', 'Tiêu đề', 'Title')}</span><input value={form.title} onChange={(event) => update('title', event.target.value)} maxLength={120} /></label><label className="private-drive-field"><span>{fileTx('files.message', 'Lời nhắn', 'Message')}</span><textarea value={form.message} onChange={(event) => update('message', event.target.value)} maxLength={1000} rows={4} /></label><div className="private-drive-form-row"><label className="private-drive-field"><span>{fileTx('files.brandName', 'Tên thương hiệu', 'Brand name')}</span><input value={form.companyName} onChange={(event) => update('companyName', event.target.value)} maxLength={100} /></label><label className="private-drive-field"><span>{fileTx('files.color', 'Màu', 'Color')}</span><input type="color" value={form.accent || '#3d6df2'} onChange={(event) => update('accent', event.target.value)} /></label></div><label className="private-drive-field"><span>{fileTx('files.logoUrl', 'URL logo', 'Logo URL')}</span><input type="url" value={form.logoUrl} onChange={(event) => update('logoUrl', event.target.value)} maxLength={500} placeholder="https://…" /></label><a className="private-drive-share-preview" href={`/share/${token}`} target="_blank" rel="noopener"><ExternalLink /> {fileTx('files.viewSharePage', 'Xem trang chia sẻ', 'View share page')}</a></section>
    </div> : null}
  </PrivateDriveDialog>;
}
