import { CheckCircle2, Download, Pause, Play, X, XCircle } from 'lucide-react';
import type { FileTransferState } from '../hooks/useFileTransfer';

export function TransferPanel({ state, onPause, onResume, onCancel, onDismiss }: {
  state: FileTransferState | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onDismiss: () => void;
}) {
  if (!state) return null;
  return <aside id="react-file-transfer-panel" className={`react-file-transfer-panel is-${state.status}`} aria-live="polite">
    <header><div><p className="eyebrow">{state.kind === 'upload' ? 'FILE UPLOAD' : 'ZIP ARCHIVE'}</p><h4>{state.title}</h4></div>{!state.canCancel ? <button className="icon-button" type="button" onClick={onDismiss} aria-label="Ẩn tiến trình"><X /></button> : null}</header>
    <div className="react-transfer-message"><span>{state.status === 'ready' ? <CheckCircle2 /> : state.status === 'failed' || state.status === 'cancelled' ? <XCircle /> : null}</span><div><strong>{state.message}</strong>{state.currentItem ? <small>{state.currentItem}</small> : null}</div></div>
    <div className="react-transfer-track"><span style={{ width: `${Math.max(0, Math.min(100, state.percent))}%` }} /></div>
    <div className="react-transfer-meta"><span>{Math.round(state.percent)}%</span><div>{state.kind === 'upload' && state.status === 'running' && state.canPause ? <button className="button button-secondary button-small" type="button" onClick={onPause}><Pause /> Tạm dừng</button> : null}{state.kind === 'upload' && state.status === 'paused' ? <button className="button button-primary button-small" type="button" onClick={onResume}><Play /> Tiếp tục</button> : null}{state.downloadUrl ? <a className="button button-primary button-small" href={state.downloadUrl} download={state.downloadName}><Download /> Tải ZIP</a> : null}{state.canCancel ? <button className="button button-danger button-small" type="button" onClick={() => void onCancel()}><X /> Huỷ</button> : null}</div></div>
  </aside>;
}
