import type { FileItem } from '../files-api';
import { fileTx } from '../files-i18n';
import { clientDriveVolumeId, clientName, clientParent, clientPath, clientTextLimit } from './client-drive-model';
import type { ClientDirectoryHandle, ClientDrivePermission, ClientEntryHandle, ClientFileHandle, DirectoryPickerWindow } from './client-drive-types';

export function clientDriveSupported(): boolean {
  return window.isSecureContext && typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function' && Boolean(window.indexedDB);
}

export async function pickClientDirectory(): Promise<ClientDirectoryHandle> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!clientDriveSupported() || !picker) throw new Error(fileTx('files.clientDriveUnsupported', 'Client Drive cần HTTPS và trình duyệt Chromium hỗ trợ File System Access API.', 'Client Drive requires HTTPS and a Chromium browser with File System Access API support.'));
  return picker({ id: 'remotee-client-drive', mode: 'readwrite' });
}

export async function clientPermission(handle: ClientDirectoryHandle): Promise<ClientDrivePermission> {
  return handle.queryPermission ? handle.queryPermission({ mode: 'readwrite' }) : 'granted';
}

export async function requestClientPermission(handle: ClientDirectoryHandle): Promise<ClientDrivePermission> {
  return handle.requestPermission ? handle.requestPermission({ mode: 'readwrite' }) : 'granted';
}

export async function ensureClientPermission(handle: ClientDirectoryHandle, request = false): Promise<void> {
  const state = request ? await requestClientPermission(handle) : await clientPermission(handle);
  if (state !== 'granted') {
    const error = new Error(state === 'denied' ? fileTx('files.clientDrivePermissionDenied', 'Trình duyệt đã từ chối quyền Client Drive.', 'The browser denied Client Drive access.') : fileTx('files.clientDrivePermissionRequired', 'Client Drive cần được cấp lại quyền truy cập.', 'Client Drive access must be granted again.'));
    error.name = state === 'denied' ? 'NotAllowedError' : 'ClientDrivePermissionRequired';
    throw error;
  }
}

export async function clientDirectory(root: ClientDirectoryHandle, path = ''): Promise<ClientDirectoryHandle> {
  let directory = root;
  for (const part of clientPath(path).split('/').filter(Boolean)) directory = await directory.getDirectoryHandle(part);
  return directory;
}

export async function clientEntry(root: ClientDirectoryHandle, path: string, directoryHint?: boolean): Promise<ClientEntryHandle> {
  const normalized = clientPath(path);
  const name = clientName(normalized);
  if (!name) return root;
  const parent = await clientDirectory(root, clientParent(normalized));
  if (directoryHint === true) return parent.getDirectoryHandle(name);
  if (directoryHint === false) return parent.getFileHandle(name);
  try { return await parent.getFileHandle(name); }
  catch (error) {
    if ((error as DOMException)?.name !== 'TypeMismatchError' && (error as DOMException)?.name !== 'NotFoundError') throw error;
    return parent.getDirectoryHandle(name);
  }
}

export async function listClientDirectory(root: ClientDirectoryHandle, path = ''): Promise<FileItem[]> {
  await ensureClientPermission(root);
  const normalized = clientPath(path);
  const directory = await clientDirectory(root, normalized);
  const items: FileItem[] = [];
  for await (const [name, handle] of directory.entries()) {
    const itemPath = clientPath(normalized, name);
    if (handle.kind === 'directory') {
      items.push({ name, path: itemPath, directory: true, size: 0, modifiedAt: '', type: 'directory' });
      continue;
    }
    try {
      const file = await handle.getFile();
      items.push({ name, path: itemPath, directory: false, size: file.size, modifiedAt: new Date(file.lastModified).toISOString(), type: file.type || 'file' });
    } catch {
      items.push({ name, path: itemPath, directory: false, size: 0, modifiedAt: '', type: 'file' });
    }
  }
  return items.sort((left, right) => Number(right.directory) - Number(left.directory) || left.name.localeCompare(right.name));
}

export async function resolveClientItem(root: ClientDirectoryHandle, path: string): Promise<FileItem> {
  await ensureClientPermission(root);
  const handle = await clientEntry(root, path);
  if (handle.kind === 'directory') return { name: handle.name, path: clientPath(path), directory: true, size: 0, modifiedAt: '', type: 'directory' };
  const file = await handle.getFile();
  return { name: file.name, path: clientPath(path), directory: false, size: file.size, modifiedAt: new Date(file.lastModified).toISOString(), type: file.type || 'file' };
}

export async function readClientFile(root: ClientDirectoryHandle, item: FileItem): Promise<File> {
  await ensureClientPermission(root);
  const handle = await clientEntry(root, item.path, false) as ClientFileHandle;
  return handle.getFile();
}

