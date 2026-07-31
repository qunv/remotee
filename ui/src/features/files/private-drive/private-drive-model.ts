import { fileTx } from '../files-i18n';
import type { PrivateDriveEvent, PrivateDriveFileRequestInput } from './private-drive-types';

const actionLabels: Record<string, [string, string]> = {
  'files.preview': ['Đã xem', 'Viewed'],
  'files.download': ['Đã tải', 'Downloaded'],
  'files.upload': ['Đã upload', 'Uploaded'],
  'files.rename': ['Đã đổi tên', 'Renamed'],
  'files.move': ['Đã di chuyển', 'Moved'],
  'files.copy': ['Đã sao chép', 'Copied'],
  'files.text.update': ['Đã chỉnh sửa', 'Edited'],
  'files.restore': ['Đã khôi phục', 'Restored'],
  'files.star': ['Đã đánh dấu sao', 'Starred'],
  'files.unstar': ['Đã bỏ sao', 'Unstarred'],
  'files.tags.update': ['Đã đổi tag', 'Updated tags'],
  'files.version.create': ['Đã tạo phiên bản', 'Created a version'],
  'files.version.restore': ['Đã khôi phục phiên bản', 'Restored a version'],
  'files.share.create': ['Đã chia sẻ', 'Shared'],
  'files.share.download': ['Đã tải từ link chia sẻ', 'Downloaded from a share link'],
  'files.share.upload': ['Đã nhận upload', 'Received an upload'],
  'files.directory.create': ['Đã tạo thư mục', 'Created a folder'],
};

export function privateDriveActionLabel(action: string): string {
  const label = actionLabels[action];
  return label ? fileTx(`files.action.${action}`, label[0], label[1]) : action || fileTx('files.activity', 'Hoạt động', 'Activity');
}

export function privateDriveEventActor(event: PrivateDriveEvent): string {
  return event.actor || event.username || fileTx('files.systemActor', 'Hệ thống', 'System');
}

export function normalizePrivateDriveTags(value: string): string[] {
  return [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20);
}

export function fileRequestDefaults(destinationPath = ''): PrivateDriveFileRequestInput {
  return { destinationPath, title: '', description: '', allowedExtensions: '', maxFileSize: 100 * 1024 * 1024, maxTotalSize: 500 * 1024 * 1024, maxFiles: 10, requireSender: true, expiresAt: '', accent: '#3d6df2', companyName: '', logoUrl: '', password: '' };
}

export function megabytes(bytes: number): number { return bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0; }
export function bytesFromMegabytes(value: number): number { return Math.max(0, Number(value) || 0) * 1024 * 1024; }
export function toApiExpiry(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().replace('.000Z', 'Z');
}
