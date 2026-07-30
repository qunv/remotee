import type { FileItem } from '../files-api';
import type { PrivateDriveShareOptionsInput } from '../private-drive/private-drive-types';

export type FileShareStatus = 'active' | 'expired' | 'revoked' | string;
export type FileShareAccessScope = 'public' | 'users';

export interface FileShare {
  token: string;
  path: string;
  sharePath: string;
  source: 'private-drive' | 'firmware' | string;
  status: FileShareStatus;
  accessScope: FileShareAccessScope;
  recipientNames: string;
  recipientCount: number;
  createdAt: string;
  expiresAt: string;
  revokedAt: string;
  downloadCount: number;
  lastDownloadedAt: string;
  canRevoke: boolean;
}

export interface FileShareHistoryResponse {
  shares: FileShare[];
  activeCount: number;
  totalCount: number;
}

export interface CreateFileShareInput {
  path: string;
  expiresInHours: number;
  accessScope: FileShareAccessScope;
  recipientUserIds: number[];
}

export interface CreateFileShareResponse {
  token: string;
  path: string;
  sharePath: string;
  accessScope: FileShareAccessScope;
  recipientNames: string;
  recipientCount: number;
  expiresAt: string;
}

export interface CreateFileShareForm {
  expiresInHours: number;
  accessScope: FileShareAccessScope;
  recipientUserIds: number[];
  options: PrivateDriveShareOptionsInput;
}

export type FileSharingOverlay =
  | { kind: 'create'; item: FileItem }
  | { kind: 'history' }
  | null;
