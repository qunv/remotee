export type FilesTranslate = (key: string, vi: string, en: string, params?: Record<string, unknown>) => string;

export const fileTx: FilesTranslate = (key, vi, en, params = {}) => {
  const language = window.RemoteeI18n?.getLanguage?.() === 'en' || document.documentElement.lang === 'en' ? 'en' : 'vi';
  const fallback = language === 'en' ? en : vi;
  return window.RemoteeI18n?.t?.(key, params, { defaultValue: fallback, language }) ?? fallback.replace(/\{\{\s*([\w.-]+)\s*\}\}/gu, (_, name) => String(params[name] ?? ''));
};

export function fileFormatDate(value: unknown, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  const language = window.RemoteeI18n?.getLanguage?.() === 'en' ? 'en' : 'vi';
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return '–';
  return window.RemoteeI18n?.formatDate?.(date, options, language) ?? new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'vi-VN', options).format(date);
}

export function archiveStatusMessage(job: { phase: string; processedFiles: number; totalFiles: number; message?: string }): string {
  if (job.phase === 'queued') return fileTx('files.archiveQueued', 'Đang chờ nén thư mục…', 'Waiting to archive the folder…');
  if (job.phase === 'scanning') return fileTx('files.archiveScanning', 'Đang quét nội dung thư mục…', 'Scanning folder contents…');
  if (job.phase === 'compressing') return job.totalFiles > 0
    ? fileTx('files.archiveCompressingProgress', 'Đang nén {{processed}}/{{total}} tệp', 'Archiving {{processed}}/{{total}} files', { processed: job.processedFiles, total: job.totalFiles })
    : fileTx('files.archiveCompressing', 'Đang nén ZIP…', 'Creating ZIP archive…');
  if (job.phase === 'ready') return fileTx('files.archiveReady', 'Đã nén xong. Đang chuyển ZIP tới trình duyệt…', 'Archive complete. Sending the ZIP to the browser…');
  if (job.phase === 'cancelled') return fileTx('files.archiveCancelled', 'Đã huỷ quá trình nén thư mục.', 'Folder archive cancelled.');
  if (job.phase === 'failed') return fileTx('files.archiveFailed', 'Không thể nén thư mục.', 'Unable to archive the folder.');
  return job.message || fileTx('common.loading', 'Đang tải…', 'Loading…');
}
