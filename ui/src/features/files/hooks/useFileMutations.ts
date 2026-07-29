import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileItem } from '../files-api';
import { fileMutationsApi } from '../files-api';
import { confirmFileAction, fileToast } from '../files-feedback';

export function useFileMutations(volume: string) {
  const queryClient = useQueryClient();
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: ['files'] });

  const createDirectory = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => fileMutationsApi.createDirectory(volume, path, name),
    onSuccess: async () => { fileToast('Đã tạo thư mục.', 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : 'Không thể tạo thư mục.'),
  });
  const rename = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => fileMutationsApi.rename(volume, path, name),
    onSuccess: async () => { fileToast('Đã đổi tên.', 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : 'Không thể đổi tên.'),
  });
  const remove = useMutation({
    mutationFn: (path: string) => fileMutationsApi.delete(volume, path),
    onSuccess: async (result) => { fileToast(result.trashed ? 'Đã chuyển vào thùng rác.' : 'Đã xoá.', 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : 'Không thể xoá nội dung.'),
  });
  const move = useMutation({
    mutationFn: ({ path, destinationPath }: { path: string; destinationPath: string }) => fileMutationsApi.move(volume, path, destinationPath),
    onSuccess: async () => { fileToast('Đã di chuyển nội dung.', 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : 'Không thể di chuyển nội dung.'),
  });
  const copy = useMutation({
    mutationFn: ({ path, destinationPath }: { path: string; destinationPath: string }) => fileMutationsApi.copy(volume, path, destinationPath),
    onSuccess: async () => { fileToast('Đã sao chép nội dung.', 'success'); await invalidate(); },
    onError: (error) => fileToast(error instanceof Error ? error.message : 'Không thể sao chép nội dung.'),
  });

  const deleteItem = async (item: FileItem) => {
    const sambaTrash = volume === 'samba';
    const accepted = await confirmFileAction({
      title: sambaTrash ? 'Chuyển vào thùng rác' : 'Xoá nội dung',
      message: `${sambaTrash ? 'Chuyển' : 'Xoá'} “${item.name}”${sambaTrash ? ' vào thùng rác' : ''}?`,
      detail: item.directory ? (sambaTrash ? 'Thư mục và mọi nội dung bên trong sẽ được chuyển vào thùng rác.' : 'Thư mục và mọi nội dung bên trong sẽ bị xoá vĩnh viễn.') : undefined,
      confirmText: sambaTrash ? 'Chuyển vào thùng rác' : 'Xoá',
      tone: sambaTrash ? 'warning' : 'danger',
    });
    if (accepted) remove.mutate(item.path);
  };

  return { createDirectory, rename, remove, move, copy, deleteItem, invalidate };
}
