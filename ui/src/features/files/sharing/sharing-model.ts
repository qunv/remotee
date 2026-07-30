import type { FileItem } from '../files-api';
import type { PrivateDriveShareOptionsInput } from '../private-drive/private-drive-types';
import type { FileShare, FileShareStatus } from './sharing-types';

export function fileShareDisplayName(path = ''): string {
  return path.split('/').filter(Boolean).at(-1) || 'File Workspace';
}

export function fileShareStatusLabel(status: FileShareStatus): string {
  if (status === 'active') return 'Đang hoạt động';
  if (status === 'expired') return 'Đã hết hạn';
  if (status === 'revoked') return 'Đã thu hồi';
  return status || 'Không xác định';
}

export function fileShareStatusClass(status: FileShareStatus): string {
  return status === 'active' ? 'active-pill' : 'inactive-pill';
}

export function fileShareAudience(share: FileShare): string {
  return share.accessScope === 'users'
    ? `${share.recipientCount || 0} tài khoản${share.recipientNames ? ` · ${share.recipientNames}` : ''}`
    : 'Bất kỳ ai nhận được link';
}

export function filterFileShares(shares: FileShare[], query: string, status: FileShareStatus | 'all'): FileShare[] {
  const needle = query.trim().toLocaleLowerCase();
  return shares.filter((share) => {
    if (status !== 'all' && share.status !== status) return false;
    if (!needle) return true;
    return `${share.path} ${share.recipientNames} ${share.token}`.toLocaleLowerCase().includes(needle);
  });
}

export function defaultShareOptions(item: FileItem): PrivateDriveShareOptionsInput {
  return {
    token: '',
    maxDownloads: 0,
    allowUpload: false,
    uploadOnly: false,
    passwordProtected: false,
    password: '',
    title: item.name,
    message: '',
    accent: '#3d6df2',
    companyName: '',
    logoUrl: '',
  };
}

export function hasCustomShareOptions(options: PrivateDriveShareOptionsInput): boolean {
  return options.maxDownloads > 0 || options.allowUpload || options.uploadOnly || Boolean(options.password) || Boolean(options.message.trim()) || Boolean(options.companyName.trim()) || Boolean(options.logoUrl.trim()) || options.accent !== '#3d6df2';
}
