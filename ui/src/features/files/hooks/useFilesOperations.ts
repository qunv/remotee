import { useState } from 'react';
import type { FileItem } from '../files-api';
import { confirmFileAction } from '../files-feedback';
import { fileTx } from '../files-i18n';
import { useFileClipboard } from './useFileClipboard';
import { useFileMutations } from './useFileMutations';
import { useFileTransfer } from './useFileTransfer';

export type FileMutationModalState = { mode: 'create'; path: string } | { mode: 'rename'; item: FileItem } | null;

export function useFilesOperations(volume: string, currentPath: string, refreshWorkspace: () => Promise<unknown>) {
  const [mutationModal, setMutationModal] = useState<FileMutationModalState>(null);
  const [moveItem, setMoveItem] = useState<FileItem | null>(null);
  const [editorItem, setEditorItem] = useState<FileItem | null>(null);
  const mutations = useFileMutations(volume);
  const mutationBusy = [mutations.createDirectory, mutations.rename, mutations.move, mutations.copy, mutations.remove].some((mutation) => mutation.isPending);
  const clipboard = useFileClipboard({
    volume,
    currentPath,
    copy: (payload) => mutations.copy.mutate(payload),
    move: (payload) => mutations.move.mutate(payload),
    busy: mutationBusy,
  });
  const transfer = useFileTransfer({ volume, currentPath, invalidate: refreshWorkspace });

  const createDirectory = (path: string, name: string) => mutations.createDirectory.mutate({ path, name }, { onSuccess: () => setMutationModal(null) });
  const rename = (item: FileItem, name: string) => mutations.rename.mutate({ path: item.path, name }, { onSuccess: () => setMutationModal(null) });
  const move = (item: FileItem, destinationPath: string) => mutations.move.mutate({ path: item.path, destinationPath }, { onSuccess: () => setMoveItem(null) });
  const moveDrop = async (source: FileItem, destination: FileItem) => {
    const accepted = await confirmFileAction({
      title: fileTx('files.moveContent', 'Di chuyển nội dung', 'Move item'),
      message: fileTx('files.moveDropMessage', 'Di chuyển “{{source}}” vào “{{destination}}”?', 'Move “{{source}}” into “{{destination}}”?', { source: source.name, destination: destination.name }),
      confirmText: fileTx('files.move', 'Di chuyển', 'Move'),
      tone: 'warning',
    });
    if (accepted) mutations.move.mutate({ path: source.path, destinationPath: destination.path });
  };

  return {
    mutationModal,
    moveItem,
    editorItem,
    mutationBusy,
    mutations,
    clipboard,
    transfer,
    modalOpen: Boolean(mutationModal || moveItem || editorItem),
    openCreate: () => setMutationModal({ mode: 'create', path: currentPath }),
    openRename: (item: FileItem) => setMutationModal({ mode: 'rename', item }),
    closeMutation: () => setMutationModal(null),
    openMove: setMoveItem,
    closeMove: () => setMoveItem(null),
    openEditor: setEditorItem,
    closeEditor: () => setEditorItem(null),
    createDirectory,
    rename,
    move,
    moveDrop,
  };
}
