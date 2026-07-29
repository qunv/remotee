import { useCallback, useRef, useState } from 'react';
import type { FileTransferState } from '../file-transfer-model';
import type { ArchiveJob, FileItem } from '../files-api';
import { fileMutationsApi } from '../files-api';
import { fileToast } from '../files-feedback';

export function useFileArchive(options: { volume: string; blocked: boolean }) {
  const [state, setState] = useState<FileTransferState | null>(null);
  const archiveId = useRef('');

  const dismiss = () => { if (!state?.canCancel) setState(null); };
  const cancel = async () => {
    if (!archiveId.current) return;
    await fileMutationsApi.cancelArchive(archiveId.current);
    setState((current) => current ? { ...current, status: 'cancelled', message: 'Đã huỷ quá trình nén.', canCancel: false } : null);
  };

  const archive = useCallback(async (item: FileItem) => {
    if (options.blocked || state?.canCancel) {
      fileToast('Hãy hoàn tất hoặc huỷ tiến trình hiện tại trước.');
      return;
    }
    try {
      const created = await fileMutationsApi.startArchive(options.volume, item.path);
      archiveId.current = created.job.id;
      const apply = (job: ArchiveJob) => setState({
        kind: 'archive',
        status: job.ready ? 'ready' : job.phase === 'failed' ? 'failed' : job.phase === 'cancelled' ? 'cancelled' : 'running',
        title: `Nén ${item.name}`,
        message: job.message,
        percent: job.percent,
        currentItem: job.currentItem,
        canPause: false,
        canCancel: job.cancellable,
        downloadUrl: job.ready ? fileMutationsApi.archiveDownloadUrl(job.id) : undefined,
        downloadName: job.downloadName,
      });
      apply(created.job);
      let job = created.job;
      while (!job.ready && job.cancellable && !['failed', 'cancelled'].includes(job.phase)) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const result = await fileMutationsApi.archiveStatus(job.id);
        job = result.job;
        apply(job);
      }
      if (job.ready) fileToast('Tệp ZIP đã sẵn sàng để tải xuống.', 'success');
      else if (job.phase === 'failed') fileToast(job.message || 'Không thể nén thư mục.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không thể bắt đầu nén thư mục.';
      setState({ kind: 'archive', status: 'failed', title: `Nén ${item.name}`, message, percent: 0, canPause: false, canCancel: false });
      fileToast(message);
    }
  }, [options, state?.canCancel]);

  return { state, active: Boolean(state?.canCancel), archive, cancel, dismiss };
}
