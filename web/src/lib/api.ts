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
export type Recurrence = 'none' | 'daily' | 'weekly';
export interface ApiTask { id: string; title: string; category: 'crop' | 'livestock' | 'water' | 'fish' | 'custom'; dueDate: string | null; dueTime: string | null; recurrence: Recurrence; cropCycleId: string | null; done: boolean }
export type AdviceCode = 'rain_no_spray' | 'wind_no_spray' | 'heat' | 'heavy_rain' | 'dry_spell';
export interface Weather {
  source: string; sourceUrl: string; fetchedAt: string;
  current: { time: string; tempC: number; feelsC: number | null; humidity: number | null; precipMm: number | null; windKmh: number | null; code: number | null };
  hourly: { time: string; tempC: number; rainProb: number | null; precipMm: number | null }[];
  daily: { date: string; code: number | null; maxC: number; minC: number; rainMm: number | null; rainProb: number | null; windMaxKmh: number | null }[];
  past7dRainMm: number | null;
  location: { basis: 'farm_gps' | 'province'; provinceCode: string | null };
  advice: AdviceCode[];
}
export type WaterSourceType = 'pond' | 'well' | 'canal' | 'reservoir' | 'river' | 'rain_tank' | 'other';
export type EquipmentType = 'pump' | 'drip' | 'sprinkler' | 'hose' | 'other';
export interface WaterSource { id: string; type: WaterSourceType; name: string; capacityM3: number | null; notes: string | null }
export interface Equipment { id: string; type: EquipmentType; name: string; flowM3PerHour: number | null; power: string | null }
export interface IrrigationLog { id: string; irrigatedOn: string; cropCycleId: string | null; sourceId: string | null; equipmentId: string | null; hours: number | null; volumeM3: number | null; volumeEstimated: boolean; notes: string | null }
export type EcMethod = 'saturated_paste' | '1:5' | '1:2.5' | 'other';
export interface SoilTest {
  id: string; sampledOn: string; lab: string | null; ph: number | null; phMethod: string | null; ecDsM: number | null; ecMethod: EcMethod | null;
  nitrogen: string | null; phosphorus: string | null; potassium: string | null; organicMatterPct: number | null; texture: string | null; notes: string | null;
  interpretation: { phClass: string | null; lowNutrientAvailability: boolean; ecClass: string | null; ecNotClassified: boolean };
}
export interface AdminUser { id: string; phone: string | null; email: string | null; displayName: string | null; role: Role; status: 'active' | 'suspended'; isDemo: boolean; provinceCode: string | null; createdAt: string }

