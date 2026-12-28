// Typed client for the Smart Agriculture API.
// The access token lives in memory only; the refresh token is an httpOnly cookie the browser manages.
// Three modes:
// - server: VITE_API_URL set — the Fastify API (server/).
// - Firebase: no server, Firebase configured — the same API answered from Cloud Firestore (lib/cloud),
//   like the Digital Care app. Nothing to host.
// - demo: neither — sample data on the device, no accounts.
import type { AgriStats } from '../data/agriStats';
import { firebaseEnabled } from './firebase';

export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export const serverMode = API_URL.length > 0;
export const cloudMode = !serverMode && firebaseEnabled;
/** Accounts are available (server or Firebase). */
export const apiEnabled = serverMode || cloudMode;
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
  location: { basis: 'farm_gps' | 'province'; provinceCode: string | null; lat?: number | null; lng?: number | null };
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

export type DocCategory = 'legal' | 'policy' | 'officers' | 'crops' | 'livestock' | 'aquaculture' | 'rubber' | 'diseases' | 'pests' | 'soil' | 'fertilizer' | 'pesticide_safety' | 'organic' | 'post_harvest' | 'water' | 'statistics' | 'report' | 'other';
export type ReviewStatus = 'draft' | 'in_review' | 'approved' | 'archived';
export interface DocSummary { id: string; titleKm: string; titleEn: string | null; summaryKm: string | null; summaryEn: string | null; category: DocCategory; publisher: string | null; sourceUrl: string | null; publishedOn: string | null; status: ReviewStatus; isDemo: boolean; reviewedAt: string | null; updatedAt: string; createdBy?: string | null; pdfUrl?: string | null; subcategory?: string | null; thumbnail?: string | null; categoryOther?: string | null }
export interface Doc extends DocSummary { bodyKm: string; bodyEn: string | null }
export interface Officer { id: string; name: string; title: string; organization: string; provinceCode: string; district: string | null; commune: string | null; expertise: string[]; phone: string | null; email: string | null; officeAddress: string | null; verifiedAt: string | null; status?: 'pending' | 'verified' | 'rejected'; createdBy?: string | null; verificationSource?: string; photo?: string | null; communes?: string[]; workingHours?: string | null; canReceiveCases?: boolean }
export type CaseType = 'crop_problem' | 'animal_health' | 'outbreak' | 'poisoning' | 'mass_deaths' | 'other';
export type CaseStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export interface FarmCase { id: string; farmerId: string; provinceCode: string; type: CaseType; title: string; description: string; urgent: boolean; status: CaseStatus; createdAt: string; updatedAt: string }
export interface CaseMessage { id: string; authorRole: 'farmer' | 'officer'; body: string; createdAt: string }
export interface MarketPrice { id: string; category?: DocCategory | null; product: string; productKm: string; productEn: string | null; market: string; provinceCode: string | null; unit: string; price: number; currency: Currency; observedOn: string; source: string; sourceKind: 'official' | 'market_survey' | 'other'; sourceUrl: string | null; isDemo: boolean }
export type ListingStatus = 'pending' | 'active' | 'rejected' | 'sold' | 'removed';
export interface Listing { id: string; title: string; description: string | null; quantity: number; unit: string; price: number | null; currency: Currency; provinceCode: string; district: string | null; status: ListingStatus; moderationNote: string | null; reportCount: number; createdAt: string; sellerName?: string | null; sellerPhone?: string | null; mine?: boolean; reports?: { reason: string; details: string | null }[] }
export type PostTopic = DocCategory | 'market' | 'fish' | 'water_soil';
export interface CommunityPost { id: string; topic: PostTopic; text: string; provinceCode: string | null; authorName: string | null; authorRole: 'farmer' | 'officer' | 'staff'; status: 'active' | 'hidden' | 'removed'; commentCount: number; reportCount: number; createdAt: string; mine: boolean; reports?: { reason: string; details: string | null }[]; match?: 'exact' | 'similar' }
export interface CommunityComment { id: string; text: string; authorName: string | null; authorRole: 'farmer' | 'officer' | 'staff'; status: string; createdAt: string; mine: boolean }
export interface AdminStats { users: { total: number; newThisWeek: number; guests: number; byRole: Record<string, number> }; cases: { open: number; urgent: number; thisWeek: number }; queues: { listings: number; documents: number; officers: number; posts: number } }
export interface AuditEntry { id: string; action: string; targetType: string; targetId: string; metadata: Record<string, unknown>; createdAt: string; actorName: string | null }
export type DisasterType = 'heavy_rain' | 'flood' | 'landslide' | 'storm' | 'drought';
export type DisasterSeverity = 'low' | 'medium' | 'high' | 'critical';
export type DisasterStatus = 'pending' | 'reviewing' | 'verified' | 'unconfirmed' | 'resolved';
export interface DisasterReport {
  id: string; type: DisasterType; severity: DisasterSeverity; provinceCode: string; district: string | null; commune: string | null; village: string | null;
  lat: number | null; lng: number | null; description: string; photos: string[]; thumb: string | null; videoUrl: string | null;
  status: DisasterStatus; published: boolean; reviewNote: string | null; reporterName: string | null; mine: boolean; createdAt: string; updatedAt: string;
}
export type CoopType = 'vegetables' | 'rice' | 'mango' | 'banana' | 'pepper' | 'pineapple' | 'fruit' | 'livestock' | 'fishery' | 'cash_crops' | 'mixed' | 'other';
export interface Coop { id: string; name: string; provinceCode: string; district: string | null; commune: string | null; village: string | null; type: CoopType; typeOther: string | null; memberCount: number; products: string[]; contactName: string | null; contactPhone: string | null; description: string | null; joinInfo: string | null; photo: string | null; establishedYear: number | null; status: 'active' | 'archived' }
export interface CoopNews { id: string; title: string; body: string; createdAt: string }
export interface CoopApplication { id: string; coopId: string; coopName: string; userId: string; name: string; phone: string; village: string | null; message: string | null; status: 'pending' | 'approved' | 'rejected' | 'withdrawn'; note: string | null; createdAt: string; decidedAt: string | null }
export type AlertKind = 'announcement' | 'weather' | 'heavy_rain' | 'flood' | 'landslide' | 'storm' | 'drought' | 'pest' | 'disease' | 'livestock' | 'market' | 'tip' | 'other';
export interface FarmAlert { id: string; title: string; body: string; kind: AlertKind; severity: 'info' | 'warning' | 'danger'; provinces: string[]; validUntil: string | null; source: string | null; sourceUrl: string | null; status: 'active' | 'archived'; createdAt: string;
  cover?: string | null; imageCount?: number; pdfUrl?: string | null; audioUrl?: string | null; durationSec?: number | null }
