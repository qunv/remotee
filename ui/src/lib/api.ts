export interface RemoteeUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'operator' | 'viewer' | string;
  avatarUrl?: string;
}

export interface AuthResponse {
  user: RemoteeUser;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function currentLanguage(): string {
  return window.localStorage.getItem('remotee-language')
    ?? document.documentElement.lang
    ?? 'vi';
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, reauthRetried = false): Promise<T> {
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('Accept-Language')) {
    headers.set('Accept-Language', currentLanguage());
  }

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('Không thể kết nối đến máy chủ.', 0, 'NETWORK_ERROR');
  }

  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    if (response.status === 428 && payload.reauthRequired === true && !reauthRetried) {
      const requestReauthentication = window.RemoteeCommandBridge?.requestSecurityReauthentication;
      if (!requestReauthentication) {
        throw new ApiError('Không thể mở xác thực lại cho thao tác nhạy cảm.', response.status, 'REAUTH_UNAVAILABLE');
      }
      await requestReauthentication();
      return apiRequest<T>(path, options, true);
    }
    const message = typeof payload.error === 'string' ? payload.error : 'Yêu cầu không thành công.';
    const code = typeof payload.code === 'string' ? payload.code : '';
    throw new ApiError(message, response.status, code);
  }
  return payload as T;
}

export const authApi = {
  me: () => apiRequest<AuthResponse>('/api/auth/me'),
  login: (credentials: { username: string; password: string }) => apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  }),
};
