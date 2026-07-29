import type { FileItem } from '../files-api';
import { useFileArchive } from './useFileArchive';
import { useFileUpload } from './useFileUpload';

export type { FileTransferState } from '../file-transfer-model';

export function useFileTransfer(options: { volume: string; currentPath: string; invalidate: () => Promise<unknown> }) {
  const upload = useFileUpload(options);
  const archive = useFileArchive({ volume: options.volume, blocked: upload.active });
  const state = upload.state ?? archive.state;

  return {
    state,
    upload: (input: FileList | File[], targetPath?: string) => {
      archive.dismiss();
      return upload.upload(input, targetPath);
    },
    archive: (item: FileItem) => {
      upload.dismiss();
      return archive.archive(item);
    },
    pause: upload.pause,
    resume: upload.resume,
    cancel: state?.kind === 'archive' ? archive.cancel : upload.cancel,
    dismiss: state?.kind === 'archive' ? archive.dismiss : upload.dismiss,
  };
}
