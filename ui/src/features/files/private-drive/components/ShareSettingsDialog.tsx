import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LoaderCircle, QrCode } from 'lucide-react';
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
      window.RemoteeCommandBridge?.toast?.('Đã cập nhật tuỳ chọn link.', 'success');
      onClose();
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể cập nhật link.', 'error'),
  });
  const validPassword = !form.password || form.password.length >= 4;

  return <PrivateDriveDialog title="Tuỳ chỉnh link chia sẻ" summary={`Token ${token}`} onClose={onClose} footer={<><button className="button button-secondary" type="button" onClick={() => window.open(privateDriveApi.shareQrUrl(token), '_blank', 'noopener')}><QrCode /> QR code</button><button className="button button-secondary" type="button" onClick={onClose}>Huỷ</button><button className="button button-primary" type="button" onClick={() => save.mutate()} disabled={save.isPending || query.isPending || !validPassword}>{save.isPending ? 'Đang lưu…' : 'Lưu tuỳ chọn'}</button></>}>
    {query.isPending ? <div className="private-drive-loading"><LoaderCircle className="is-spinning" /><strong>Đang tải tuỳ chọn…</strong></div> : null}
    {query.error ? <div className="private-drive-empty"><strong>Không thể tải tuỳ chọn</strong><p>{query.error instanceof Error ? query.error.message : 'Yêu cầu không thành công.'}</p></div> : null}
    {query.data ? <div className="private-drive-share-settings-grid">
      <section><h4>Quyền truy cập</h4><label className="private-drive-field"><span>Giới hạn lượt tải</span><input type="number" min={0} max={100000} value={form.maxDownloads} onChange={(event) => update('maxDownloads', Number(event.target.value) || 0)} /><small>0 là không giới hạn.</small></label><label className="private-drive-field"><span>Mật khẩu mới</span><input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} minLength={4} maxLength={128} placeholder={form.passwordProtected ? 'Để trống để giữ mật khẩu hiện tại' : 'Không bắt buộc'} /></label>{form.passwordProtected ? <label className="private-drive-check"><input type="checkbox" checked={form.passwordProtected} onChange={(event) => update('passwordProtected', event.target.checked)} /><span>Giữ bảo vệ mật khẩu hiện tại</span></label> : null}<label className="private-drive-check"><input type="checkbox" checked={form.allowUpload} onChange={(event) => update('allowUpload', event.target.checked)} /><span>Cho phép người nhận upload</span></label><label className="private-drive-check"><input type="checkbox" checked={form.uploadOnly} onChange={(event) => update('uploadOnly', event.target.checked)} /><span>Upload-only, không hiển thị nội dung thư mục</span></label></section>
      <section><h4>Trang chia sẻ</h4><label className="private-drive-field"><span>Tiêu đề</span><input value={form.title} onChange={(event) => update('title', event.target.value)} maxLength={120} /></label><label className="private-drive-field"><span>Lời nhắn</span><textarea value={form.message} onChange={(event) => update('message', event.target.value)} maxLength={1000} rows={4} /></label><div className="private-drive-form-row"><label className="private-drive-field"><span>Tên thương hiệu</span><input value={form.companyName} onChange={(event) => update('companyName', event.target.value)} maxLength={100} /></label><label className="private-drive-field"><span>Màu</span><input type="color" value={form.accent || '#3d6df2'} onChange={(event) => update('accent', event.target.value)} /></label></div><label className="private-drive-field"><span>URL logo</span><input type="url" value={form.logoUrl} onChange={(event) => update('logoUrl', event.target.value)} maxLength={500} placeholder="https://…" /></label><a className="private-drive-share-preview" href={`/share/${token}`} target="_blank" rel="noopener"><ExternalLink /> Xem trang chia sẻ</a></section>
    </div> : null}
  </PrivateDriveDialog>;
}
