import type { FileItem } from '../files-api';

export type PrivateDriveView = 'files' | 'recent' | 'starred' | 'tags' | 'trash' | 'requests' | 'duplicates' | 'search';
export type PrivateDriveFileType = 'all' | 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'spreadsheet' | 'presentation' | 'archive';

export interface PrivateDriveItem extends FileItem {
  identity?: string;
  starred?: boolean;
  tags?: string[];
  action?: string;
  at?: string;
  exists?: boolean;
}

export interface PrivateDriveSearchResponse {
  items: PrivateDriveItem[];
  query: string;
  indexStatus: string;
  indexedEntries?: number;
  indexUpdatedAt?: string;
}

export interface PrivateDriveTagSummary {
  name: string;
  count: number;
}

export interface PrivateDriveTrashItem {
  id: string;
  identity: string;
  name: string;
  originalPath: string;
  storedPath: string;
  directory: boolean;
  deletedBy: number;
  deletedByName: string;
  deletedAt: string;
  size: number;
}

export interface PrivateDriveVersion {
  id: string;
  identity: string;
  originalPath: string;
  storagePath: string;
  name: string;
  size: number;
  checksum: string;
  reason: string;
  createdBy: number;
  createdByName: string;
  createdAt: string;
}

export interface PrivateDriveEvent {
  id: string;
  identity: string;
  path: string;
  action: string;
  actorId: number;
  actor: string;
  username: string;
  details: Record<string, unknown>;
  at: string;
}

export interface PrivateDriveMetadata {
  identity: string;
  path: string;
  starred: boolean;
  tags: string[];
  events: PrivateDriveEvent[];
  versions: PrivateDriveVersion[];
}

export interface PrivateDriveChecksum {
  algorithm: string;
  checksum: string;
  path: string;
}

export interface PrivateDriveDuplicateItem {
  name: string;
  path: string;
}

export interface PrivateDriveDuplicateGroup {
  checksum: string;
  size: number;
  wastedBytes: number;
  items: PrivateDriveDuplicateItem[];
}

export interface PrivateDriveDirectoryItem {
  name: string;
  path: string;
}

export interface PrivateDriveDirectoryResponse {
  path: string;
  parentPath: string;
  items: PrivateDriveDirectoryItem[];
}

export interface PrivateDriveFileRequest {
  token: string;
  destinationPath: string;
  title: string;
  description: string;
  allowedExtensions: string;
  maxFileSize: number;
  maxTotalSize: number;
  maxFiles: number;
  requireSender: boolean;
  passwordProtected: boolean;
  active: boolean;
  expiresAt: string;
  createdBy: number;
  createdAt: string;
  accent: string;
  companyName: string;
  logoUrl: string;
  submissionCount: number;
  receivedBytes: number;
}

export interface PrivateDriveFileRequestInput {
  destinationPath: string;
  title: string;
  description: string;
  allowedExtensions: string;
  maxFileSize: number;
  maxTotalSize: number;
  maxFiles: number;
  requireSender: boolean;
  expiresAt: string;
  accent: string;
  companyName: string;
  logoUrl: string;
  password: string;
}

export interface PrivateDriveShareOptions {
  maxDownloads: number;
  allowUpload: boolean;
  uploadOnly: boolean;
  passwordProtected: boolean;
  title: string;
  message: string;
  accent: string;
  companyName: string;
  logoUrl: string;
}

export interface PrivateDriveShareOptionsInput extends PrivateDriveShareOptions {
  token: string;
  password: string;
}

export type PrivateDriveOverlay =
  | { kind: 'view'; view: Exclude<PrivateDriveView, 'files'>; query?: string; type?: PrivateDriveFileType; tag?: string }
  | { kind: 'inspector'; item: FileItem }
  | { kind: 'tags'; item: FileItem }
  | { kind: 'checksum'; item: FileItem }
  | { kind: 'request-form' }
  | { kind: 'share-settings'; token: string }
  | null;

export interface PrivateDriveFileActions {
  inspect: (item: FileItem) => void;
  toggleStar: (item: FileItem) => void;
  editTags: (item: FileItem) => void;
  checksum: (item: FileItem) => void;
}