export interface KnowledgeArticle { id: string; sector: string; item: string; topic: string; bodyKm: string; bodyEn: string | null; images: string[]; pdfUrl: string | null; source: string | null; updatedAt: string }
export interface AiSource { col: 'library' | 'knowledgeEntries' | 'knowledge'; id: string; title: string; pdfUrl: string; chars: number; by: 'ai' | 'pdf' | null; indexed: boolean }
export interface SpeciesInfo { id: string; kind: 'plant' | 'animal'; nameKm: string; aliases: string[]; nameEn: string | null; scientific: string | null; category: string | null; html?: string; text: string; cover: string | null; imageCount: number; updatedAt: string }
export interface Account { id: string; username: string | null; displayName: string | null; role: 'farmer' | 'officer'; status: string; phone: string | null; provinceCode: string | null; officerProvinces: string[]; officerDistrict: string | null; officerCommune: string | null; createdAt: string; lastLoginAt: string | null }
export interface MarketContact { id: string; name: string; kind: 'wholesaler' | 'buyer' | 'exporter' | 'processor' | 'collector' | 'other'; category: DocCategory | null; products: string | null; provinceCode: string | null; address: string | null; contactName: string | null; phone: string | null; link: string | null; note: string | null; photo: string | null }
export interface PublicService { id: string; name: string; category: string; feeRiel: number | null; feeText: string | null; duration: string | null; validity: string | null; office: string | null; note: string | null; updatedAt: string }
export type KnowledgeEntryKind = 'article' | 'pdf' | 'audio' | 'image';
export interface KnowledgeEntry {
  id: string; sector: string; item: string; topic: string; kind: KnowledgeEntryKind; title: string; publishedOn: string;
  thumb: string | null; pdfUrl: string | null; audioUrl: string | null; durationSec: number | null; source: string | null;
  imageCount?: number; excerpt?: string | null; images?: string[]; body?: string | null; createdAt: string; updatedAt: string;
}
export type OpportunityType = 'credit' | 'aid' | 'scholarship' | 'training' | 'market' | 'project';
export interface Opportunity { id: string; type: OpportunityType; title: string; organization: string; description: string; provinces: string[]; deadline: string | null; contactName: string | null; contactPhone: string | null; link: string | null; photo?: string | null; pdfUrl: string | null; status: 'active' | 'archived'; createdAt: string }
export interface AiReference { kind: 'knowledge' | 'library' | 'community'; title: string; text: string }
export interface AiHistoryMessage { id: string; role: 'user' | 'assistant'; text: string; hadPhoto: boolean; createdAt: string }
export interface AppNotification { id: string; kind: string; titleKey: string; params: Record<string, string>; link: string | null; readAt: string | null; createdAt: string }
export interface NotificationPrefs { tasks: boolean; weather: boolean; cases: boolean; market: boolean; quietStart: string | null; quietEnd: string | null }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) { super(message ?? code); }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
export const setAccessToken = (t: string | null) => { accessToken = t; };
export const hasAccessToken = () => accessToken !== null;

