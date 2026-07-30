import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, Link2, LoaderCircle, QrCode, Settings2, Share2 } from 'lucide-react';
import { chatApi } from '../../../chat/chat-api';
import { ChatAvatar } from '../../../chat/components/ChatAvatar';
import { FileWorkspaceDialog } from '../../components/FileWorkspaceDialog';
import { FileIcon } from '../../components/FileIcon';
import type { FileItem } from '../../files-api';
import { privateDriveApi } from '../../private-drive/private-drive-api';
import { fileSharingApi, fileShareUrl } from '../sharing-api';
import { defaultShareOptions, hasCustomShareOptions } from '../sharing-model';
import type { CreateFileShareResponse, FileShareAccessScope } from '../sharing-types';

interface ResultState {
  share: CreateFileShareResponse;
  optionsWarning: string;
}

function toast(message: string, type: 'success' | 'warning' | 'error' = 'success'): void {
  window.RemoteeCommandBridge?.toast?.(message, type);
}

export function CreateShareDialog({ item, currentUserId, onClose, onCreated, onRevoke, onSettings }: {
  item: FileItem;
  currentUserId: number;
  onClose: () => void;
  onCreated: () => Promise<void>;
  onRevoke: (token: string, path: string) => Promise<boolean>;
  onSettings: (token: string) => void;
}) {
  const [accessScope, setAccessScope] = useState<FileShareAccessScope>('public');
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [recipientUserIds, setRecipientUserIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState(() => defaultShareOptions(item));
  const [result, setResult] = useState<ResultState | null>(null);
  const usersQuery = useQuery({ queryKey: ['chat', 'users'], queryFn: chatApi.users, enabled: accessScope === 'users', staleTime: 30_000 });
  const users = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (usersQuery.data?.users ?? []).filter((user) => user.id !== currentUserId && (!needle || `${user.displayName} ${user.username}`.toLocaleLowerCase().includes(needle)));
  }, [currentUserId, search, usersQuery.data]);

  const create = useMutation({
    mutationFn: async () => {
      const share = await fileSharingApi.create({ path: item.path, expiresInHours, accessScope, recipientUserIds });
      let optionsWarning = '';
      if (hasCustomShareOptions(options)) {
        try {
          await privateDriveApi.saveShareOptions({
            ...options,
            token: share.token,
            allowUpload: item.directory && (options.allowUpload || options.uploadOnly),
            uploadOnly: item.directory && options.uploadOnly,
            passwordProtected: Boolean(options.password),
          });
        } catch (error) {
          optionsWarning = error instanceof Error ? error.message : 'Không thể lưu tuỳ chọn nâng cao.';
        }
      }
      return { share, optionsWarning };
    },
    onSuccess: async (created) => {
      setResult(created);
      await onCreated();
      toast(created.optionsWarning ? 'Link đã tạo, nhưng một số tuỳ chọn nâng cao chưa được lưu.' : created.share.accessScope === 'users' ? 'Đã tạo link riêng tư.' : 'Đã tạo link công khai.', created.optionsWarning ? 'warning' : 'success');
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'Không thể tạo link chia sẻ.', 'error'),
  });

  const updateOption = <K extends keyof typeof options>(key: K, value: (typeof options)[K]) => setOptions((current) => ({ ...current, [key]: value }));
  const validPassword = !options.password || options.password.length >= 4;
  const valid = (accessScope === 'public' || recipientUserIds.length > 0) && validPassword;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && !create.isPending) create.mutate();
  };
  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(fileShareUrl(result.share.sharePath));
      toast('Đã sao chép link chia sẻ.');
    } catch {
      toast('Không thể sao chép link chia sẻ.', 'error');
    }
  };
  const revoke = async () => {
    if (!result) return;
    if (await onRevoke(result.share.token, item.path)) setResult(null);
  };
  const reset = () => {
    setAccessScope('public');
    setExpiresInHours(168);
    setRecipientUserIds([]);
    setSearch('');
    setOptions(defaultShareOptions(item));
    setResult(null);
  };

  const footer = result ? <><button className="button button-secondary" type="button" onClick={onClose}>Đóng</button><button className="button button-primary" type="button" onClick={reset}>Tạo link mới</button></> : <><button className="button button-secondary" type="button" onClick={onClose}>Huỷ</button><button className="button button-primary" type="submit" form="react-create-share-form" disabled={!valid || create.isPending}>{create.isPending ? 'Đang tạo…' : accessScope === 'users' ? 'Tạo link riêng tư' : 'Tạo link công khai'}</button></>;

  return <FileWorkspaceDialog title="Tạo link chia sẻ" summary="Cấp quyền truy cập có thời hạn và có thể thu hồi bất cứ lúc nào." eyebrow="SHARED ACCESS" className="react-create-share-dialog" onClose={onClose} footer={footer}>
    {result ? <div className="react-share-result">
      <div className="react-share-result-icon"><Link2 /></div>
      <div><span className={`state-pill ${result.share.accessScope === 'users' ? 'file-share-private' : 'file-share-public'}`}>{result.share.accessScope === 'users' ? 'Riêng tư' : 'Công khai'}</span><h4>Link đã sẵn sàng</h4><p>{result.share.accessScope === 'users' ? `${result.share.recipientCount || recipientUserIds.length} người nhận${result.share.recipientNames ? `: ${result.share.recipientNames}` : ''}` : 'Bất kỳ ai có link đều có thể truy cập.'}</p></div>
      <label className="private-drive-field react-share-url"><span>Link chia sẻ</span><input value={fileShareUrl(result.share.sharePath)} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      {result.optionsWarning ? <div className="notice warning"><strong>Link đã được tạo</strong><p>{result.optionsWarning}</p></div> : null}
      <div className="react-share-result-actions"><a className="button button-primary" href={result.share.sharePath} target="_blank" rel="noopener"><ExternalLink /> Mở thử link</a><button className="button button-secondary" type="button" onClick={() => void copy()}><Copy /> Sao chép</button><button className="button button-secondary" type="button" onClick={() => window.open(privateDriveApi.shareQrUrl(result.share.token), '_blank', 'noopener')}><QrCode /> QR code</button><button className="button button-secondary" type="button" onClick={() => onSettings(result.share.token)}><Settings2 /> Tuỳ chỉnh</button><button className="button button-danger" type="button" onClick={() => void revoke()}>Thu hồi</button></div>
    </div> : <form id="react-create-share-form" className="react-create-share-form" onSubmit={submit}>
      <div className="react-share-target"><FileIcon item={item} large /><span><small>Nội dung đang chia sẻ</small><strong>{item.name}</strong><em>{item.path}</em></span></div>
      <label className="private-drive-field"><span>Ai có thể truy cập</span><select value={accessScope} onChange={(event) => setAccessScope(event.target.value as FileShareAccessScope)}><option value="public">Bất kỳ ai nhận được link</option><option value="users">Chỉ tài khoản được chỉ định</option></select><small>{accessScope === 'users' ? 'Người nhận phải đăng nhập đúng tài khoản để mở link.' : 'Link công khai hoạt động đến khi hết hạn hoặc bị thu hồi.'}</small></label>
      {accessScope === 'users' ? <section className="react-share-recipients"><header><div><strong>Chọn người nhận</strong><small>{recipientUserIds.length} tài khoản đã chọn</small></div></header><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên hoặc tài khoản…" aria-label="Tìm người nhận" />{usersQuery.isPending ? <div className="private-drive-loading is-compact"><LoaderCircle className="is-spinning" /></div> : usersQuery.error ? <div className="notice">{usersQuery.error instanceof Error ? usersQuery.error.message : 'Không thể tải người dùng.'}</div> : <div className="react-share-user-list">{users.map((user) => <label key={user.id}><input type="checkbox" checked={recipientUserIds.includes(user.id)} onChange={(event) => setRecipientUserIds((current) => event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id))} /><ChatAvatar name={user.displayName} /><span><strong>{user.displayName}</strong><small>@{user.username}</small></span></label>)}{!users.length ? <div className="react-files-empty is-compact"><strong>Không có tài khoản phù hợp</strong></div> : null}</div>}</section> : null}
      <label className="private-drive-field"><span>Link hết hạn sau</span><select value={expiresInHours} onChange={(event) => setExpiresInHours(Number(event.target.value))}><option value={24}>24 giờ</option><option value={168}>7 ngày</option><option value={720}>30 ngày</option></select></label>
      <details className="private-drive-brand-options react-share-advanced"><summary><Share2 /> Tuỳ chọn nâng cao</summary><div className="private-drive-form-row"><label className="private-drive-field"><span>Giới hạn lượt tải</span><input type="number" min={0} max={100000} value={options.maxDownloads} onChange={(event) => updateOption('maxDownloads', Number(event.target.value) || 0)} /><small>0 là không giới hạn.</small></label><label className="private-drive-field"><span>Mật khẩu link</span><input type="password" minLength={4} maxLength={128} value={options.password} onChange={(event) => updateOption('password', event.target.value)} placeholder="Không bắt buộc" /></label></div>{item.directory ? <><label className="private-drive-check"><input type="checkbox" checked={options.allowUpload} onChange={(event) => updateOption('allowUpload', event.target.checked)} /><span>Cho phép người nhận upload ngược</span></label><label className="private-drive-check"><input type="checkbox" checked={options.uploadOnly} onChange={(event) => updateOption('uploadOnly', event.target.checked)} /><span>Upload-only, không hiển thị nội dung thư mục</span></label></> : null}<div className="private-drive-form-row"><label className="private-drive-field"><span>Tiêu đề trang</span><input value={options.title} onChange={(event) => updateOption('title', event.target.value)} maxLength={120} /></label><label className="private-drive-field"><span>Tên thương hiệu</span><input value={options.companyName} onChange={(event) => updateOption('companyName', event.target.value)} maxLength={100} /></label></div><label className="private-drive-field"><span>Lời nhắn</span><textarea value={options.message} onChange={(event) => updateOption('message', event.target.value)} maxLength={1000} rows={3} /></label><div className="private-drive-form-row"><label className="private-drive-field"><span>Màu thương hiệu</span><input type="color" value={options.accent} onChange={(event) => updateOption('accent', event.target.value)} /></label><label className="private-drive-field"><span>URL logo</span><input type="url" value={options.logoUrl} onChange={(event) => updateOption('logoUrl', event.target.value)} maxLength={500} placeholder="https://…" /></label></div></details>
    </form>}
  </FileWorkspaceDialog>;
}
