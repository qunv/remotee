import type { ClientDirectoryHandle } from './client-drive-types';

const databaseName = 'remotee-client-drives';
const storeName = 'handles';
const version = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Không thể mở kho Client Drive.'));
  });
}

export async function readClientDriveHandle(username: string): Promise<ClientDirectoryHandle | null> {
  if (!username || !window.indexedDB) return null;
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(username);
      request.onsuccess = () => resolve((request.result as ClientDirectoryHandle | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Không thể khôi phục Client Drive.'));
    });
  } finally { database.close(); }
}

export async function writeClientDriveHandle(username: string, handle: ClientDirectoryHandle): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const request = database.transaction(storeName, 'readwrite').objectStore(storeName).put(handle, username);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('Không thể lưu Client Drive.'));
    });
  } finally { database.close(); }
}

export async function forgetClientDriveHandle(username: string): Promise<void> {
  if (!username || !window.indexedDB) return;
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const request = database.transaction(storeName, 'readwrite').objectStore(storeName).delete(username);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('Không thể xoá Client Drive đã lưu.'));
    });
  } finally { database.close(); }
}
