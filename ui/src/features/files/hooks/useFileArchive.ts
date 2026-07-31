import { useCallback, useRef, useState } from 'react';
import type { FileTransferState } from '../file-transfer-model';
import type { ArchiveJob, FileItem } from '../files-api';
import { fileMutationsApi } from '../files-api';
import { fileToast } from '../files-feedback';
import { archiveStatusMessage, fileTx } from '../files-i18n';

export function useFileArchive(options: { volume: string; blocked: boolean }) {
  const [state, setState] = useState<FileTransferState | null>(null);
  const archiveId = useRef('');

  const dismiss = () => { if (!state?.canCancel) setState(null); };
  const cancel = async () => {
    if (!archiveId.current) return;
    await fileMutationsApi.cancelArchive(archiveId.current);
    setState((current) => current ? { ...current, status: 'cancelled', message: fileTx('files.archiveCancelled', 'Đã huỷ quá trình nén.', 'Archive cancelled.'), canCancel: false } : null);
  };

  const archive = useCallback(async (item: FileItem) => {
    if (options.blocked || state?.canCancel) {
      fileToast(fileTx('files.finishCurrentTransfer', 'Hãy hoàn tất hoặc huỷ tiến trình hiện tại trước.', 'Finish or cancel the current transfer first.'));
      return;
    }
    try {
      const created = await fileMutationsApi.startArchive(options.volume, item.path);
      archiveId.current = created.job.id;
      const apply = (job: ArchiveJob) => setState({
        kind: 'archive',
        status: job.ready ? 'ready' : job.phase === 'failed' ? 'failed' : job.phase === 'cancelled' ? 'cancelled' : 'running',
        title: fileTx('files.archiveTitle', 'Nén {{name}}', 'Archive {{name}}', { name: item.name }),
        message: archiveStatusMessage(job),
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
      if (job.ready) fileToast(fileTx('files.zipReady', 'Tệp ZIP đã sẵn sàng để tải xuống.', 'The ZIP file is ready to download.'), 'success');
      else if (job.phase === 'failed') fileToast(archiveStatusMessage(job));
    } catch (error) {
      const message = error instanceof Error ? error.message : fileTx('files.archiveStartFailed', 'Không thể bắt đầu nén thư mục.', 'Unable to start archiving the folder.');
      setState({ kind: 'archive', status: 'failed', title: fileTx('files.archiveTitle', 'Nén {{name}}', 'Archive {{name}}', { name: item.name }), message, percent: 0, canPause: false, canCancel: false });
      fileToast(message);
    }
  }, [options, state?.canCancel]);

  return { state, active: Boolean(state?.canCancel), archive, cancel, dismiss };
}
