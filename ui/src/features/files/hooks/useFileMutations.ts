import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { fileMutationsApi } from '../files-api';
import { confirmFileAction, fileToast } from '../files-feedback';
import { fileTx } from '../files-i18n';

export function useFileMutations(volume: string) {
  const queryClient = useQueryClient();
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: ['files'] });

  const createDirectory = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => fileMutationsApi.createDirectory(volume, path, name),
    onSuccess: async () => { fileToast(fileTx('files.folderCreated', 'Đã tạo thư mục.', 'Folder created.'), 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : fileTx('files.createFolderFailed', 'Không thể tạo thư mục.', 'Unable to create the folder.')),
  });
  const rename = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => fileMutationsApi.rename(volume, path, name),
    onSuccess: async () => { fileToast(fileTx('files.renamed', 'Đã đổi tên.', 'Renamed.'), 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : fileTx('files.renameFailed', 'Không thể đổi tên.', 'Unable to rename the item.')),
  });
  const remove = useMutation({
    mutationFn: (path: string) => fileMutationsApi.delete(volume, path),
    onSuccess: async (result) => { fileToast(result.trashed ? fileTx('files.movedToTrash', 'Đã chuyển vào thùng rác.', 'Moved to Trash.') : fileTx('files.deleted', 'Đã xoá.', 'Deleted.'), 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : fileTx('files.deleteFailed', 'Không thể xoá nội dung.', 'Unable to delete the item.')),
  });
  const move = useMutation({
    mutationFn: ({ path, destinationPath }: { path: string; destinationPath: string }) => fileMutationsApi.move(volume, path, destinationPath),
    onSuccess: async () => { fileToast(fileTx('files.moved', 'Đã di chuyển nội dung.', 'Item moved.'), 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : fileTx('files.moveFailed', 'Không thể di chuyển nội dung.', 'Unable to move the item.')),
  });
  const copy = useMutation({
    mutationFn: ({ path, destinationPath }: { path: string; destinationPath: string }) => fileMutationsApi.copy(volume, path, destinationPath),
    onSuccess: async () => { fileToast(fileTx('files.copied', 'Đã sao chép nội dung.', 'Item copied.'), 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : fileTx('files.copyFailed', 'Không thể sao chép nội dung.', 'Unable to copy the item.')),
  });

  const deleteItem = async (item: FileItem) => {
    const sambaTrash = volume === 'samba';
    const accepted = await confirmFileAction({
      title: sambaTrash ? fileTx('files.moveToTrash', 'Chuyển vào thùng rác', 'Move to Trash') : fileTx('files.deleteContent', 'Xoá nội dung', 'Delete item'),
      message: sambaTrash ? fileTx('files.moveToTrashMessage', 'Chuyển “{{name}}” vào thùng rác?', 'Move “{{name}}” to Trash?', { name: item.name }) : fileTx('files.deleteMessage', 'Xoá “{{name}}”?', 'Delete “{{name}}”?', { name: item.name }),
      detail: item.directory ? (sambaTrash ? fileTx('files.trashFolderDetail', 'Thư mục và mọi nội dung bên trong sẽ được chuyển vào thùng rác.', 'The folder and all of its contents will be moved to Trash.') : fileTx('files.deleteFolderDetail', 'Thư mục và mọi nội dung bên trong sẽ bị xoá vĩnh viễn.', 'The folder and all of its contents will be permanently deleted.')) : undefined,
      confirmText: sambaTrash ? fileTx('files.moveToTrash', 'Chuyển vào thùng rác', 'Move to Trash') : fileTx('common.delete', 'Xoá', 'Delete'),
      tone: sambaTrash ? 'warning' : 'danger',
    });
    if (accepted) remove.mutate(item.path);
  };

  return { createDirectory, rename, remove, move, copy, deleteItem, invalidate };
}
