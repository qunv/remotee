import { apiRequest } from '../../../lib/api';
import type { CreateFileShareInput, CreateFileShareResponse, FileShareHistoryResponse } from './sharing-types';

export const fileSharingKeys = {
  root: ['files', 'sharing'] as const,
  history: () => [...fileSharingKeys.root, 'history'] as const,
};

export const fileSharingApi = {
  history: () => apiRequest<FileShareHistoryResponse>('/api/file-shares'),
  create: (input: CreateFileShareInput) => apiRequest<CreateFileShareResponse>('/api/file-shares', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  revoke: (token: string) => apiRequest<{ ok: boolean }>(`/api/file-shares?${new URLSearchParams({ token })}`, { method: 'DELETE' }),
};

export function fileShareUrl(sharePath: string): string {
  return new URL(sharePath, window.location.origin).toString();
}
