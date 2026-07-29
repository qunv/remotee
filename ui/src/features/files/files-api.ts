import { apiRequest } from '../../lib/api';

export interface StorageVolume {
  id: string;
  label: string;
  kind: 'samba' | 'server-usb' | string;
  removable: boolean;
  writable: boolean;
  totalBytes: number;
  availableBytes: number;
}

export interface FileItem {
  name: string;
  path: string;
  directory: boolean;
  size: number;
  modifiedAt: string;
  type?: string;
}

export interface FileListResponse {
  root: string;
  volume: string;
  volumeKind: string;
  path: string;
  canModify: boolean;
  canShare: boolean;
  items: FileItem[];
  offset: number;
  limit: number;
  hasMore: boolean;
  source: 'index' | 'filesystem' | string;
  indexUpdatedAt?: string;
}

export interface FileSearchResponse {
  items: FileItem[];
  scannedEntries: number;
  truncated: boolean;
  indexStatus: string;
  indexUpdatedAt: string;
}

export interface FileShareInfo {
  token: string;
  sharePath: string;
  source: string;
  status: string;
  createdBy: number;
  createdByName: string;
  accessScope: string;
  recipientNames: string;
  recipientCount: number;
  createdAt: string;
  expiresAt: string;
  revokedAt: string;
  downloadCount: number;
  lastDownloadedAt: string;
  canRevoke: boolean;
}

export interface FileInfoItem extends FileItem {
  type: string;
  extension: string;
  permissions: string;
  ownerUid: number | string;
  ownerGid: number | string;
  identity: string;
  metadataChangedAt: string;
  fileCount: number;
  directoryCount: number;
  statisticsComplete: boolean;
}

export interface FileInfoResponse {
  item: FileInfoItem;
  canManageShares: boolean;
  shares: FileShareInfo[];
  activeShareCount: number;
}

export interface TextFileResponse {
  path: string;
  name: string;
  content: string;
  size: number;
  modifiedAt: string;
  revision: string;
  canModify: boolean;
  maxBytes: number;
}

export interface VideoProgressResponse {
  path: string;
  hasProgress: boolean;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  updatedAt: string;
}

function fileUrl(endpoint: string, volume: string, parameters: Record<string, string | number | undefined> = {}): string {
  const query = new URLSearchParams({ volume });
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value));
  });
  return `${endpoint}?${query.toString()}`;
}

export const filesApi = {
  volumes: () => apiRequest<{ items: StorageVolume[] }>('/api/storage/volumes'),
  list: (volume: string, path: string, offset = 0, limit = 250) => apiRequest<FileListResponse>(fileUrl('/api/files', volume, { path, offset, limit })),
  search: (query: string, limit = 100) => apiRequest<FileSearchResponse>(`/api/files/search?${new URLSearchParams({ q: query, limit: String(limit) })}`),
  info: (volume: string, path: string) => apiRequest<FileInfoResponse>(fileUrl('/api/files/info', volume, { path })),
  text: (volume: string, path: string) => apiRequest<TextFileResponse>(fileUrl('/api/files/text', volume, { path })),
  videoProgress: (volume: string, path: string) => apiRequest<VideoProgressResponse>(fileUrl('/api/files/video-progress', volume, { path })),
  saveVideoProgress: (volume: string, payload: { path: string; positionSeconds: number; durationSeconds: number; reset?: boolean }) => apiRequest<{ ok: boolean; positionSeconds: number; durationSeconds: number; completed: boolean }>(fileUrl('/api/files/video-progress', volume), { method: 'PUT', body: JSON.stringify(payload) }),
  downloadUrl: (volume: string, path: string) => fileUrl('/api/files/download', volume, { path }),
  mediaUrl: (volume: string, path: string) => fileUrl('/api/files/media', volume, { path }),
  officePreviewUrl: (path: string) => `/api/drive/office-preview?${new URLSearchParams({ path })}`,
};
