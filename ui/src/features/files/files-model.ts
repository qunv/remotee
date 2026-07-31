import type { FileInfoItem, FileItem } from './files-api';
import { fileFormatDate, fileTx } from './files-i18n';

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
  return Number.isNaN(date.getTime()) ? '–' : fileFormatDate(date);
}

export function fileTypeLabel(item: FileItem): string {
  if (item.directory) return fileTx('files.typeFolder', 'Thư mục', 'Folder');
  const type = visualType(item);
  const labels: Record<FileVisualType, string> = {
    folder: fileTx('files.typeFolder', 'Thư mục', 'Folder'),
    image: fileTx('files.typeImage', 'Hình ảnh', 'Image'),
    video: fileTx('files.typeVideo', 'Video', 'Video'),
    audio: fileTx('files.typeAudio', 'Âm thanh', 'Audio'),
    pdf: 'PDF',
    word: fileTx('files.typeWord', 'Tài liệu Word', 'Word document'),
    spreadsheet: fileTx('files.typeSpreadsheet', 'Bảng tính', 'Spreadsheet'),
    presentation: fileTx('files.typePresentation', 'Trình chiếu', 'Presentation'),
    archive: fileTx('files.typeArchive', 'Tệp nén', 'Archive'),
    code: fileTx('files.typeCode', 'Mã nguồn', 'Source code'),
    database: fileTx('files.typeDatabase', 'Cơ sở dữ liệu', 'Database'),
    text: fileTx('files.typeText', 'Văn bản', 'Text'),
    file: fileTx('files.typeFile', 'Tệp', 'File'),
  };
  return labels[type];
}

export function infoRows(item: FileInfoItem): Array<{ label: string; value: string; detail?: string }> {
  return [
    { label: fileTx('files.infoType', 'Loại', 'Type'), value: item.directory ? fileTx('files.typeFolder', 'Thư mục', 'Folder') : item.extension ? fileTx('files.extensionFile', 'Tệp {{extension}}', '{{extension}} file', { extension: item.extension.replace(/^\./, '').toUpperCase() }) : fileTx('files.typeFile', 'Tệp', 'File') },
    { label: fileTx('files.infoSize', 'Dung lượng', 'Size'), value: formatBytes(item.size), detail: item.statisticsComplete === false ? fileTx('files.statisticsIncomplete', 'Thống kê có thể chưa đầy đủ.', 'Statistics may be incomplete.') : undefined },
    ...(item.directory ? [{ label: fileTx('files.infoContents', 'Nội dung', 'Contents'), value: fileTx('files.folderContents', '{{files}} tệp · {{folders}} thư mục con', '{{files}} files · {{folders}} subfolders', { files: item.fileCount, folders: item.directoryCount }) }] : []),
    { label: fileTx('files.infoUpdated', 'Cập nhật', 'Updated'), value: formatDate(item.modifiedAt) },
    { label: 'Metadata', value: formatDate(item.metadataChangedAt) },
    { label: fileTx('files.infoUnixPermissions', 'Quyền Unix', 'Unix permissions'), value: item.permissions || '–' },
    { label: fileTx('files.infoOwner', 'Chủ sở hữu', 'Owner'), value: `UID ${item.ownerUid} · GID ${item.ownerGid}` },
    { label: fileTx('files.infoIdentity', 'Định danh', 'Identity'), value: item.identity || '–' },
  ];
}
