import type { StandaloneTranslate } from '../i18n/useStandaloneI18n';
import type { DockerImage, StackSummary } from './docker-api';

export const dockerViewStorageKey = 'remotee-docker-view';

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

export function formatDate(value: string | number | undefined, format: (value: unknown, options?: Intl.DateTimeFormatOptions) => string): string {
  if (!value) return '–';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '–' : format(date, { dateStyle: 'medium', timeStyle: 'short' });
}

export function stackStateMeta(value: string, tx: StandaloneTranslate): { label: string; className: string } {
  const states: Record<string, { label: string; className: string }> = {
    running: { label: tx('docker.stateRunning', 'Đang chạy', 'Running'), className: 'is-running' },
    partial: { label: tx('docker.statePartial', 'Chạy một phần', 'Partially running'), className: 'is-partial' },
    stopped: { label: tx('docker.stateStopped', 'Đã dừng', 'Stopped'), className: 'is-stopped' },
    'not-created': { label: tx('docker.stateNotCreated', 'Chưa deploy', 'Not deployed'), className: 'is-idle' },
  };
  return states[value] ?? { label: tx('docker.stateUnknown', 'Không xác định', 'Unknown'), className: 'is-idle' };
}

export function containerStateLabel(value: string, tx: StandaloneTranslate): string {
  const labels: Record<string, string> = {
    running: tx('docker.stateRunning', 'Đang chạy', 'Running'),
    exited: tx('docker.stateExited', 'Đã thoát', 'Exited'),
    dead: tx('docker.stateDead', 'Không phản hồi', 'Dead'),
    created: tx('docker.stateCreated', 'Đã tạo', 'Created'),
    paused: tx('docker.statePaused', 'Tạm dừng', 'Paused'),
    restarting: tx('docker.stateRestarting', 'Đang khởi động lại', 'Restarting'),
    removing: tx('docker.stateRemoving', 'Đang xoá', 'Removing'),
    unknown: tx('docker.stateUnknown', 'Không xác định', 'Unknown'),
  };
  return labels[value.toLowerCase()] ?? value;
}

export function imageTags(image: DockerImage | null | undefined): string[] {
  return Array.isArray(image?.tags) ? image.tags.filter(Boolean) : [];
}

export function imageLabel(image: DockerImage | null | undefined, tx?: StandaloneTranslate): string {
  return imageTags(image)[0] || (tx ? tx('docker.untaggedImage', 'Image chưa gắn tag', 'Untagged image') : 'Untagged image');
}

export function splitImageTag(reference = ''): { repository: string; tag: string } {
  const lastSlash = reference.lastIndexOf('/');
  const lastColon = reference.lastIndexOf(':');
  return lastColon > lastSlash
    ? { repository: reference.slice(0, lastColon), tag: reference.slice(lastColon + 1) }
    : { repository: reference, tag: 'latest' };
}

export function portText(ports: Array<{ IP?: string; PrivatePort: number; PublicPort?: number; Type: string }>): string {
  if (!ports.length) return '–';
  return ports.slice(0, 3).map((port) => port.PublicPort
    ? `${port.IP || '0.0.0.0'}:${port.PublicPort} → ${port.PrivatePort}/${port.Type}`
    : `${port.PrivatePort}/${port.Type}`).join('\n');
}

export function matchesStackFilter(stack: StackSummary, filter: string): boolean {
  if (filter === 'attention') return ['partial', 'stopped', 'not-created'].includes(stack.state) || Boolean(stack.hasPendingVersion);
  if (filter === 'running') return stack.state === 'running';
  if (filter === 'stopped') return ['stopped', 'not-created'].includes(stack.state);
  if (filter === 'pending') return Boolean(stack.hasPendingVersion);
  return true;
}