export async function readClientText(root: ClientDirectoryHandle, item: FileItem) {
  const file = await readClientFile(root, item);
  if (file.size > clientTextLimit) throw new Error(fileTx('files.clientTextTooLarge', 'Tệp văn bản lớn hơn giới hạn 5 MB.', 'The text file exceeds the 5 MB limit.'));
  return { file, content: await file.text(), revision: String(file.lastModified) };
}

export async function writeClientText(root: ClientDirectoryHandle, item: FileItem, content: string, revision: string) {
  const handle = await clientEntry(root, item.path, false) as ClientFileHandle;
  const current = await handle.getFile();
  if (revision && String(current.lastModified) !== revision) {
    const error = new Error(fileTx('files.changedElsewhere', 'Tệp đã thay đổi ở nơi khác.', 'The file changed elsewhere.'));
    error.name = 'ClientDriveConflict';
    throw error;
  }
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  const saved = await handle.getFile();
  return { revision: String(saved.lastModified), size: saved.size, modifiedAt: new Date(saved.lastModified).toISOString() };
}

export async function createClientDirectory(root: ClientDirectoryHandle, path: string, name: string): Promise<void> {
  await ensureClientPermission(root);
  const parent = await clientDirectory(root, path);
  await assertClientNameAvailable(parent, name);
  await parent.getDirectoryHandle(name, { create: true });
}

export async function deleteClientEntry(root: ClientDirectoryHandle, path: string): Promise<void> {
  await ensureClientPermission(root);
  const name = clientName(path);
  if (!name) throw new Error(fileTx('files.clientRootDeleteDenied', 'Không thể xoá thư mục gốc Client Drive.', 'The Client Drive root folder cannot be deleted.'));
  await (await clientDirectory(root, clientParent(path))).removeEntry(name, { recursive: true });
}

export async function renameClientEntry(root: ClientDirectoryHandle, item: FileItem, nextName: string): Promise<void> {
  await ensureClientPermission(root);
  const parent = await clientDirectory(root, clientParent(item.path));
  await assertClientNameAvailable(parent, nextName);
  const source = await clientEntry(root, item.path, item.directory);
  try {
    await copyClientHandle(source, parent, nextName);
    await parent.removeEntry(item.name, { recursive: true });
  } catch (error) {
    try { await parent.removeEntry(nextName, { recursive: true }); } catch { /* Best-effort rollback. */ }
    throw error;
  }
}

async function copyClientHandle(source: ClientEntryHandle, destination: ClientDirectoryHandle, name: string): Promise<void> {
  if (source.kind === 'file') {
    const target = await destination.getFileHandle(name, { create: true });
    const writable = await target.createWritable();
    await writable.write(await source.getFile());
    await writable.close();
    return;
  }
  const target = await destination.getDirectoryHandle(name, { create: true });
  for await (const [childName, child] of source.entries()) await copyClientHandle(child, target, childName);
}

async function assertClientNameAvailable(directory: ClientDirectoryHandle, name: string): Promise<void> {
  const value = name.trim();
  if (!value || value === '.' || value === '..' || /[\\/]/.test(value)) throw new Error(fileTx('files.invalidName', 'Tên không hợp lệ.', 'The name is invalid.'));
  try { await directory.getFileHandle(value); throw new Error(fileTx('files.nameExists', 'Tên này đã tồn tại trong thư mục.', 'An item with this name already exists in the folder.')); }
  catch (error) { if ((error as DOMException)?.name !== 'NotFoundError') throw error; }
  try { await directory.getDirectoryHandle(value); throw new Error(fileTx('files.nameExists', 'Tên này đã tồn tại trong thư mục.', 'An item with this name already exists in the folder.')); }
  catch (error) { if ((error as DOMException)?.name !== 'NotFoundError') throw error; }
}

export async function uploadClientFiles(root: ClientDirectoryHandle, path: string, files: FileList | File[], preserveDirectories = false): Promise<number> {
  await ensureClientPermission(root);
  let written = 0;
  for (const file of Array.from(files)) {
    const relative = preserveDirectories ? ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name) : file.name;
    const parts = relative.split('/').filter(Boolean);
    const name = parts.pop() || file.name;
    let directory = await clientDirectory(root, path);
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file);
    await writable.close();
    written += 1;
  }
  return written;
}

export async function downloadClientItem(root: ClientDirectoryHandle, item: FileItem): Promise<void> {
  if (item.directory) throw new Error(fileTx('files.clientSingleFileDownload', 'Client Drive chỉ hỗ trợ tải từng tệp.', 'Client Drive supports downloading individual files only.'));
  const file = await readClientFile(root, item);
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export { clientDriveVolumeId };
