export type ClientDrivePermission = 'granted' | 'denied' | 'prompt';
export type ClientDrivePermissionMode = 'read' | 'readwrite';

export interface ClientDrivePermissionDescriptor {
  mode?: ClientDrivePermissionMode;
}

export interface ClientFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<ClientWritableFileStream>;
  queryPermission?(descriptor?: ClientDrivePermissionDescriptor): Promise<ClientDrivePermission>;
  requestPermission?(descriptor?: ClientDrivePermissionDescriptor): Promise<ClientDrivePermission>;
}

export interface ClientDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  entries(): AsyncIterableIterator<[string, ClientEntryHandle]>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<ClientDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<ClientFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  queryPermission?(descriptor?: ClientDrivePermissionDescriptor): Promise<ClientDrivePermission>;
  requestPermission?(descriptor?: ClientDrivePermissionDescriptor): Promise<ClientDrivePermission>;
}

export type ClientEntryHandle = ClientDirectoryHandle | ClientFileHandle;

export interface ClientWritableFileStream {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: { id?: string; mode?: ClientDrivePermissionMode; startIn?: string }) => Promise<ClientDirectoryHandle>;
}
