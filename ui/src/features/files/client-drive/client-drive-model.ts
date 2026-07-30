import type { FileInfoResponse, FileItem, TextFileResponse } from '../files-api';
import { normalizeFilePath, parentDirectory } from '../files-model';

export const clientDriveVolumeId = 'client';
export const clientTextLimit = 5 * 1024 * 1024;

export function clientPath(...parts: string[]): string {
  return normalizeFilePath(parts.filter(Boolean).join('/'));
}

export function clientName(path: string): string {
  return normalizeFilePath(path).split('/').filter(Boolean).at(-1) ?? '';
}

export function clientParent(path: string): string {
  return parentDirectory(normalizeFilePath(path));
}

export function filterClientItems(items: FileItem[], query: string): FileItem[] {
  const normalized = query.trim().toLocaleLowerCase();
  return normalized ? items.filter((item) => `${item.name} ${item.path}`.toLocaleLowerCase().includes(normalized)) : items;
}

export function clientTextResponse(path: string, file: File): TextFileResponse {
  return {
    path,
    name: file.name,
    content: '',
    size: file.size,
    modifiedAt: new Date(file.lastModified).toISOString(),
    revision: String(file.lastModified),
    canModify: true,
    maxBytes: clientTextLimit,
  };
}

export function clientInfoResponse(item: FileItem, rootLabel: string): FileInfoResponse {
  const extension = item.directory ? '' : `.${item.name.split('.').at(-1) ?? ''}`;
  return {
    item: {
      ...item,
      type: item.directory ? 'directory' : 'file',
      extension,
      permissions: 'Quyền đọc/ghi do trình duyệt cấp',
      ownerUid: 'browser',
      ownerGid: 'browser',
      identity: `client:${rootLabel}:${item.path}`,
      metadataChangedAt: item.modifiedAt,
      fileCount: item.directory ? 0 : 1,
      directoryCount: 0,
      statisticsComplete: !item.directory,
    },
    canManageShares: false,
    shares: [],
    activeShareCount: 0,
  };
}
