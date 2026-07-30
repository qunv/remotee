import { apiRequest } from '../../lib/api';

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  details?: unknown;
  createdAt: string;
}

export interface AuditIntegrity {
  valid: boolean;
  entryCount: number;
  headHash: string;
}

export const activityApi = {
  events: () => apiRequest<{ items: AuditEvent[] }>('/api/audit'),
  integrity: () => apiRequest<AuditIntegrity>('/api/security/audit-integrity'),
};