async function raw(path: string, init: RequestInit = {}): Promise<Response> {
  if (cloudMode) {
    try {
      const { cloudFetch } = await import('./cloud/client');
      return await cloudFetch(path, init);
    } catch {
      throw new ApiError(0, 'network_error');
    }
  }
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
  if (cloudMode) return import('./cloud/client').then((m) => m.cloudSignedIn()).catch(() => false);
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
  /** Exchanges a Firebase ID token (Google or phone sign-in done by Firebase) for our own session. */
  async firebaseSignIn(idToken: string) {
    const r = await request<{ accessToken: string; isNewUser: boolean; needsOnboarding: boolean }>('/auth/firebase', json('POST', { idToken }));
    accessToken = r.accessToken;
    return r;
  },
  async logout() {
    try { await request('/auth/logout', json('POST')); } finally { accessToken = null; }
  },
  me: () => request<Me>('/me'),
  updateAccount: (data: { displayName?: string; lang?: 'km' | 'en' }) => request<Me>('/me', json('PATCH', data)),
  onboarding: (data: Record<string, unknown>) => request<Me>('/me/onboarding', json('POST', data)),
  setLocation: (latitude: number | null, longitude: number | null) => request<{ ok: true }>('/me/location', json('PUT', { latitude, longitude })),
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
  library: (q = '') => request<{ documents: DocSummary[] }>(`/library${q}`),
  doc: (id: string) => request<{ document: Doc; bookmarked: boolean }>(`/library/${id}`),
  bookmarks: () => request<{ documents: DocSummary[] }>('/library/bookmarks'),
  setDocThumbnail: (id: string, thumbnail: string, pdfText?: string | null) => request<{ ok: true }>(`/admin/library/${id}/thumbnail`, json('PUT', { thumbnail, ...(pdfText ? { pdfText } : {}) })),
  setBookmark: (id: string, on: boolean) => request<{ bookmarked: boolean }>(`/library/${id}/bookmark`, json(on ? 'PUT' : 'DELETE')),
  officers: (province?: string, district?: string) => request<{ officers: Officer[] }>(`/officers?${new URLSearchParams(Object.entries({ province, district }).filter(([, v]) => v) as [string, string][]).toString()}`),
  cases: () => request<{ cases: FarmCase[] }>('/cases'),
  caseDetail: (id: string) => request<{ case: FarmCase; messages: CaseMessage[]; viewerRole: 'farmer' | 'officer'; farmer?: { name: string | null; phone: string | null } }>(`/cases/${id}`),
  createCase: (d: { type: CaseType; title: string; description: string; officerId?: string | null }) => request<{ case: FarmCase }>('/cases', json('POST', d)),
  caseMessage: (id: string, body: string) => request<{ message: CaseMessage }>(`/cases/${id}/messages`, json('POST', { body })),
  caseStatus: (id: string, status: CaseStatus) => request<{ case: FarmCase }>(`/cases/${id}/status`, json('PATCH', { status })),
  officerCases: () => request<{ cases: FarmCase[] }>('/officer/cases'),
  prices: (province?: string) => request<{ prices: MarketPrice[] }>(`/market/prices${province ? `?province=${province}` : ''}`),
  listings: (q = '') => request<{ listings: Listing[] }>(`/market/listings${q}`),
  myListings: () => request<{ listings: Listing[] }>('/market/listings/mine'),
  createListing: (d: Record<string, unknown>) => request<{ listing: Listing }>('/market/listings', json('POST', d)),
  setListingStatus: (id: string, status: 'sold' | 'removed') => request<{ listing: Listing }>(`/market/listings/${id}`, json('PATCH', { status })),
  reportListing: (id: string, reason: string) => request<{ ok: true }>(`/market/listings/${id}/report`, json('POST', { reason })),
  notifications: () => request<{ notifications: AppNotification[]; unread: number }>('/me/notifications'),
  markRead: (ids?: string[]) => request<{ ok: true }>('/me/notifications/read', json('POST', ids ? { ids } : {})),
  notificationPrefs: () => request<{ prefs: NotificationPrefs }>('/me/notifications/prefs'),
  setNotificationPrefs: (d: Partial<NotificationPrefs>) => request<{ prefs: NotificationPrefs }>('/me/notifications/prefs', json('PUT', d)),
  admin: {
    library: (status = '') => request<{ documents: DocSummary[] }>(`/admin/library${status ? `?status=${status}` : ''}`),
    createDoc: (d: Record<string, unknown>) => request<{ document: Doc }>('/admin/library', json('POST', d)),
    docAction: (id: string, action: 'submit' | 'approve' | 'archive' | 'return', note?: string) => request<{ document: Doc }>(`/admin/library/${id}/${action}`, json('POST', note ? { note } : {})),
    officers: (status = '') => request<{ officers: Officer[] }>(`/admin/officers${status ? `?status=${status}` : ''}`),
    createOfficer: (d: Record<string, unknown>) => request<{ officer: Officer }>('/admin/officers', json('POST', d)),
    verifyOfficer: (id: string) => request<{ officer: Officer }>(`/admin/officers/${id}/verify`, json('POST', {})),
    rejectOfficer: (id: string, reason: string) => request<{ officer: Officer }>(`/admin/officers/${id}/reject`, json('POST', { reason })),
    listings: (status = 'pending') => request<{ listings: Listing[] }>(`/admin/market/listings?status=${status}`),
    moderate: (id: string, decision: 'approve' | 'reject', note?: string) => request<{ listing: Listing }>(`/admin/market/listings/${id}/moderate`, json('POST', { decision, note })),
    addPrice: (d: Record<string, unknown>) => request<{ price: MarketPrice }>('/admin/market/prices', json('POST', d)),
    // Edit / delete (Firebase mode and server). Edits go back through review by a second person.
    editDoc: (id: string, d: Record<string, unknown>) => request<{ document: Doc }>(`/admin/library/${id}`, json('PATCH', d)),
    deleteDoc: (id: string) => request<{ ok: true }>(`/admin/library/${id}`, { method: 'DELETE' }),
    editOfficer: (id: string, d: Record<string, unknown>) => request<{ officer: Officer }>(`/admin/officers/${id}`, json('PATCH', d)),
    deleteOfficer: (id: string) => request<{ ok: true }>(`/admin/officers/${id}`, { method: 'DELETE' }),
    prices: () => request<{ prices: MarketPrice[] }>('/admin/market/prices'),
    editPrice: (id: string, d: Record<string, unknown>) => request<{ price: MarketPrice }>(`/admin/market/prices/${id}`, json('PATCH', d)),
    deletePrice: (id: string) => request<{ ok: true }>(`/admin/market/prices/${id}`, { method: 'DELETE' }),
  },
  // Community (Phase 5, Firebase mode)
  community: {
    posts: (p: { topic?: string; province?: string; q?: string } = {}) => request<{ posts: CommunityPost[] }>(`/community/posts?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString()}`),
    post: (id: string) => request<{ post: CommunityPost; comments: CommunityComment[] }>(`/community/posts/${id}`),
    create: (d: { topic: PostTopic; text: string }) => request<{ post: CommunityPost }>('/community/posts', json('POST', d)),
    comment: (id: string, text: string) => request<{ comment: CommunityComment }>(`/community/posts/${id}/comments`, json('POST', { text })),
    remove: (id: string) => request<{ ok: true }>(`/community/posts/${id}`, { method: 'DELETE' }),
    removeComment: (id: string, cid: string) => request<{ ok: true }>(`/community/posts/${id}/comments/${cid}`, { method: 'DELETE' }),
    report: (id: string, reason: string, details?: string) => request<{ ok: true; hidden: boolean }>(`/community/posts/${id}/report`, json('POST', { reason, details: details || null })),
    queue: (status = 'hidden') => request<{ posts: CommunityPost[] }>(`/admin/community?status=${status}`),
    moderate: (id: string, decision: 'restore' | 'remove', note?: string) => request<{ ok: true }>(`/admin/community/${id}/moderate`, json('POST', { decision, note: note || null })),
  },
  coops: {
    list: (p: { province?: string; district?: string; type?: string; q?: string } = {}) => request<{ coops: Coop[] }>(`/coops?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString()}`),
    get: (id: string) => request<{ coop: Coop; news: CoopNews[]; application: CoopApplication | null }>(`/coops/${id}`),
    mine: () => request<{ applications: CoopApplication[] }>('/coops/mine'),
    apply: (id: string, d: { name: string; phone: string; village?: string | null; message?: string | null }) => request<{ application: CoopApplication }>(`/coops/${id}/apply`, json('POST', d)),
    withdraw: (applicationId: string) => request<{ ok: true }>(`/coops/applications/${applicationId}/withdraw`, json('POST', {})),
    adminList: () => request<{ coops: Coop[] }>('/admin/coops'),
    create: (d: Record<string, unknown>) => request<{ coop: Coop }>('/admin/coops', json('POST', d)),
    edit: (id: string, d: Record<string, unknown>) => request<{ coop: Coop }>(`/admin/coops/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/coops/${id}`, { method: 'DELETE' }),
    addNews: (id: string, d: { title: string; body: string }) => request<{ news: CoopNews }>(`/admin/coops/${id}/news`, json('POST', d)),
    removeNews: (id: string, newsId: string) => request<{ ok: true }>(`/admin/coops/${id}/news/${newsId}`, { method: 'DELETE' }),
    applications: (status = 'pending') => request<{ applications: CoopApplication[] }>(`/admin/coop-applications?status=${status}`),
    decide: (id: string, decision: 'approve' | 'reject', note?: string) => request<{ ok: true }>(`/admin/coop-applications/${id}/decide`, json('POST', { decision, note: note || null })),
  },
  publicServices: {
    list: () => request<{ services: PublicService[] }>('/public-services'),
    create: (d: Record<string, unknown>) => request<{ service: PublicService }>('/admin/public-services', json('POST', d)),
    update: (id: string, d: Record<string, unknown>) => request<{ service: PublicService }>(`/admin/public-services/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/public-services/${id}`, { method: 'DELETE' }),
  },
  knowledgeEntries: {
    list: (sector: string, item: string) => request<{ entries: KnowledgeEntry[] }>(`/knowledge/entries?sector=${sector}&item=${item}`),
    get: (id: string) => request<{ entry: KnowledgeEntry & { images: string[]; body: string | null } }>(`/knowledge/entries/${id}`),
    create: (d: Record<string, unknown>) => request<{ entry: KnowledgeEntry }>('/admin/knowledge/entries', json('POST', d)),
    update: (id: string, d: Record<string, unknown>) => request<{ entry: KnowledgeEntry }>(`/admin/knowledge/entries/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/knowledge/entries/${id}`, { method: 'DELETE' }),
    setCover: (id: string, thumb: string, pdfText?: string | null) => request<{ ok: true }>(`/admin/knowledge/entries/${id}/cover`, json('PUT', { thumb, ...(pdfText ? { pdfText } : {}) })),
  },
  knowledge: {
    list: (sector: string, item?: string) => request<{ articles: KnowledgeArticle[] }>(`/knowledge?sector=${sector}${item ? `&item=${item}` : ''}`),
    save: (d: Record<string, unknown>) => request<{ article: KnowledgeArticle }>('/admin/knowledge', json('PUT', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/knowledge/${id}`, { method: 'DELETE' }),
  },
  disasters: {
    list: (p: { type?: string; province?: string } = {}) => request<{ reports: DisasterReport[] }>(`/disasters?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString()}`),
    mine: () => request<{ reports: DisasterReport[] }>('/disasters/mine'),
    get: (id: string) => request<{ report: DisasterReport }>(`/disasters/${id}`),
    create: (d: Record<string, unknown>) => request<{ report: DisasterReport }>('/disasters', json('POST', d)),
    withdraw: (id: string) => request<{ ok: true }>(`/disasters/${id}`, { method: 'DELETE' }),
    adminList: (status = '') => request<{ reports: DisasterReport[] }>(`/admin/disasters${status ? `?status=${status}` : ''}`),
    review: (id: string, d: { status: Exclude<DisasterStatus, 'pending'>; note?: string | null; publish?: boolean }) => request<{ ok: true; published: boolean }>(`/admin/disasters/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/disasters/${id}`, { method: 'DELETE' }),
  },
  stats: {
    get: () => request<{ stats: AgriStats; saved: boolean }>('/stats/agri'),
    save: (d: AgriStats) => request<{ stats: AgriStats; saved: boolean }>('/admin/stats/agri', json('PUT', d)),
  },
  opportunities: {
    list: (type?: string, all = false) => request<{ opportunities: Opportunity[] }>(`/opportunities?${new URLSearchParams({ ...(type ? { type } : {}), ...(all ? { all: '1' } : {}) }).toString()}`),
    get: (id: string) => request<{ opportunity: Opportunity }>(`/opportunities/${id}`),
    adminList: () => request<{ opportunities: Opportunity[] }>('/admin/opportunities'),
    create: (d: Record<string, unknown>) => request<{ opportunity: Opportunity }>('/admin/opportunities', json('POST', d)),
    edit: (id: string, d: Record<string, unknown>) => request<{ opportunity: Opportunity }>(`/admin/opportunities/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/opportunities/${id}`, { method: 'DELETE' }),
  },
  aiHistory: {
    get: () => request<{ messages: AiHistoryMessage[] }>('/ai/history'),
    add: (messages: { role: 'user' | 'assistant'; text: string; hadPhoto?: boolean }[]) => request<{ ok: true }>('/ai/history', json('POST', { messages })),
    clear: () => request<{ ok: true }>('/ai/history', { method: 'DELETE' }),
  },
  alerts: {
    list: () => request<{ alerts: FarmAlert[] }>('/alerts'),
    get: (id: string) => request<{ alert: FarmAlert; images: string[] }>(`/alerts/${id}`),
    adminList: () => request<{ alerts: FarmAlert[] }>('/admin/alerts'),
    create: (d: Record<string, unknown>) => request<{ alert: FarmAlert }>('/admin/alerts', json('POST', d)),
    edit: (id: string, d: Record<string, unknown>) => request<{ alert: FarmAlert }>(`/admin/alerts/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/alerts/${id}`, { method: 'DELETE' }),
  },
  adminStats: () => request<AdminStats>('/admin/stats'),
  adminAudit: () => request<{ entries: AuditEntry[] }>('/admin/audit'),
  // AI consultant (Firebase mode): allowance + farm context, then the app asks Gemini itself.
  knowledgePhotos: (sector: string) => request<{ photos: Record<string, string> }>(`/knowledge/photos?sector=${encodeURIComponent(sector)}`),
  setKnowledgePhoto: (sector: string, item: string, image: string) => request<{ ok: true }>(`/admin/knowledge/photos/${sector}/${item}`, json('PUT', { image })),
  removeKnowledgePhoto: (sector: string, item: string) => request<{ ok: true }>(`/admin/knowledge/photos/${sector}/${item}`, { method: 'DELETE' }),
  species: {
    list: () => request<{ species: SpeciesInfo[] }>('/species'),
    get: (id: string) => request<{ species: SpeciesInfo; images: string[] }>(`/species/${id}`),
    create: (d: Record<string, unknown>) => request<{ species: SpeciesInfo }>('/admin/species', json('POST', d)),
    update: (id: string, d: Record<string, unknown>) => request<{ species: SpeciesInfo }>(`/admin/species/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/species/${id}`, { method: 'DELETE' }),
  },
  accounts: {
    list: () => request<{ accounts: Account[] }>('/admin/accounts'),
    create: (d: Record<string, unknown>) => request<{ account: Account }>('/admin/accounts', json('POST', d)),
    update: (id: string, d: Record<string, unknown>) => request<{ account: Account }>(`/admin/accounts/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/accounts/${id}`, { method: 'DELETE' }),
  },
  activity: () => request<{ market: { seq: number; at: string | null }; community: { seq: number; at: string | null } }>('/activity'),
  marketContacts: {
    list: () => request<{ contacts: MarketContact[] }>('/market/contacts'),
    create: (d: Record<string, unknown>) => request<{ contact: MarketContact }>('/admin/market/contacts', json('POST', d)),
    update: (id: string, d: Record<string, unknown>) => request<{ contact: MarketContact }>(`/admin/market/contacts/${id}`, json('PATCH', d)),
    remove: (id: string) => request<{ ok: true }>(`/admin/market/contacts/${id}`, { method: 'DELETE' }),
  },
  aiSources: () => request<{ sources: AiSource[] }>('/admin/ai/sources'),
  setAiSourceText: (col: string, id: string, text: string, by: 'ai' | 'pdf', index?: { summary: string; keywords: string[] } | null) =>
    request<{ ok: true; chars: number }>(`/admin/ai/sources/${col}/${encodeURIComponent(id)}`, json('PUT', { text, by, ...(index ?? {}) })),
  migrateAiText: () => request<{ moved: number }>('/admin/ai/migrate', { method: 'POST' }),
  aiStatus: () => request<{ dailyLimit: number; used: number; remaining: number; models?: string[] }>('/ai/status'),
  aiStart: (ask: { question?: string; sector?: string; item?: string; topic?: string } = {}) => request<{ models: string[]; context: import('./cloud/backend').FarmContext | null; references?: AiReference[]; pdf?: { title: string; url: string } | null; remaining: number }>('/ai/start', json('POST', ask)),
  adminAiConfig: () => request<{ config: { model: string; dailyLimit: number } }>('/admin/ai-config'),
  setAdminAiConfig: (config: { model: string; dailyLimit: number }) => request<{ config: { model: string; dailyLimit: number } }>('/admin/ai-config', json('PUT', config)),
  adminUsers: (q = '') => request<{ total: number; users: AdminUser[] }>(`/admin/users?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  setRole: (id: string, role: Role) => request<{ id: string; role: Role }>(`/admin/users/${id}/role`, json('PATCH', { role })),
};
