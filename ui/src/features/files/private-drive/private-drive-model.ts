import type { PrivateDriveEvent, PrivateDriveFileRequestInput } from './private-drive-types';

const actionLabels: Record<string, string> = {
  'files.preview': 'Đã xem',
  'files.download': 'Đã tải',
  'files.upload': 'Đã upload',
  'files.rename': 'Đã đổi tên',
  'files.move': 'Đã di chuyển',
  'files.copy': 'Đã sao chép',
  'files.text.update': 'Đã chỉnh sửa',
  'files.restore': 'Đã khôi phục',
  'files.star': 'Đã đánh dấu sao',
  'files.unstar': 'Đã bỏ sao',
  'files.tags.update': 'Đã đổi tag',
  'files.version.create': 'Đã tạo phiên bản',
  'files.version.restore': 'Đã khôi phục phiên bản',
  'files.share.create': 'Đã chia sẻ',
  'files.share.download': 'Đã tải từ link chia sẻ',
  'files.share.upload': 'Đã nhận upload',
  'files.directory.create': 'Đã tạo thư mục',
};

export function privateDriveActionLabel(action: string): string {
  return actionLabels[action] ?? action ?? 'Hoạt động';
}

export function privateDriveEventActor(event: PrivateDriveEvent): string {
  return event.actor || event.username || 'Hệ thống';
}

export function normalizePrivateDriveTags(value: string): string[] {
  return [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20);
}

export function fileRequestDefaults(destinationPath = ''): PrivateDriveFileRequestInput {
  return {
    destinationPath,
    title: '',
    description: '',
    allowedExtensions: '',
    maxFileSize: 100 * 1024 * 1024,
    maxTotalSize: 500 * 1024 * 1024,
    maxFiles: 10,
    requireSender: true,
    expiresAt: '',
    accent: '#3d6df2',
    companyName: '',
    logoUrl: '',
    password: '',
  };
}

export function megabytes(bytes: number): number {
  return bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0;
}

export function bytesFromMegabytes(value: number): number {
  return Math.max(0, Number(value) || 0) * 1024 * 1024;
}

export function toApiExpiry(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().replace('.000Z', 'Z');
}