export type CycleStatus = 'planned' | 'growing' | 'harvested' | 'failed';
export interface CropCycle { id: string; plotId: string | null; crop: string; variety: string | null; areaHa: number | null; status: CycleStatus; plantedOn: string | null; expectedHarvestOn: string | null; harvestedOn: string | null; yieldKg: number | null; notes: string | null }
export type Species = 'cattle' | 'buffalo' | 'pig' | 'chicken' | 'duck' | 'goose' | 'goat' | 'sheep' | 'fish' | 'shrimp' | 'other';
export interface AnimalGroup { id: string; species: Species; name: string; breed: string | null; headCount: number; pondAreaM2: number | null; startedOn: string | null; active: boolean; notes: string | null }
export type EventType = 'vaccination' | 'treatment' | 'illness' | 'mortality' | 'birth' | 'purchase' | 'sale' | 'weight' | 'feed' | 'water_quality' | 'note';
export interface AnimalEvent { id: string; groupId: string; type: EventType; eventDate: string; count: number | null; countChange: number; quantity: number | null; details: string | null }
export type Currency = 'KHR' | 'USD';
export type TxCategory = 'seed' | 'fertilizer' | 'pesticide' | 'labor' | 'machinery' | 'feed' | 'veterinary' | 'irrigation' | 'transport' | 'land' | 'equipment' | 'other_expense' | 'harvest_sale' | 'livestock_sale' | 'other_income';
export interface Transaction { id: string; kind: 'income' | 'expense'; category: TxCategory; amount: number; currency: Currency; occurredOn: string; cropCycleId: string | null; animalGroupId: string | null; note: string | null }
export interface FinanceSummary {
  totals: Partial<Record<Currency, { income: number; expense: number; profit: number }>>;
  byCategory: { currency: Currency; kind: 'income' | 'expense'; category: TxCategory; total: number; count: number }[];
}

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
  tasks: (q = '') => request<{ tasks: ApiTask[] }>(`/me/tasks${q}`),
  addTask: (data: Partial<ApiTask> & { title: string }) => request<{ task: ApiTask }>('/me/tasks', json('POST', data)),
  updateTask: (id: string, data: Partial<ApiTask>) => request<{ task: ApiTask; next: ApiTask | null }>(`/me/tasks/${id}`, json('PATCH', data)),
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
  cycles: () => request<{ cycles: CropCycle[] }>('/me/crop-cycles'),
  addCycle: (d: Partial<CropCycle> & { crop: string }) => request<{ cycle: CropCycle }>('/me/crop-cycles', json('POST', d)),
  updateCycle: (id: string, d: Partial<CropCycle>) => request<{ cycle: CropCycle }>(`/me/crop-cycles/${id}`, json('PATCH', d)),
  deleteCycle: (id: string) => request<{ ok: true }>(`/me/crop-cycles/${id}`, json('DELETE')),
  groups: () => request<{ groups: AnimalGroup[] }>('/me/animal-groups'),
  addGroup: (d: Partial<AnimalGroup> & { species: Species; name: string; headCount: number }) => request<{ group: AnimalGroup }>('/me/animal-groups', json('POST', d)),
  deleteGroup: (id: string) => request<{ ok: true }>(`/me/animal-groups/${id}`, json('DELETE')),
  events: (groupId: string) => request<{ events: AnimalEvent[] }>(`/me/animal-groups/${groupId}/events`),
  addEvent: (groupId: string, d: Partial<AnimalEvent> & { type: EventType; eventDate: string }) => request<{ event: AnimalEvent; group: AnimalGroup }>(`/me/animal-groups/${groupId}/events`, json('POST', d)),
  deleteEvent: (id: string) => request<{ ok: true }>(`/me/animal-events/${id}`, json('DELETE')),
  transactions: (q: string) => request<{ transactions: Transaction[] }>(`/me/transactions${q}`),
  addTransaction: (d: Omit<Transaction, 'id' | 'animalGroupId' | 'cropCycleId' | 'note'> & { cropCycleId?: string | null; note?: string | null }) => request<{ transaction: Transaction }>('/me/transactions', json('POST', d)),
  deleteTransaction: (id: string) => request<{ ok: true }>(`/me/transactions/${id}`, json('DELETE')),
  financeSummary: (q: string) => request<FinanceSummary>(`/me/finance/summary${q}`),
  async financeCsv(q: string): Promise<Blob> {
    const res = await raw(`/me/finance/export.csv${q}`);
    if (res.status === 401 && (await refreshSession())) return api.financeCsv(q);
    if (!res.ok) throw new ApiError(res.status, 'export_failed');
    return res.blob();
  },
  weather: () => request<Weather>('/me/weather'),
  waterSources: () => request<{ sources: WaterSource[] }>('/me/water-sources'),
  addWaterSource: (d: Omit<WaterSource, 'id' | 'notes'> & { notes?: string | null }) => request<{ source: WaterSource }>('/me/water-sources', json('POST', d)),
  deleteWaterSource: (id: string) => request<{ ok: true }>(`/me/water-sources/${id}`, json('DELETE')),
  equipment: () => request<{ equipment: Equipment[] }>('/me/irrigation-equipment'),
  addEquipment: (d: Omit<Equipment, 'id'>) => request<{ equipment: Equipment }>('/me/irrigation-equipment', json('POST', d)),
  deleteEquipment: (id: string) => request<{ ok: true }>(`/me/irrigation-equipment/${id}`, json('DELETE')),
  irrigationLogs: () => request<{ logs: IrrigationLog[]; last30Days: { volumeM3: number; hours: number; count: number } }>('/me/irrigation-logs'),
  addIrrigationLog: (d: Partial<IrrigationLog> & { irrigatedOn: string }) => request<{ log: IrrigationLog }>('/me/irrigation-logs', json('POST', d)),
  deleteIrrigationLog: (id: string) => request<{ ok: true }>(`/me/irrigation-logs/${id}`, json('DELETE')),
  soilTests: () => request<{ tests: SoilTest[] }>('/me/soil-tests'),
  addSoilTest: (d: Record<string, unknown>) => request<{ test: SoilTest }>('/me/soil-tests', json('POST', d)),
  deleteSoilTest: (id: string) => request<{ ok: true }>(`/me/soil-tests/${id}`, json('DELETE')),
  adminUsers: (q = '') => request<{ total: number; users: AdminUser[] }>(`/admin/users?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  setRole: (id: string, role: Role) => request<{ id: string; role: Role }>(`/admin/users/${id}/role`, json('PATCH', { role })),
};
