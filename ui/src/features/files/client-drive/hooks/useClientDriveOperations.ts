import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../../files-api';
import { confirmFileAction, fileToast } from '../../files-feedback';
import {
  createClientDirectory,
  deleteClientEntry,
  renameClientEntry,
  uploadClientFiles,
} from '../client-drive-api';
import { clientDriveQueryPrefix } from './useClientDrive';
import type { ClientDirectoryHandle } from '../client-drive-types';

export type ClientDriveMutationState = { mode: 'create'; path: string } | { mode: 'rename'; item: FileItem } | null;

function report(error: unknown) {
  fileToast(error instanceof Error ? error.message : 'Client Drive operation failed.');
}

export function useClientDriveOperations(root: ClientDirectoryHandle | null, currentPath: string) {
  const client = useQueryClient();
  const [mutationModal, setMutationModal] = useState<ClientDriveMutationState>(null);
  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [infoItem, setInfoItem] = useState<FileItem | null>(null);
  const [editorItem, setEditorItem] = useState<FileItem | null>(null);
  const invalidate = () => client.invalidateQueries({ queryKey: clientDriveQueryPrefix });

  const createDirectory = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => createClientDirectory(requireRoot(root), path, name),
    onSuccess: async () => { setMutationModal(null); fileToast('Đã tạo thư mục.', 'success'); await invalidate(); },
    onError: report,
  });
  const rename = useMutation({
    mutationFn: ({ item, name }: { item: FileItem; name: string }) => renameClientEntry(requireRoot(root), item, name),
    onSuccess: async () => { setMutationModal(null); fileToast('Đã đổi tên.', 'success'); await invalidate(); },
    onError: report,
  });
  const remove = useMutation({
    mutationFn: (item: FileItem) => deleteClientEntry(requireRoot(root), item.path),
    onSuccess: async () => { fileToast('Đã xoá khỏi Client Drive.', 'success'); await invalidate(); },
    onError: report,
  });
  const upload = useMutation({
    mutationFn: ({ files, preserveDirectories }: { files: FileList | File[]; preserveDirectories: boolean }) => uploadClientFiles(requireRoot(root), currentPath, files, preserveDirectories),
    onSuccess: async (count) => { fileToast(`Đã ghi ${count} tệp vào Client Drive.`, 'success'); await invalidate(); },
    onError: report,
  });

  const deleteItem = async (item: FileItem) => {
    const accepted = await confirmFileAction({
      title: 'Xoá khỏi Client Drive',
      message: `Xoá “${item.name}” vĩnh viễn?`,
      detail: item.directory ? 'Thư mục và toàn bộ nội dung bên trong sẽ bị xoá.' : undefined,
      confirmText: 'Xoá vĩnh viễn',
      tone: 'danger',
    });
    if (accepted) remove.mutate(item);
  };

  return {
    mutationModal,
    previewItem,
    infoItem,
    editorItem,
    busy: createDirectory.isPending || rename.isPending || remove.isPending || upload.isPending,
    createDirectory,
    rename,
    remove,
    upload,
    openCreate: () => setMutationModal({ mode: 'create', path: currentPath }),
    openRename: (item: FileItem) => setMutationModal({ mode: 'rename', item }),
    closeMutation: () => setMutationModal(null),
    openPreview: setPreviewItem,
    closePreview: () => setPreviewItem(null),
    openInfo: setInfoItem,
    closeInfo: () => setInfoItem(null),
    openEditor: setEditorItem,
    closeEditor: () => setEditorItem(null),
    deleteItem,
  };
}

function requireRoot(root: ClientDirectoryHandle | null): ClientDirectoryHandle {
  if (!root) throw new Error('Client Drive chưa được kết nối.');
  return root;
}
