import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../../lib/api';
import type { FileTransferState } from '../file-transfer-model';
import type { UploadResponse } from '../files-api';
import { fileEndpoint, fileMutationsApi } from '../files-api';
import { confirmFileAction, fileToast } from '../files-feedback';
import { normalizeFilePath } from '../files-model';

type UploadSession = {
  paused: boolean;
  cancelled: boolean;
  xhr: XMLHttpRequest | null;
};

function relativePath(file: File): string {
  return String((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/^\/+/, '');
}

function parentPaths(files: File[]): string[] {
  const paths = new Set<string>();
  files.forEach((file) => {
    const parts = relativePath(file).split('/').filter(Boolean);
    parts.pop();
    for (let index = 1; index <= parts.length; index += 1) paths.add(parts.slice(0, index).join('/'));
  });
  return [...paths].sort((left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right));
}

async function uploadRequest(options: {
  volume: string;
  path: string;
  file: File;
  overwrite: boolean;
  session: UploadSession;
  onProgress: (loaded: number, total: number) => void;
  reauthRetried?: boolean;
}): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    options.session.xhr = xhr;
    xhr.open('POST', fileEndpoint('/api/files/upload', options.volume));
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept-Language', document.documentElement.lang || 'vi');
    xhr.upload.onprogress = (event) => options.onProgress(event.loaded, event.lengthComputable ? event.total : options.file.size);
    xhr.onerror = () => reject(new ApiError('Không thể kết nối đến máy chủ.', 0, 'NETWORK_ERROR'));
    xhr.onabort = () => reject(new DOMException('Upload interrupted', 'AbortError'));
    xhr.onload = async () => {
      const payload = (() => { try { return JSON.parse(xhr.responseText || '{}') as Record<string, unknown>; } catch { return {}; } })();
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as unknown as UploadResponse);
        return;
      }
      if (xhr.status === 428 && payload.reauthRequired === true && !options.reauthRetried) {
        try {
          await window.RemoteeCommandBridge?.requestSecurityReauthentication?.();
          resolve(await uploadRequest({ ...options, reauthRetried: true }));
        } catch (error) { reject(error); }
        return;
      }
      reject(new ApiError(typeof payload.error === 'string' ? payload.error : 'Upload không thành công.', xhr.status, typeof payload.code === 'string' ? payload.code : ''));
    };
    const form = new FormData();
    form.append('path', options.path);
    form.append('file', options.file);
    if (options.overwrite) form.append('overwrite', 'true');
    xhr.send(form);
  });
}

export function useFileUpload(options: { volume: string; currentPath: string; invalidate: () => Promise<unknown> }) {
  const [state, setState] = useState<FileTransferState | null>(null);
  const sessionRef = useRef<UploadSession | null>(null);

  const dismiss = () => { if (!state?.canCancel) setState(null); };
  const cancel = () => {
    const session = sessionRef.current;
    if (session) {
      session.cancelled = true;
      session.xhr?.abort();
    }
    setState((current) => current ? { ...current, status: 'cancelled', message: 'Đã huỷ quá trình tải lên.', canPause: false, canCancel: false } : null);
  };
  const pause = () => {
    const session = sessionRef.current;
    if (!session || state?.status !== 'running') return;
    session.paused = true;
    session.xhr?.abort();
    setState((current) => current ? { ...current, status: 'paused', message: 'Đã tạm dừng. Tệp hiện tại sẽ được tải lại khi tiếp tục.', canPause: false } : null);
  };
  const resume = () => {
    const session = sessionRef.current;
    if (!session || state?.status !== 'paused') return;
    session.paused = false;
    setState((current) => current ? { ...current, status: 'running', message: 'Đang tiếp tục tải lên…', canPause: true } : null);
  };

  const upload = useCallback(async (input: FileList | File[], targetPath = options.currentPath) => {
    const files = Array.from(input);
    if (!files.length || sessionRef.current) return;
    const session: UploadSession = { paused: false, cancelled: false, xhr: null };
    sessionRef.current = session;
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    let completedBytes = 0;
    setState({ kind: 'upload', status: 'running', title: `Tải lên ${files.length} tệp`, message: 'Đang chuẩn bị thư mục đích…', percent: 0, canPause: true, canCancel: true });
    try {
      for (const directory of parentPaths(files)) {
        const parts = directory.split('/');
        const name = parts.pop()!;
        const path = normalizeFilePath([targetPath, ...parts].filter(Boolean).join('/'));
        try { await fileMutationsApi.createDirectory(options.volume, path, name); }
        catch (error) { if (!(error instanceof ApiError && error.status === 409)) throw error; }
      }
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const relative = relativePath(file);
        const parts = relative.split('/').filter(Boolean);
        parts.pop();
        const path = normalizeFilePath([targetPath, ...parts].filter(Boolean).join('/'));
        let overwrite = false;
        let uploaded = false;
        while (!uploaded) {
          while (session.paused && !session.cancelled) await new Promise((resolve) => setTimeout(resolve, 100));
          if (session.cancelled) throw new DOMException('Upload cancelled', 'AbortError');
          setState((current) => current ? { ...current, status: 'running', currentItem: relative, message: `Đang tải ${index + 1}/${files.length}: ${relative}`, canPause: true } : null);
          try {
            await uploadRequest({
              volume: options.volume,
              path,
              file,
              overwrite,
              session,
              onProgress: (loaded) => setState((current) => current ? { ...current, percent: totalBytes ? Math.min(99, ((completedBytes + loaded) / totalBytes) * 100) : ((index + 1) / files.length) * 100 } : null),
            });
            uploaded = true;
          } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError' && session.paused) continue;
            if (error instanceof ApiError && error.status === 409 && !overwrite) {
              overwrite = await confirmFileAction({ title: 'Tệp đã tồn tại', message: `“${file.name}” đã tồn tại tại thư mục đích.`, detail: 'Bản hiện tại sẽ được lưu vào lịch sử phiên bản trước khi ghi đè.', confirmText: 'Ghi đè tệp', tone: 'warning' });
              if (overwrite) continue;
            }
            throw error;
          }
        }
        completedBytes += file.size;
      }
      setState({ kind: 'upload', status: 'ready', title: 'Upload hoàn tất', message: `Đã tải lên ${files.length} tệp.`, percent: 100, canPause: false, canCancel: false });
      fileToast(`Đã tải lên ${files.length} tệp.`, 'success');
      await options.invalidate();
    } catch (error) {
      if (session.cancelled || (error instanceof DOMException && error.name === 'AbortError')) {
        setState((current) => current ? { ...current, status: 'cancelled', message: 'Đã huỷ quá trình tải lên.', canPause: false, canCancel: false } : null);
      } else {
        const message = error instanceof Error ? error.message : 'Upload không thành công.';
        setState((current) => current ? { ...current, status: 'failed', message, canPause: false, canCancel: false } : null);
        fileToast(message);
      }
    } finally {
      sessionRef.current = null;
    }
  }, [options]);

  return { state, active: Boolean(state?.canCancel), upload, pause, resume, cancel, dismiss };
}
