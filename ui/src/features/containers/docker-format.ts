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

export function formatDate(value: string | number | undefined): string {
  if (!value) return '–';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '–' : date.toLocaleString();
}

export function stackStateMeta(value: string): { label: string; className: string } {
  const states: Record<string, { label: string; className: string }> = {
    running: { label: 'Running', className: 'is-running' },
    partial: { label: 'Partial', className: 'is-partial' },
    stopped: { label: 'Stopped', className: 'is-stopped' },
    'not-created': { label: 'Not created', className: 'is-idle' },
  };
  return states[value] ?? { label: 'Unknown', className: 'is-idle' };
}

export function imageTags(image: DockerImage | null | undefined): string[] {
  return Array.isArray(image?.tags) ? image.tags.filter(Boolean) : [];
}

export function imageLabel(image: DockerImage | null | undefined): string {
  return imageTags(image)[0] || 'Untagged image';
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
