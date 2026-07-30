import { apiRequest } from '../../lib/api';
import type { AuditEvent } from '../activity/activity-api';
import type { ChatConversationsResponse } from '../chat/chat-api';
import type { ContainerListResponse } from '../containers/docker-api';
import type { FileSearchResponse } from '../files/files-api';
import type { MembersResponse } from '../members/members-api';

export const commandPaletteKeys = {
  root: ['command-palette'] as const,
  containers: ['command-palette', 'containers'] as const,
  members: ['command-palette', 'members'] as const,
  conversations: ['command-palette', 'conversations'] as const,
  audit: ['command-palette', 'audit'] as const,
  files: (query: string) => ['command-palette', 'files', query] as const,
};

export const commandPaletteApi = {
  containers: (signal?: AbortSignal) => apiRequest<ContainerListResponse>('/api/docker/containers', { signal }),
  members: (signal?: AbortSignal) => apiRequest<MembersResponse>('/api/profiles', { signal }),
  conversations: (signal?: AbortSignal) => apiRequest<ChatConversationsResponse>('/api/chat/conversations', { signal }),
  audit: (signal?: AbortSignal) => apiRequest<{ items: AuditEvent[] }>('/api/audit', { signal }),
  files: (query: string, signal?: AbortSignal) => apiRequest<FileSearchResponse>(`/api/files/search?${new URLSearchParams({ q: query, limit: '24' })}`, { signal }),
};
