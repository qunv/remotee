import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronUp, Folder, FolderOpen, LoaderCircle } from 'lucide-react';
import { privateDriveApi, privateDriveKeys } from '../private-drive-api';
import { bytesFromMegabytes, fileRequestDefaults, megabytes, toApiExpiry } from '../private-drive-model';
import type { PrivateDriveFileRequestInput } from '../private-drive-types';
import { PrivateDriveDialog } from './PrivateDriveDialog';

export function FileRequestDialog({ initialPath, onClose }: { initialPath: string; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<PrivateDriveFileRequestInput>(() => fileRequestDefaults(initialPath));
  const [pickerPath, setPickerPath] = useState(initialPath);
  const directories = useQuery({ queryKey: privateDriveKeys.directories(pickerPath), queryFn: () => privateDriveApi.directories(pickerPath) });
  const update = <K extends keyof PrivateDriveFileRequestInput>(key: K, value: PrivateDriveFileRequestInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const create = useMutation({
    mutationFn: () => privateDriveApi.createFileRequest({ ...form, expiresAt: toApiExpiry(form.expiresAt) }),
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: privateDriveKeys.requests() });
      await navigator.clipboard.writeText(new URL(result.path, location.origin).toString()).catch(() => undefined);
      window.RemoteeCommandBridge?.toast?.('Đã tạo và sao chép link File Request.', 'success');
      onClose();
    },
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể tạo File Request.', 'error'),
  });
  const valid = form.title.trim().length > 0 && form.destinationPath.length <= 1024 && (!form.password || form.password.length >= 4);

  return <PrivateDriveDialog className="react-file-request-dialog" title="Tạo File Request" summary="Người nhận chỉ có quyền upload vào thư mục đã chọn." onClose={onClose} footer={<><button className="button button-secondary" type="button" onClick={onClose}>Huỷ</button><button className="button button-primary" type="button" onClick={() => create.mutate()} disabled={!valid || create.isPending}>{create.isPending ? 'Đang tạo…' : 'Tạo link File Request'}</button></>}>
    <div className="private-drive-request-form-grid">
      <section className="private-drive-request-fields">
        <label className="private-drive-field"><span>Tiêu đề *</span><input value={form.title} onChange={(event) => update('title', event.target.value)} maxLength={120} placeholder="Ví dụ: Gửi tài liệu nghiệm thu" autoFocus /></label>
        <label className="private-drive-field"><span>Mô tả</span><textarea value={form.description} onChange={(event) => update('description', event.target.value)} maxLength={2000} rows={4} placeholder="Hướng dẫn ngắn cho người gửi" /></label>
        <label className="private-drive-field"><span>Thư mục nhận file</span><input value={form.destinationPath} readOnly /><small>Chọn thư mục ở bảng bên cạnh.</small></label>
        <div className="private-drive-form-row"><label className="private-drive-field"><span>Định dạng cho phép</span><input value={form.allowedExtensions} onChange={(event) => update('allowedExtensions', event.target.value)} maxLength={1000} placeholder="pdf, docx, xlsx" /></label><label className="private-drive-field"><span>Số file tối đa</span><input type="number" min={1} max={1000} value={form.maxFiles} onChange={(event) => update('maxFiles', Number(event.target.value) || 0)} /></label></div>
        <div className="private-drive-form-row"><label className="private-drive-field"><span>Mỗi file tối đa (MB)</span><input type="number" min={1} value={megabytes(form.maxFileSize)} onChange={(event) => update('maxFileSize', bytesFromMegabytes(Number(event.target.value)))} /></label><label className="private-drive-field"><span>Tổng dung lượng (MB)</span><input type="number" min={1} value={megabytes(form.maxTotalSize)} onChange={(event) => update('maxTotalSize', bytesFromMegabytes(Number(event.target.value)))} /></label></div>
        <div className="private-drive-form-row"><label className="private-drive-field"><span>Hết hạn</span><input type="datetime-local" value={form.expiresAt} onChange={(event) => update('expiresAt', event.target.value)} /></label><label className="private-drive-field"><span>Mật khẩu</span><input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} minLength={4} maxLength={128} placeholder="Không bắt buộc" /></label></div>
        <label className="private-drive-check"><input type="checkbox" checked={form.requireSender} onChange={(event) => update('requireSender', event.target.checked)} /><span>Yêu cầu người gửi nhập họ tên và email</span></label>
        <details className="private-drive-brand-options"><summary>Tuỳ chỉnh thương hiệu</summary><div className="private-drive-form-row"><label className="private-drive-field"><span>Tên thương hiệu</span><input value={form.companyName} onChange={(event) => update('companyName', event.target.value)} maxLength={100} /></label><label className="private-drive-field"><span>Màu</span><input type="color" value={form.accent || '#3d6df2'} onChange={(event) => update('accent', event.target.value)} /></label></div><label className="private-drive-field"><span>URL logo</span><input type="url" value={form.logoUrl} onChange={(event) => update('logoUrl', event.target.value)} maxLength={500} placeholder="https://…" /></label></details>
      </section>
      <aside className="private-drive-folder-picker"><header><div><FolderOpen /><span><strong>Chọn thư mục</strong><small>{pickerPath || 'Thư mục gốc'}</small></span></div><button className="button button-secondary button-small" type="button" onClick={() => update('destinationPath', pickerPath)}>Chọn thư mục này</button></header><div className="private-drive-folder-actions"><button type="button" onClick={() => setPickerPath('')} disabled={!pickerPath}>Gốc</button><button type="button" onClick={() => setPickerPath(directories.data?.parentPath ?? '')} disabled={!pickerPath}><ChevronUp /> Thư mục cha</button></div>{directories.isPending ? <div className="private-drive-loading is-compact"><LoaderCircle className="is-spinning" /></div> : directories.data?.items.length ? <div className="private-drive-folder-list">{directories.data.items.map((item) => <button type="button" onClick={() => setPickerPath(item.path)} key={item.path}><Folder /><span><strong>{item.name}</strong><small>{item.path}</small></span></button>)}</div> : <div className="private-drive-empty is-compact"><FolderOpen /><strong>Không có thư mục con</strong></div>}</aside>
    </div>
  </PrivateDriveDialog>;
}
