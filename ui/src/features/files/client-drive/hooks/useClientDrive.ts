import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { StorageVolume } from '../../files-api';
import { fileTx } from '../../files-i18n';
import {
  clientDriveSupported,
  clientPermission,
  listClientDirectory,
  pickClientDirectory,
  requestClientPermission,
} from '../client-drive-api';
import { clientDriveVolumeId } from '../client-drive-model';
import { forgetClientDriveHandle, readClientDriveHandle, writeClientDriveHandle } from '../client-drive-store';
import type { ClientDirectoryHandle, ClientDrivePermission } from '../client-drive-types';

export const clientDriveQueryPrefix = ['files', 'client-drive'] as const;

export function useClientDrive(username: string, path: string) {
  const queryClient = useQueryClient();
  const supported = clientDriveSupported();
  const [storedHandle, setStoredHandle] = useState<ClientDirectoryHandle | null>(null);
  const [rootHandle, setRootHandle] = useState<ClientDirectoryHandle | null>(null);
  const [permission, setPermission] = useState<ClientDrivePermission>('prompt');
  const [restoring, setRestoring] = useState(supported);
  const [restoreError, setRestoreError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    if (!supported) { setRestoring(false); return; }
    void readClientDriveHandle(username).then(async (handle) => {
      if (!active) return;
      setStoredHandle(handle);
      if (!handle) return;
      const nextPermission = await clientPermission(handle);
      if (!active) return;
      setPermission(nextPermission);
      if (nextPermission === 'granted') setRootHandle(handle);
    }).catch((error) => {
      if (active) setRestoreError(error instanceof Error ? error : new Error(String(error)));
    }).finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [supported, username]);

  const activate = useCallback(async (handle: ClientDirectoryHandle, nextPermission: ClientDrivePermission = 'granted') => {
    await writeClientDriveHandle(username, handle);
    setStoredHandle(handle);
    setRootHandle(nextPermission === 'granted' ? handle : null);
    setPermission(nextPermission);
    setRestoreError(null);
    await queryClient.invalidateQueries({ queryKey: clientDriveQueryPrefix });
    return handle;
  }, [queryClient, username]);

  const connect = useCallback(async () => {
    if (!supported) throw new Error(fileTx('files.clientDriveUnsupported', 'Client Drive cần HTTPS và trình duyệt Chromium hỗ trợ File System Access API.', 'Client Drive requires HTTPS and a Chromium browser with File System Access API support.'));
    if (storedHandle) {
      const nextPermission = await requestClientPermission(storedHandle);
      if (nextPermission === 'granted') return activate(storedHandle, nextPermission);
      setPermission(nextPermission);
      throw new Error(nextPermission === 'denied' ? fileTx('files.clientDrivePermissionDenied', 'Trình duyệt đã từ chối quyền Client Drive.', 'The browser denied Client Drive access.') : fileTx('files.clientDrivePermissionMissing', 'Client Drive chưa được cấp quyền truy cập.', 'Client Drive has not been granted access.'));
    }
    return activate(await pickClientDirectory());
  }, [activate, storedHandle, supported]);

  const chooseAnother = useCallback(async () => {
    if (!supported) throw new Error(fileTx('files.clientDriveBrowserUnsupported', 'Client Drive không được trình duyệt này hỗ trợ.', 'Client Drive is not supported by this browser.'));
    return activate(await pickClientDirectory());
  }, [activate, supported]);

  const disconnect = useCallback(() => {
    setRootHandle(null);
    setPermission('prompt');
    void queryClient.removeQueries({ queryKey: clientDriveQueryPrefix });
  }, [queryClient]);

  const forget = useCallback(async () => {
    await forgetClientDriveHandle(username);
    setStoredHandle(null);
    setRootHandle(null);
    setPermission('prompt');
    queryClient.removeQueries({ queryKey: clientDriveQueryPrefix });
  }, [queryClient, username]);

  const listQuery = useQuery({
    queryKey: [...clientDriveQueryPrefix, username, rootHandle?.name ?? '', path],
    queryFn: () => listClientDirectory(rootHandle!, path),
    enabled: Boolean(rootHandle && permission === 'granted'),
    retry: false,
  });

  useEffect(() => {
    if (!listQuery.error) return;
    const name = listQuery.error instanceof Error ? listQuery.error.name : '';
    if (name === 'NotAllowedError' || name === 'ClientDrivePermissionRequired') {
      setPermission(name === 'NotAllowedError' ? 'denied' : 'prompt');
      setRootHandle(null);
    }
  }, [listQuery.error]);

  const label = rootHandle?.name || storedHandle?.name || fileTx('files.thisComputerDrive', 'Ổ máy này', 'This computer');
  const volume = useMemo<StorageVolume | null>(() => storedHandle ? {
    id: clientDriveVolumeId,
    label: fileTx('files.clientDriveVolumeLabel', 'Máy này · {{label}}', 'This computer · {{label}}', { label }),
    kind: 'client',
    removable: true,
    writable: permission === 'granted',
    totalBytes: 0,
    availableBytes: 0,
  } : null, [label, permission, storedHandle]);

  return {
    supported,
    restoring,
    restoreError,
    storedHandle,
    rootHandle,
    permission,
    connected: Boolean(rootHandle && permission === 'granted'),
    label,
    volume,
    listQuery,
    connect,
    chooseAnother,
    disconnect,
    forget,
    refresh: () => listQuery.refetch(),
  };
}
