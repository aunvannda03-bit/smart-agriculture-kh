// Typed client for the Smart Agriculture API.
// The access token lives in memory only; the refresh token is an httpOnly cookie the browser manages.
// With no VITE_API_URL the app runs in demo mode with no network calls.

export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export const apiEnabled = API_URL.length > 0;
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

export type Role = 'farmer' | 'officer' | 'moderator' | 'admin' | 'super_admin';
export type ConsentType = 'terms_privacy' | 'ai_personalization' | 'location';
export interface ConsentState { granted: boolean; version: string; at: string }
export interface Profile {
  provinceCode: string | null; district: string | null; commune: string | null; village: string | null;
  landAreaHa: number | null; soilType: string | null; waterSources: string[]; farmingTypes: string[];
  latitude: number | null; longitude: number | null;
}
export interface Me {
  user: { id: string; phone: string | null; email: string | null; displayName: string | null; lang: 'km' | 'en'; role: Role; isDemo: boolean; createdAt: string };
  profile: Profile | null;
  consents: Record<ConsentType, ConsentState | null>;
  permissions: string[];
}
export interface ApiTask { id: string; title: string; category: 'crop' | 'livestock' | 'water' | 'fish' | 'custom'; dueDate: string | null; dueTime: string | null; done: boolean }
export interface AdminUser { id: string; phone: string | null; email: string | null; displayName: string | null; role: Role; status: 'active' | 'suspended'; isDemo: boolean; provinceCode: string | null; createdAt: string }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) { super(message ?? code); }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
export const setAccessToken = (t: string | null) => { accessToken = t; };
export const hasAccessToken = () => accessToken !== null;

async function raw(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  try {
    return await fetch(`${API_URL}/api/v1${path}`, { ...init, headers, credentials: 'include' });
  } catch {
    throw new ApiError(0, 'network_error');
  }
}

/** Exchange the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await raw('/auth/refresh', { method: 'POST' });
      if (!res.ok) { accessToken = null; return false; }
      accessToken = (await res.json()).accessToken;
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const res = await raw(path, init);
  if (res.status === 401 && retry && !path.startsWith('/auth/') && (await refreshSession())) return request<T>(path, init, false);
  const body = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'request_failed', body?.message);
  return body as T;
}

const json = (method: string, data?: unknown): RequestInit => ({ method, body: data === undefined ? undefined : JSON.stringify(data) });

export const api = {
  requestOtp: (phone: string, lang: 'km' | 'en') =>
    request<{ phone: string; expiresInSec: number; resendInSec: number; devCode?: string }>('/auth/otp/request', json('POST', { phone, lang })),
  async verifyOtp(phone: string, code: string) {
    const r = await request<{ accessToken: string; isNewUser: boolean; needsOnboarding: boolean }>('/auth/otp/verify', json('POST', { phone, code }));
    accessToken = r.accessToken;
    return r;
  },
  async googleSignIn(credential: string) {
    const r = await request<{ accessToken: string; isNewUser: boolean; needsOnboarding: boolean }>('/auth/google', json('POST', { credential }));
    accessToken = r.accessToken;
    return r;
  },
  async logout() {
    try { await request('/auth/logout', json('POST')); } finally { accessToken = null; }
  },
  me: () => request<Me>('/me'),
  updateAccount: (data: { displayName?: string; lang?: 'km' | 'en' }) => request<Me>('/me', json('PATCH', data)),
  onboarding: (data: Record<string, unknown>) => request<Me>('/me/onboarding', json('POST', data)),
  updateProfile: (data: Record<string, unknown>) => request<Me>('/me/profile', json('PUT', data)),
  setConsent: (type: ConsentType, granted: boolean) => request<{ consents: Me['consents'] }>('/me/consents', json('POST', { type, granted })),
  tasks: () => request<{ tasks: ApiTask[] }>('/me/tasks'),
  addTask: (data: Partial<ApiTask> & { title: string }) => request<{ task: ApiTask }>('/me/tasks', json('POST', data)),
  updateTask: (id: string, data: Partial<ApiTask>) => request<{ task: ApiTask }>(`/me/tasks/${id}`, json('PATCH', data)),
  deleteTask: (id: string) => request<{ ok: true }>(`/me/tasks/${id}`, json('DELETE')),
  async exportData(): Promise<Blob> {
    const res = await raw('/me/export');
    if (res.status === 401 && (await refreshSession())) return api.exportData();
    if (!res.ok) throw new ApiError(res.status, 'export_failed');
    return res.blob();
  },
  async deleteAccount(confirm: string) {
    await request('/me', json('DELETE', { confirm }));
    accessToken = null;
  },
  adminUsers: (q = '') => request<{ total: number; users: AdminUser[] }>(`/admin/users?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  setRole: (id: string, role: Role) => request<{ id: string; role: Role }>(`/admin/users/${id}/role`, json('PATCH', { role })),
};
