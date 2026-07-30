import { apiRequest } from '../../lib/api';

export type AccessRole = 'admin' | 'operator' | 'viewer';

export interface AccessUser {
  id: number;
  username: string;
  displayName: string;
  role: AccessRole;
  active: boolean;
  status: 'active' | 'disabled' | string;
  dateOfBirth: string;
  hometown: string;
  description: string;
  education: string;
  siteKeys: string[];
  createdAt: string;
  updatedAt: string;
  avatarUrl: string;
  coverUrl: string;
}

export interface ManagedSite {
  id: number;
  siteKey: string;
  displayName: string;
  url: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserEditorInput {
  username?: string;
  displayName: string;
  password: string;
  role: AccessRole;
  active: boolean;
  dateOfBirth: string;
  hometown: string;
  description: string;
  education: string;
  siteKeys: string[];
}

export interface SiteEditorInput {
  siteKey?: string;
  displayName: string;
  url: string;
  active: boolean;
}

export const accessApi = {
  users: () => apiRequest<{ items: AccessUser[] }>('/api/users'),
  sites: () => apiRequest<{ items: ManagedSite[] }>('/api/sites'),
  createUser: (input: UserEditorInput) => apiRequest<{ user: AccessUser }>('/api/users', {
    method: 'POST', body: JSON.stringify(input),
  }),
  updateUser: (id: number, input: UserEditorInput) => apiRequest<{ user: AccessUser }>(`/api/users/${id}`, {
    method: 'PUT', body: JSON.stringify(input),
  }),
  deleteUser: (id: number) => apiRequest<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),
  createSite: (input: SiteEditorInput) => apiRequest<{ site: ManagedSite }>('/api/sites', {
    method: 'POST', body: JSON.stringify(input),
  }),
  updateSite: (id: number, input: SiteEditorInput) => apiRequest<{ site: ManagedSite }>(`/api/sites/${id}`, {
    method: 'PUT', body: JSON.stringify(input),
  }),
  deleteSite: (id: number) => apiRequest<{ ok: boolean }>(`/api/sites/${id}`, { method: 'DELETE' }),
};
