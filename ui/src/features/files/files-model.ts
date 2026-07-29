import type { FileInfoItem, FileItem } from './files-api';

export type FileViewMode = 'list' | 'grid';
export type FilePreviewKind = 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'office' | '';
export type FileVisualType = 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'word' | 'spreadsheet' | 'presentation' | 'archive' | 'code' | 'database' | 'text' | 'file';

const textExtensions = new Set(['txt', 'md', 'markdown', 'mdx', 'json', 'json5', 'yaml', 'yml', 'xml', 'toml', 'ini', 'conf', 'config', 'env', 'properties', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'kt', 'php', 'rb', 'sh', 'bash', 'zsh', 'css', 'scss', 'sass', 'less', 'html', 'htm', 'sql', 'log', 'csv']);
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico', 'tif', 'tiff']);
const videoExtensions = new Set(['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov', 'mkv', 'avi', 'mpg', 'mpeg']);
const audioExtensions = new Set(['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg']);
const officeExtensions = new Set(['doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp']);

export function normalizeFilePath(path = ''): string {
  return path.split('/').filter((part) => part && part !== '.').join('/');
}

export function parentDirectory(path = ''): string {
  const parts = normalizeFilePath(path).split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export function fileName(path: string): string {
  return normalizeFilePath(path).split('/').filter(Boolean).at(-1) ?? '';
}

export function fileExtension(item: Pick<FileItem, 'name'>): string {
  const name = item.name.toLowerCase();
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index + 1) : '';
}

export function previewKind(item: FileItem): FilePreviewKind {
  if (item.directory) return '';
  const extension = fileExtension(item);
  if (textExtensions.has(extension) || ['dockerfile', 'makefile'].includes(item.name.toLowerCase())) return 'text';
  if (imageExtensions.has(extension)) return 'image';
  if (videoExtensions.has(extension)) return 'video';
  if (audioExtensions.has(extension)) return 'audio';
  if (extension === 'pdf') return 'pdf';
  if (officeExtensions.has(extension)) return 'office';
  return '';
}

export function visualType(item: FileItem): FileVisualType {
  if (item.directory) return 'folder';
  const extension = fileExtension(item);
  if (imageExtensions.has(extension)) return 'image';
  if (videoExtensions.has(extension)) return 'video';
  if (audioExtensions.has(extension)) return 'audio';
  if (extension === 'pdf') return 'pdf';
  if (['doc', 'docx', 'odt', 'rtf'].includes(extension)) return 'word';
  if (['xls', 'xlsx', 'ods', 'csv', 'tsv'].includes(extension)) return 'spreadsheet';
  if (['ppt', 'pptx', 'odp'].includes(extension)) return 'presentation';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'zst'].includes(extension)) return 'archive';
  if (['db', 'sqlite', 'sqlite3', 'sql'].includes(extension)) return 'database';
  if (textExtensions.has(extension)) return extension === 'txt' || extension === 'md' || extension === 'log' ? 'text' : 'code';
  return 'file';
}

export function formatBytes(value: number | undefined): string {
  let amount = Number(value) || 0;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`;
}

export function formatDate(value: string | undefined): string {
  if (!value) return '–';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '–' : date.toLocaleString();
}

export function fileTypeLabel(item: FileItem): string {
  if (item.directory) return 'Thư mục';
  const type = visualType(item);
  return ({ image: 'Hình ảnh', video: 'Video', audio: 'Âm thanh', pdf: 'PDF', word: 'Tài liệu Word', spreadsheet: 'Bảng tính', presentation: 'Trình chiếu', archive: 'Tệp nén', code: 'Mã nguồn', database: 'Cơ sở dữ liệu', text: 'Văn bản', file: 'Tệp' } as Record<FileVisualType, string>)[type];
}

export function infoRows(item: FileInfoItem): Array<{ label: string; value: string; detail?: string }> {
  return [
    { label: 'Loại', value: item.directory ? 'Thư mục' : item.extension ? `Tệp ${item.extension.replace(/^\./, '').toUpperCase()}` : 'Tệp' },
    { label: 'Dung lượng', value: formatBytes(item.size), detail: item.statisticsComplete === false ? 'Thống kê có thể chưa đầy đủ.' : undefined },
    ...(item.directory ? [{ label: 'Nội dung', value: `${item.fileCount} tệp · ${item.directoryCount} thư mục con` }] : []),
    { label: 'Cập nhật', value: formatDate(item.modifiedAt) },
    { label: 'Metadata', value: formatDate(item.metadataChangedAt) },
    { label: 'Quyền Unix', value: item.permissions || '–' },
    { label: 'Chủ sở hữu', value: `UID ${item.ownerUid} · GID ${item.ownerGid}` },
    { label: 'Định danh', value: item.identity || '–' },
  ];
}
