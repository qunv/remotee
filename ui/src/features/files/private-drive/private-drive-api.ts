import { apiRequest } from '../../../lib/api';
import type {
  PrivateDriveChecksum,
  PrivateDriveDirectoryResponse,
  PrivateDriveDuplicateGroup,
  PrivateDriveFileRequest,
  PrivateDriveFileRequestInput,
  PrivateDriveFileType,
  PrivateDriveItem,
  PrivateDriveMetadata,
  PrivateDriveSearchResponse,
  PrivateDriveShareOptions,
  PrivateDriveShareOptionsInput,
  PrivateDriveTagSummary,
  PrivateDriveTrashItem,
  PrivateDriveVersion,
} from './private-drive-types';

function query(path: string, parameters: Record<string, string | number | boolean | undefined>): string {
  const values = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') values.set(key, String(value));
  });
  const encoded = values.toString();
  return encoded ? `${path}?${encoded}` : path;
}

export const privateDriveKeys = {
  root: ['files', 'private-drive'] as const,
  search: (input: { query?: string; type?: PrivateDriveFileType; tag?: string; starred?: boolean }) => [...privateDriveKeys.root, 'search', input] as const,
  recent: () => [...privateDriveKeys.root, 'recent'] as const,
  tags: () => [...privateDriveKeys.root, 'tags'] as const,
  trash: () => [...privateDriveKeys.root, 'trash'] as const,
  duplicates: () => [...privateDriveKeys.root, 'duplicates'] as const,
  requests: () => [...privateDriveKeys.root, 'requests'] as const,
  metadata: (path: string) => [...privateDriveKeys.root, 'metadata', path] as const,
  checksum: (path: string) => [...privateDriveKeys.root, 'checksum', path] as const,
  directories: (path: string) => [...privateDriveKeys.root, 'directories', path] as const,
  shareOptions: (token: string) => [...privateDriveKeys.root, 'share-options', token] as const,
};

export const privateDriveApi = {
  search: (input: { query?: string; type?: PrivateDriveFileType; tag?: string; starred?: boolean; signal?: AbortSignal }) => apiRequest<PrivateDriveSearchResponse>(query('/api/drive/search', {
    q: input.query ?? '', type: input.type ?? 'all', tag: input.tag ?? '', starred: input.starred ?? false,
  }), { signal: input.signal }),
  recent: () => apiRequest<{ items: PrivateDriveItem[] }>('/api/drive/recent'),
  tags: () => apiRequest<{ items: PrivateDriveTagSummary[] }>('/api/drive/tags'),
  metadata: (path: string) => apiRequest<PrivateDriveMetadata>(query('/api/drive/metadata', { path })),
  updateStar: (path: string, starred: boolean) => apiRequest<{ ok: boolean; starred: boolean }>('/api/drive/star', { method: 'PUT', body: JSON.stringify({ path, starred }) }),
  updateTags: (path: string, tags: string[]) => apiRequest<{ ok: boolean; tags: string[] }>('/api/drive/tags', { method: 'PUT', body: JSON.stringify({ path, tags }) }),
  trash: () => apiRequest<{ items: PrivateDriveTrashItem[] }>('/api/drive/trash'),
  restoreTrash: (id: string, destinationPath?: string) => apiRequest<{ ok: boolean; item: Record<string, unknown> }>('/api/drive/trash/restore', { method: 'POST', body: JSON.stringify({ id, destinationPath }) }),
  purgeTrash: (id?: string) => apiRequest<{ ok: boolean }>(query('/api/drive/trash', { id }), { method: 'DELETE' }),
  versions: (path: string) => apiRequest<{ items: PrivateDriveVersion[] }>(query('/api/drive/versions', { path })),
  createVersion: (path: string) => apiRequest<{ item: PrivateDriveVersion }>('/api/drive/versions', { method: 'POST', body: JSON.stringify({ path }) }),
  restoreVersion: (path: string, versionId: string) => apiRequest<{ ok: boolean; item: Record<string, unknown> }>('/api/drive/versions/restore', { method: 'POST', body: JSON.stringify({ path, versionId }) }),
  versionDownloadUrl: (path: string, versionId: string) => query('/api/drive/versions/download', { path, versionId }),
  checksum: (path: string) => apiRequest<PrivateDriveChecksum>(query('/api/drive/checksum', { path })),
  duplicates: () => apiRequest<{ groups: PrivateDriveDuplicateGroup[] }>('/api/drive/duplicates'),
  directories: (path: string) => apiRequest<PrivateDriveDirectoryResponse>(query('/api/drive/directories', { path })),
  fileRequests: () => apiRequest<{ items: PrivateDriveFileRequest[] }>('/api/drive/file-requests'),
  createFileRequest: (input: PrivateDriveFileRequestInput) => apiRequest<{ token: string; path: string }>('/api/drive/file-requests', { method: 'POST', body: JSON.stringify(input) }),
  deactivateFileRequest: (token: string) => apiRequest<{ ok: boolean }>(query('/api/drive/file-requests', { token }), { method: 'DELETE' }),
  shareOptions: (token: string) => apiRequest<PrivateDriveShareOptions>(query('/api/drive/share-options', { token })),
  saveShareOptions: (input: PrivateDriveShareOptionsInput) => apiRequest<{ ok: boolean }>('/api/drive/share-options', { method: 'PUT', body: JSON.stringify(input) }),
  shareQrUrl: (token: string) => query('/api/drive/share-qr', { token }),
};
