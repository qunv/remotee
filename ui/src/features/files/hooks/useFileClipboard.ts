import { useState } from 'react';
import type { FileItem } from '../files-api';
import { fileToast } from '../files-feedback';
import { normalizeFilePath } from '../files-model';

export interface FileClipboardItem {
  mode: 'copy' | 'move';
  item: FileItem;
  volume: string;
}

export function useFileClipboard(options: {
  volume: string;
  currentPath: string;
  copy: (payload: { path: string; destinationPath: string }) => void;
  move: (payload: { path: string; destinationPath: string }) => void;
  busy: boolean;
}) {
  const [clipboard, setClipboard] = useState<FileClipboardItem | null>(null);

  const select = (item: FileItem, mode: 'copy' | 'move') => {
    setClipboard({ item, mode, volume: options.volume });
    fileToast(mode === 'copy'
      ? `Đã sao chép “${item.name}”. Mở thư mục đích rồi chọn Dán.`
      : `Đã cắt “${item.name}”. Mở thư mục đích rồi chọn Dán.`, 'success');
  };

  const validation = (() => {
    if (!clipboard) return { allowed: false, message: '' };
    if (clipboard.volume !== options.volume) return { allowed: false, message: 'Không thể dán sang volume khác.' };
    const source = normalizeFilePath(clipboard.item.path);
    const destination = normalizeFilePath(options.currentPath);
    if (clipboard.mode === 'move' && normalizeFilePath(source.split('/').slice(0, -1).join('/')) === destination) {
      return { allowed: false, message: 'Nội dung đã nằm trong thư mục hiện tại.' };
    }
    if (clipboard.item.directory && (destination === source || destination.startsWith(`${source}/`))) {
      return { allowed: false, message: 'Không thể đặt thư mục vào chính nó hoặc thư mục con.' };
    }
    return { allowed: true, message: '' };
  })();

  const paste = () => {
    if (!clipboard || !validation.allowed || options.busy) {
      if (validation.message) fileToast(validation.message);
      return;
    }
    const payload = { path: clipboard.item.path, destinationPath: options.currentPath };
    if (clipboard.mode === 'copy') options.copy(payload);
    else options.move(payload);
    setClipboard(null);
  };

  return {
    clipboard,
    validation,
    selectCopy: (item: FileItem) => select(item, 'copy'),
    selectMove: (item: FileItem) => select(item, 'move'),
    clear: () => setClipboard(null),
    paste,
  };
}
