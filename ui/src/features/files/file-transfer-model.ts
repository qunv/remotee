export type FileTransferState = {
  kind: 'upload' | 'archive';
  status: 'running' | 'paused' | 'ready' | 'failed' | 'cancelled';
  title: string;
  message: string;
  percent: number;
  currentItem?: string;
  canPause: boolean;
  canCancel: boolean;
  downloadUrl?: string;
  downloadName?: string;
};
