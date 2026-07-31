import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { fileTx } from '../../files-i18n';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { bytesFromMegabytes, fileRequestDefaults, megabytes, toApiExpiry } from '../private-drive-model';
import type { PrivateDriveFileRequestInput } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';

function toast(message: string, type: 'success' | 'error' = 'success'): void { window.RemoteeCommandBridge?.toast?.(message, type); }

export function FileRequestDialog({ initialPath, onClose }: { initialPath: string; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<PrivateDriveFileRequestInput>(() => fileRequestDefaults(initialPath));
  const update = <K extends keyof PrivateDriveFileRequestInput>(key: K, value: PrivateDriveFileRequestInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const mutation = useMutation({
    mutationFn: () => privateDriveApi.createFileRequest({ ...form, destinationPath: form.destinationPath.trim(), title: form.title.trim(), description: form.description.trim(), allowedExtensions: form.allowedExtensions.trim(), expiresAt: toApiExpiry(form.expiresAt), companyName: form.companyName.trim(), logoUrl: form.logoUrl.trim(), password: form.password }),
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: privateDriveKeys.requests() });
      try { await navigator.clipboard.writeText(new URL(result.path, location.origin).toString()); toast(fileTx('files.requestCreatedCopied', 'Đã tạo yêu cầu upload và sao chép link.', 'Upload request created and link copied.')); }
      catch { toast(fileTx('files.requestCreated', 'Đã tạo yêu cầu upload.', 'Upload request created.')); }
      onClose();
    },
    onError: (error) => toast(error instanceof Error ? error.message : fileTx('files.requestCreateFailed', 'Không thể tạo yêu cầu upload.', 'Unable to create the upload request.'), 'error'),
  });

  return <PrivateDriveDialog title={fileTx('files.createRequestTitle', 'Tạo yêu cầu upload', 'Create upload request')} summary={fileTx('files.createRequestSummary', 'Tạo portal nhận tệp trực tiếp vào Private Drive.', 'Create a portal that receives files directly into Private Drive.')} onClose={onClose} footer={<><button className="button button-secondary" type="button" onClick={onClose}>{fileTx('common.cancel', 'Huỷ', 'Cancel')}</button><button className="button button-primary" type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending || !form.destinationPath.trim() || !form.title.trim()}>{mutation.isPending ? fileTx('files.creatingRequest', 'Đang tạo…', 'Creating…') : fileTx('files.createRequest', 'Tạo yêu cầu', 'Create request')}</button></>}>
    <div className="private-drive-request-form">
      <label className="private-drive-field"><span>{fileTx('files.destinationFolder', 'Thư mục đích', 'Destination folder')}</span><input value={form.destinationPath} onChange={(event) => update('destinationPath', event.target.value)} maxLength={4096} placeholder="inbox/uploads" /></label>
      <label className="private-drive-field"><span>{fileTx('files.requestTitle', 'Tiêu đề yêu cầu', 'Request title')}</span><input value={form.title} onChange={(event) => update('title', event.target.value)} maxLength={120} placeholder={fileTx('files.requestTitleExample', 'Ví dụ: Gửi hồ sơ dự án', 'Example: Submit project documents')} /></label>
      <label className="private-drive-field"><span>{fileTx('files.description', 'Mô tả', 'Description')}</span><textarea value={form.description} onChange={(event) => update('description', event.target.value)} maxLength={2000} rows={3} /></label>
      <div className="private-drive-form-row"><label className="private-drive-field"><span>{fileTx('files.allowedExtensions', 'Phần mở rộng cho phép', 'Allowed extensions')}</span><input value={form.allowedExtensions} onChange={(event) => update('allowedExtensions', event.target.value)} maxLength={500} placeholder="pdf, docx, zip" /><small>{fileTx('files.blankAllowsAll', 'Để trống để cho phép mọi loại.', 'Leave blank to allow all types.')}</small></label><label className="private-drive-field"><span>{fileTx('files.maxFiles', 'Số tệp tối đa', 'Maximum files')}</span><input type="number" min={1} max={1000} value={form.maxFiles} onChange={(event) => update('maxFiles', Number(event.target.value) || 1)} /></label></div>
      <div className="private-drive-form-row"><label className="private-drive-field"><span>{fileTx('files.maxFileSizeMb', 'Dung lượng tối đa mỗi tệp (MB)', 'Maximum file size (MB)')}</span><input type="number" min={1} max={10240} value={megabytes(form.maxFileSize)} onChange={(event) => update('maxFileSize', bytesFromMegabytes(Number(event.target.value)))} /></label><label className="private-drive-field"><span>{fileTx('files.maxTotalSizeMb', 'Tổng dung lượng tối đa (MB)', 'Maximum total size (MB)')}</span><input type="number" min={1} max={102400} value={megabytes(form.maxTotalSize)} onChange={(event) => update('maxTotalSize', bytesFromMegabytes(Number(event.target.value)))} /></label></div>
      <div className="private-drive-form-row"><label className="private-drive-field"><span>{fileTx('files.expiration', 'Hết hạn', 'Expiration')}</span><input type="datetime-local" value={form.expiresAt} onChange={(event) => update('expiresAt', event.target.value)} /></label><label className="private-drive-field"><span>{fileTx('auth.password', 'Mật khẩu', 'Password')}</span><input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} minLength={4} maxLength={128} placeholder={fileTx('files.optional', 'Không bắt buộc', 'Optional')} /></label></div>
      <label className="private-drive-check"><input type="checkbox" checked={form.requireSender} onChange={(event) => update('requireSender', event.target.checked)} /><span>{fileTx('files.requireSenderInfo', 'Yêu cầu người gửi nhập tên và email', 'Require sender name and email')}</span></label>
      <section className="private-drive-branding"><h4>{fileTx('files.portalBranding', 'Thương hiệu portal', 'Portal branding')}</h4><div className="private-drive-form-row"><label className="private-drive-field"><span>{fileTx('files.brandName', 'Tên thương hiệu', 'Brand name')}</span><input value={form.companyName} onChange={(event) => update('companyName', event.target.value)} maxLength={100} /></label><label className="private-drive-field"><span>{fileTx('files.color', 'Màu', 'Color')}</span><input type="color" value={form.accent || '#3d6df2'} onChange={(event) => update('accent', event.target.value)} /></label></div><label className="private-drive-field"><span>{fileTx('files.logoUrl', 'URL logo', 'Logo URL')}</span><input type="url" value={form.logoUrl} onChange={(event) => update('logoUrl', event.target.value)} maxLength={500} placeholder="https://…" /></label></section>
      <div className="private-drive-request-preview"><Link2 /><div><strong>{form.title || fileTx('files.uploadRequest', 'Yêu cầu upload', 'Upload request')}</strong><small>{form.description || fileTx('files.uploadRequestPreview', 'Trang upload sẽ hiển thị mô tả tại đây.', 'The upload page will show its description here.')}</small></div></div>
    </div>
  </PrivateDriveDialog>;
}
