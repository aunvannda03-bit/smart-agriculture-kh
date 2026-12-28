// Firebase mode: the same API the server offers (server/src/modules/*), answered inside the app from
// Cloud Firestore, as in the Digital Care app — no server to host. Every screen keeps calling `api.*`;
// lib/api.ts sends those requests here instead of over the network.
// Firestore security rules (firebase/firestore.rules) are what actually protect the data: this code
// validates input and keeps records consistent, the rules decide who may read or write what.
import { z, ZodError } from 'zod';
import type { Data, Row, Store, Write } from './store';
import type { Role } from '../api';
import { ROLE_PERMISSIONS, can, canChangeRole, type Permission } from '../../shared/rbac';
import { interpretSoil } from '../../shared/soil';
import { fieldAdvice, openMeteoUrl, parseOpenMeteo, PROVINCE_CENTROIDS } from '../../shared/weather';
import { normalizeCambodianPhone } from '../phone';
import { PROVINCES } from '../../data/provinces';
import { SECTORS } from '../../data/knowledge';
import { DEFAULT_AGRI_STATS } from '../../data/agriStats';
import { matchKind, overlapScore, searchItems, searchScore } from '../../shared/search';

export const CONSENT_VERSION = '2026-12-v1';
const PROVINCE_CODES = PROVINCES.map((p) => p.code) as [string, ...string[]];

export interface CloudUser { uid: string; email: string | null; emailVerified: boolean; phone: string | null; displayName: string | null }
export interface Ctx {
  store: Store;
  user: CloudUser | null;
  /** The owner's Google address: the first sign-in with it becomes super admin (as in Digital Care). */
  ownerEmail: string;
  now?: () => Date;
  fetch?: typeof fetch;
}
export interface Reply { status: number; body: unknown; headers?: Record<string, string> }

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) { super(message ?? code); }
}
const notFound = () => new HttpError(404, 'not_found');
const badRequest = (code: string, msg?: string) => new HttpError(400, code, msg);
const forbidden = (code = 'forbidden') => new HttpError(403, code);

/* ---------------- Validation (same rules as the server) ---------------- */
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
/** An optional web link: empty means none; "example.com/x" gets https:// in front. */
const optUrl = (max = 500) => z.preprocess((v) => {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  return !s ? null : /^https?:\/\//i.test(s) ? s.replace(/^http:/i, 'https:') : `https://${s}`;
}, z.string().url().max(max).nullish());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const docId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const FARMING_TYPES = ['rice', 'vegetables', 'fruit', 'cash_crops', 'cattle', 'pigs', 'poultry', 'fish', 'shrimp', 'other'] as const;
const WATER = ['rain', 'canal', 'pond', 'well', 'river', 'reservoir', 'other'] as const;
const profileFields = {
  provinceCode: z.enum(PROVINCE_CODES),
  district: text(80).nullish(), commune: text(80).nullish(), village: text(80).nullish(),
  landAreaHa: z.number().min(0).max(100_000).nullish(), soilType: text(60).nullish(),
  waterSources: z.array(z.enum(WATER)).max(WATER.length).optional(),
  farmingTypes: z.array(z.enum(FARMING_TYPES)).max(FARMING_TYPES.length).optional(),
};
const profileBody = z.object({ ...profileFields, latitude: z.number().min(9).max(15).nullish(), longitude: z.number().min(102).max(108).nullish() });
const onboardingBody = z.object({ displayName: text(80), lang: z.enum(['km', 'en']).default('km'), ...profileFields, acceptTerms: z.literal(true), aiPersonalization: z.boolean() });
const taskBase = z.object({
  title: text(120), category: z.enum(['crop', 'livestock', 'water', 'fish', 'custom']).default('custom'),
  dueDate: isoDate.nullish(), dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish(),
  recurrence: z.enum(['none', 'daily', 'weekly']).default('none'), cropCycleId: docId.nullish(), notes: z.string().trim().max(1000).nullish(), done: z.boolean().optional(),
});
const taskBody = taskBase.refine((t) => t.recurrence === 'none' || !!t.dueDate, { message: 'A repeating task needs a date', path: ['dueDate'] });
const area = z.number().min(0).max(100_000).nullish();
const cycleBase = z.object({
  plotId: docId.nullish(), crop: text(60), variety: optText(80), areaHa: area,
  status: z.enum(['planned', 'growing', 'harvested', 'failed']).default('growing'),
  plantedOn: isoDate.nullish(), expectedHarvestOn: isoDate.nullish(), harvestedOn: isoDate.nullish(),
  yieldKg: z.number().min(0).max(100_000_000).nullish(), notes: optText(2000),
});
const cycleBody = cycleBase.refine((c) => !c.plantedOn || !c.expectedHarvestOn || c.expectedHarvestOn >= c.plantedOn, { message: 'Harvest date is before planting', path: ['expectedHarvestOn'] });
const SPECIES = ['cattle', 'buffalo', 'pig', 'chicken', 'duck', 'goose', 'goat', 'sheep', 'fish', 'shrimp', 'other'] as const;
const groupBody = z.object({
  species: z.enum(SPECIES), name: text(80), breed: optText(80), headCount: z.number().int().min(0).max(10_000_000),
  pondAreaM2: z.number().min(0).max(10_000_000).nullish(), startedOn: isoDate.nullish(), active: z.boolean().optional(), notes: optText(2000),
});
const EVENT_TYPES = ['vaccination', 'treatment', 'illness', 'mortality', 'birth', 'purchase', 'sale', 'weight', 'feed', 'water_quality', 'note'] as const;
const eventBody = z.object({ type: z.enum(EVENT_TYPES), eventDate: isoDate, count: z.number().int().min(1).max(10_000_000).nullish(), quantity: z.number().min(0).max(10_000_000).nullish(), details: optText(2000) });
export const COUNT_EFFECT: Partial<Record<(typeof EVENT_TYPES)[number], 1 | -1>> = { birth: 1, purchase: 1, mortality: -1, sale: -1 };
const TX_CATEGORIES = ['seed', 'fertilizer', 'pesticide', 'labor', 'machinery', 'feed', 'veterinary', 'irrigation', 'transport', 'land', 'equipment', 'other_expense', 'harvest_sale', 'livestock_sale', 'other_income'] as const;
const INCOME = ['harvest_sale', 'livestock_sale', 'other_income'];
const txBody = z.object({
  kind: z.enum(['income', 'expense']), category: z.enum(TX_CATEGORIES), amount: z.number().positive().max(10_000_000_000),
  currency: z.enum(['KHR', 'USD']).default('KHR'), occurredOn: isoDate, cropCycleId: docId.nullish(), animalGroupId: docId.nullish(), note: optText(500),
}).refine((t) => (t.kind === 'income') === INCOME.includes(t.category), { message: 'Category does not match income/expense', path: ['category'] });
const pos = (max: number) => z.number().min(0).max(max).nullish();
const sourceBody = z.object({ type: z.enum(['pond', 'well', 'canal', 'reservoir', 'river', 'rain_tank', 'other']), name: text(80), capacityM3: pos(100_000_000), notes: optText(1000) });
const equipmentBody = z.object({ type: z.enum(['pump', 'drip', 'sprinkler', 'hose', 'other']), name: text(80), flowM3PerHour: pos(100_000), power: optText(80), purchasedOn: isoDate.nullish(), notes: optText(1000) });
const logBody = z.object({ irrigatedOn: isoDate, cropCycleId: docId.nullish(), sourceId: docId.nullish(), equipmentId: docId.nullish(), hours: pos(240), volumeM3: pos(1_000_000), notes: optText(500) });
const soilBody = z.object({
  sampledOn: isoDate, plotId: docId.nullish(), cropCycleId: docId.nullish(), lab: optText(120),
  ph: z.number().min(0).max(14).nullish(), phMethod: optText(40), ecDsM: z.number().min(0).max(200).nullish(),
  ecMethod: z.enum(['saturated_paste', '1:5', '1:2.5', 'other']).nullish(), nitrogen: optText(60), phosphorus: optText(60), potassium: optText(60),
  organicMatterPct: z.number().min(0).max(100).nullish(), texture: optText(60), notes: optText(2000),
});
const DOC_CATEGORIES = ['legal', 'policy', 'officers', 'crops', 'livestock', 'aquaculture', 'rubber', 'diseases', 'pests', 'soil', 'fertilizer', 'pesticide_safety', 'organic', 'post_harvest', 'water', 'statistics', 'report', 'other'] as const;
const docBody = z.object({
  // Required: Khmer title, category and date. Everything else is optional.
  titleKm: z.string().trim().min(2).max(200), titleEn: optText(200), summaryKm: optText(600), summaryEn: optText(600),
  bodyKm: z.string().trim().max(50_000).default(''), bodyEn: optText(50_000), category: z.enum(DOC_CATEGORIES),
  publisher: optText(120), sourceUrl: optUrl(), publishedOn: isoDate,
  /** Link to the PDF (e.g. a Google Drive "anyone with the link" file, or the publisher's site). */
  pdfUrl: optUrl(),
  /** Item within the category, from the knowledge structure (e.g. crops → rice). */
  subcategory: z.string().regex(/^[a-z_]{2,40}$/).nullish(),
  /** Cover image: page 1 of the PDF (made in the app with PDF.js) or a photo; small, stored with the record. */
  thumbnail: z.string().max(200_000).regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/).nullish(),
  /** Free text when the category is "other". */
  categoryOther: optText(80),
  /** Text read from the PDF in the app (for the AI's answers); not shown to readers. */
  pdfText: z.string().max(60_000).nullish(),
});
const officerBody = z.object({
  name: z.string().trim().min(2).max(120), title: z.string().trim().max(120).default(''), organization: z.string().trim().max(160).default(''),
  provinceCode: z.enum(PROVINCE_CODES), district: optText(80), commune: optText(80),
  // Listed fields by key, plus any the admin typed under "Other".
  expertise: z.array(z.string().trim().min(2).max(60)).max(12).default([]),
  phone: optText(30), email: z.string().email().max(160).nullish(), officeAddress: optText(300),
  verificationSource: z.string().trim().max(300).default(''),
  photo: z.string().max(400_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).nullish(),
  communes: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  workingHours: optText(160),
  /** Phone number or Google email the officer signs in with: links the entry to their account so they receive cases. */
  accountPhone: z.string().max(160).nullish(),
});
const CASE_TYPES = ['crop_problem', 'animal_health', 'outbreak', 'poisoning', 'mass_deaths', 'other'] as const;
const caseBody = z.object({ type: z.enum(CASE_TYPES), title: z.string().trim().min(3).max(140), description: z.string().trim().min(10).max(4000), provinceCode: z.enum(PROVINCE_CODES).optional(), officerId: docId.nullish() });
const CASE_STATUS = ['open', 'in_progress', 'resolved', 'closed'] as const;
const listingBody = z.object({
  title: z.string().trim().min(3).max(120), description: z.string().trim().max(2000).nullish(), quantity: z.number().positive().max(10_000_000),
  unit: z.enum(['kg', 'tonne', 'head', 'piece', 'bunch', 'sack']), price: z.number().positive().max(10_000_000_000).nullish(),
  currency: z.enum(['KHR', 'USD']).default('KHR'), provinceCode: z.enum(PROVINCE_CODES).optional(), district: z.string().trim().max(80).nullish(), showPhone: z.boolean().default(false),
});
const priceBody = z.object({
  product: z.string().trim().max(80).default(''), productKm: z.string().trim().min(1).max(120), productEn: z.string().trim().max(120).nullish(),
  market: z.string().trim().max(120).default(''), provinceCode: z.enum(PROVINCE_CODES).nullish(), unit: z.enum(['kg', 'tonne', 'head']),
  price: z.number().positive().max(10_000_000_000), currency: z.enum(['KHR', 'USD']).default('KHR'), observedOn: isoDate,
  source: z.string().trim().max(200).default(''), sourceKind: z.enum(['official', 'market_survey', 'other']).default('other'), sourceUrl: optUrl(),
  category: z.enum(DOC_CATEGORIES).nullish(),
});
const prefsBody = z.object({
  tasks: z.boolean(), weather: z.boolean(), cases: z.boolean(), market: z.boolean(),
  quietStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(), quietEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
}).partial();

export const REPORTS_TO_HIDE = 3;
export const LISTINGS_PER_DAY = 5;
export const LISTING_DAYS = 30;
export const MAX_OPEN_CASES = 10;

/* ---------------- Helpers ---------------- */
export function nextOccurrence(date: string, recurrence: 'daily' | 'weekly'): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (recurrence === 'daily' ? 1 : 7));
  return d.toISOString().slice(0, 10);
}
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const maskPhone = (e164: string) => { const n = e164.replace('+855', ''); return `+855 ${n.slice(0, 2)} *** ${n.slice(-3)}`; };
const maskEmail = (email: string) => { const [l, d] = email.split('@'); return `${l.slice(0, 2)}***@${d ?? ''}`; };
const byDesc = <T,>(key: (x: T) => string | number | boolean | null | undefined) => (a: T, b: T) => {
  const x = key(a) ?? '', y = key(b) ?? '';
  return x < y ? 1 : x > y ? -1 : 0;
};
const byAsc = <T,>(key: (x: T) => string | number | boolean | null | undefined) => (a: T, b: T) => -byDesc(key)(a, b);
const withId = (r: Row) => ({ id: r.id, ...r.data }) as Data & { id: string };
const DEFAULT_PREFS = { tasks: true, weather: true, cases: true, market: true, quietStart: '21:00', quietEnd: '05:30' };

/* ---------------- Router ---------------- */
type Handler = (c: Call) => Promise<unknown>;
interface Call { ctx: Ctx; uid: string; role: Role; params: string[]; q: URLSearchParams; body: unknown; now: Date; setStatus: (s: number) => void; setHeaders: (h: Record<string, string>) => void }
const routes: { method: string; re: RegExp; auth: Permission | null; fn: Handler }[] = [];
const ID = '([A-Za-z0-9_-]{1,64})';
function route(method: string, path: string, auth: Permission | null, fn: Handler) {
  routes.push({ method, re: new RegExp(`^${path.replace(/:id/g, ID)}$`), auth, fn });
}

export async function handle(ctx: Ctx, method: string, url: string, body: unknown): Promise<Reply> {
  const [path, qs = ''] = url.split('?');
  const match = routes.map((r) => ({ r, m: r.method === method ? path.match(r.re) : null })).find((x) => x.m);
  if (!match) return { status: 404, body: { error: 'not_found' } };
  if (method !== 'GET' && !path.startsWith('/ai/')) readCache.delete(ctx.store);
  let status = 200;
  let headers: Record<string, string> | undefined;
  try {
    let uid = '', role: Role = 'farmer';
    if (match.r.auth) {
      if (!ctx.user) throw new HttpError(401, 'unauthorized');
      uid = ctx.user.uid;
      const u = await ctx.store.get(`users/${uid}`);
      if (!u) throw new HttpError(401, 'unauthorized');
      if (u.status !== 'active') throw new HttpError(403, 'account_suspended');
      role = u.role as Role;
      if (!can(role, match.r.auth)) throw forbidden();
    }
    const out = await match.r.fn({
      ctx, uid, role, params: match.m!.slice(1), q: new URLSearchParams(qs), body: body ?? {}, now: ctx.now?.() ?? new Date(),
      setStatus: (s) => { status = s; }, setHeaders: (h) => { headers = h; },
    });
    return { status, body: out, headers };
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.code, message: err.message } };
    if (err instanceof ZodError) return { status: 400, body: { error: 'validation_error', message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } };
    const code = (err as { code?: string } | null)?.code ?? '';
    if (/app.?check/i.test(`${code} ${(err as Error)?.message ?? ''}`)) return { status: 403, body: { error: 'app_check' } };
    if (/permission-denied/.test(code)) return { status: 403, body: { error: 'forbidden' } };
    if (/failed-precondition/.test(code)) return { status: 500, body: { error: 'index_needed', message: (err as Error)?.message } };
    if (/unavailable|deadline/.test(code)) return { status: 0, body: { error: 'network_error' } };
    console.error('[cloud]', err);
    return { status: 500, body: { error: 'request_failed' } };
  }
}

/* ---------------- Accounts ---------------- */
const userPath = (uid: string) => `users/${uid}`;
const sub = (uid: string, name: string) => `users/${uid}/${name}`;

async function currentConsents(store: Store, uid: string) {
  const rows = (await store.query(sub(uid, 'consents'))).map((r) => r.data).sort(byDesc((r) => r.createdAt as string));
  const out: Record<string, { granted: boolean; version: string; at: string } | null> = { terms_privacy: null, ai_personalization: null, location: null };
  for (const r of rows) {
    const t = r.type as string;
    if (t in out && !out[t]) out[t] = { granted: r.granted as boolean, version: r.version as string, at: r.createdAt as string };
  }
  return out;
}

async function loadMe(store: Store, uid: string) {
  const u = (await store.get(userPath(uid)))!;
  const p = await store.get(`profiles/${uid}`);
  const role = u.role as Role;
  return {
    user: { id: uid, phone: u.phone ?? null, email: u.email ?? null, displayName: u.displayName ?? null, lang: u.lang ?? 'km', role, isDemo: false, createdAt: u.createdAt },
    profile: p ? {
      provinceCode: p.provinceCode ?? null, district: p.district ?? null, commune: p.commune ?? null, village: p.village ?? null,
      landAreaHa: p.landAreaHa ?? null, soilType: p.soilType ?? null, waterSources: p.waterSources ?? [], farmingTypes: p.farmingTypes ?? [],
      latitude: p.latitude ?? null, longitude: p.longitude ?? null,
    } : null,
    consents: await currentConsents(store, uid),
    permissions: ROLE_PERMISSIONS[role],
  };
}

/** First sign-in creates the account record. Only the owner's verified Google address becomes super admin. */
export async function ensureUser(ctx: Ctx): Promise<{ isNewUser: boolean; needsOnboarding: boolean }> {
  const me = ctx.user;
  if (!me) throw new HttpError(401, 'unauthorized');
  const now = (ctx.now?.() ?? new Date()).toISOString();
  const existing = await ctx.store.get(userPath(me.uid));
  if (existing && existing.status !== 'active') throw new HttpError(403, 'account_suspended');
  const isOwner = !!me.email && me.emailVerified && me.email.toLowerCase() === ctx.ownerEmail.toLowerCase();
  if (!existing) {
    await ctx.store.commit([{ type: 'set', path: userPath(me.uid), data: {
      email: me.emailVerified && me.email ? me.email.toLowerCase() : null, phone: me.phone, displayName: me.displayName?.slice(0, 80) ?? null,
      lang: 'km', role: isOwner ? 'super_admin' : 'farmer', status: 'active', officerProvinces: [], createdAt: now, updatedAt: now, lastLoginAt: now,
    } }]);
  } else if (!existing.email && me.email && me.emailVerified) {
    // A guest who just linked their Google account: record the address (and a name if they had none).
    await ctx.store.commit([{ type: 'update', path: userPath(me.uid), data: {
      email: me.email.toLowerCase(), ...(existing.displayName ? {} : { displayName: me.displayName?.slice(0, 80) ?? null }), lastLoginAt: now, updatedAt: now,
    } }]);
  } else {
    await ctx.store.commit([{ type: 'update', path: userPath(me.uid), data: { lastLoginAt: now } }]);
  }
  const m = await loadMe(ctx.store, me.uid);
  return { isNewUser: !existing, needsOnboarding: !m.profile };
}

route('POST', '/auth/firebase', null, async ({ ctx }) => ({ accessToken: '', ...(await ensureUser(ctx)) }));
route('POST', '/auth/logout', null, async () => ({ ok: true }));

route('GET', '/me', 'self:read', async ({ ctx, uid }) => loadMe(ctx.store, uid));
route('PATCH', '/me', 'self:write', async ({ ctx, uid, body, now }) => {
  const b = z.object({ displayName: text(80).optional(), lang: z.enum(['km', 'en']).optional() }).parse(body);
  await ctx.store.commit([{ type: 'update', path: userPath(uid), data: { ...b, updatedAt: now.toISOString() } }]);
  return loadMe(ctx.store, uid);
});
route('POST', '/me/onboarding', 'self:write', async ({ ctx, uid, body, now }) => {
  const { displayName, lang, acceptTerms: _t, aiPersonalization, ...profile } = onboardingBody.parse(body);
  const at = now.toISOString();
  const prev = await ctx.store.get(`profiles/${uid}`);
  await ctx.store.commit([
    { type: 'update', path: userPath(uid), data: { displayName, lang, provinceCode: profile.provinceCode, updatedAt: at } },
    { type: 'set', path: `profiles/${uid}`, merge: true, data: { latitude: null, longitude: null, ...prev, ...nulls(profile), waterSources: profile.waterSources ?? prev?.waterSources ?? [], farmingTypes: profile.farmingTypes ?? prev?.farmingTypes ?? [], updatedAt: at } },
    { type: 'set', path: `${sub(uid, 'consents')}/${ctx.store.newId(sub(uid, 'consents'))}`, data: { type: 'terms_privacy', granted: true, version: CONSENT_VERSION, createdAt: at } },
    { type: 'set', path: `${sub(uid, 'consents')}/${ctx.store.newId(sub(uid, 'consents'))}`, data: { type: 'ai_personalization', granted: aiPersonalization, version: CONSENT_VERSION, createdAt: at } },
  ]);
  return loadMe(ctx.store, uid);
});
/** Firestore can't store `undefined`; optional fields that were left out stay unchanged. */
function nulls<T extends Record<string, unknown>>(o: T): Data {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v ?? null]));
}
// "Share my current location" (e.g. for an exact weather forecast): needs the location consent first.
route('PUT', '/me/location', 'self:write', async ({ ctx, uid, body, now }) => {
  const b = z.object({ latitude: z.number().min(9).max(15).nullable(), longitude: z.number().min(102).max(108).nullable() }).parse(body);
  if (b.latitude != null && !(await currentConsents(ctx.store, uid)).location?.granted) throw forbidden('location_consent_required');
  await ctx.store.commit([{ type: 'set', path: `profiles/${uid}`, merge: true, data: { latitude: b.latitude, longitude: b.latitude == null ? null : b.longitude, updatedAt: now.toISOString() } }]);
  return { ok: true };
});
route('PUT', '/me/profile', 'self:write', async ({ ctx, uid, body, now }) => {
  const b = profileBody.parse(body);
  if (b.latitude != null || b.longitude != null) {
    if (!(await currentConsents(ctx.store, uid)).location?.granted) throw forbidden('location_consent_required');
  }
  const prev = await ctx.store.get(`profiles/${uid}`);
  await ctx.store.commit([
    { type: 'set', path: `profiles/${uid}`, merge: true, data: { latitude: null, longitude: null, ...prev, ...nulls(b), waterSources: b.waterSources ?? prev?.waterSources ?? [], farmingTypes: b.farmingTypes ?? prev?.farmingTypes ?? [], updatedAt: now.toISOString() } },
    { type: 'update', path: userPath(uid), data: { provinceCode: b.provinceCode, updatedAt: now.toISOString() } },
  ]);
  return loadMe(ctx.store, uid);
});
route('POST', '/me/consents', 'self:write', async ({ ctx, uid, body, now }) => {
  const { type, granted } = z.object({ type: z.enum(['terms_privacy', 'ai_personalization', 'location']), granted: z.boolean() }).parse(body);
  if (type === 'terms_privacy' && !granted) throw badRequest('terms_required', 'To withdraw from the terms, delete your account');
  const writes: Write[] = [{ type: 'set', path: `${sub(uid, 'consents')}/${ctx.store.newId(sub(uid, 'consents'))}`, data: { type, granted, version: CONSENT_VERSION, createdAt: now.toISOString() } }];
  // Withdrawing location consent erases the stored coordinates immediately.
  if (type === 'location' && !granted && (await ctx.store.get(`profiles/${uid}`))) writes.push({ type: 'update', path: `profiles/${uid}`, data: { latitude: null, longitude: null } });
  await ctx.store.commit(writes);
  return { consents: await currentConsents(ctx.store, uid) };
});

const OWN_COLLECTIONS = ['aiUsage', 'aiMessages', 'consents', 'tasks', 'cycles', 'groups', 'events', 'transactions', 'waterSources', 'equipment', 'irrigationLogs', 'soilTests', 'bookmarks', 'notifications', 'settings'];

route('GET', '/me/export', 'self:read', async ({ ctx, uid, now, setHeaders }) => {
  const data: Record<string, unknown> = {
    exportedAt: now.toISOString(),
    notice: 'All personal data Smart Agriculture holds about you.',
    ...(await loadMe(ctx.store, uid)),
  };
  for (const c of OWN_COLLECTIONS) data[c] = (await ctx.store.query(sub(uid, c))).map(withId);
  data.cases = (await ctx.store.query('cases', [['farmerId', '==', uid]])).map(withId);
  data.listings = (await ctx.store.query('listings', [['sellerId', '==', uid]])).map(withId);
  data.coopApplications = (await ctx.store.query('coopApplications', [['userId', '==', uid]])).map(withId);
  data.communityPosts = (await ctx.store.query('posts', [['authorId', '==', uid]])).map(withId);
  data.disasterReports = (await ctx.store.query('disasters', [['reporterId', '==', uid]])).map(withId);
  setHeaders({ 'Content-Disposition': `attachment; filename="smart-agriculture-data-${now.toISOString().slice(0, 10)}.json"` });
  return data;
});

route('DELETE', '/me', 'self:write', async ({ ctx, uid, body }) => {
  const { confirm } = z.object({ confirm: z.string().trim().min(3).max(254) }).parse(body);
  const u = (await ctx.store.get(userPath(uid)))!;
  // Guests have neither a phone nor an email: they type DELETE (or លុប) instead.
  const guest = !u.phone && !u.email;
  const ok = guest ? ['DELETE', 'លុប'].includes(confirm.trim().toUpperCase())
    : (u.phone && normalizeCambodianPhone(confirm) === u.phone) || (u.email && confirm.toLowerCase() === u.email);
  if (!ok) throw badRequest('confirmation_mismatch', 'Type your phone number or email to confirm');
  const writes: Write[] = [];
  for (const c of OWN_COLLECTIONS) for (const r of await ctx.store.query(sub(uid, c))) writes.push({ type: 'delete', path: `${sub(uid, c)}/${r.id}` });
  // Listings are taken down; cases stay with the officers but lose the farmer's name and phone.
  for (const r of await ctx.store.query('listings', [['sellerId', '==', uid]])) writes.push({ type: 'delete', path: `listings/${r.id}` });
  for (const r of await ctx.store.query('cases', [['farmerId', '==', uid]])) writes.push({ type: 'update', path: `cases/${r.id}`, data: { farmerName: null, farmerPhone: null, status: 'closed' } });
  for (const r of await ctx.store.query('coopApplications', [['userId', '==', uid]])) writes.push({ type: 'delete', path: `coopApplications/${r.id}` });
  for (const r of await ctx.store.query('posts', [['authorId', '==', uid]])) writes.push({ type: 'update', path: `posts/${r.id}`, data: { status: 'removed', authorName: null } });
  // Disaster reports: unchecked ones go; checked ones stay for other farmers' safety, without the name.
  for (const r of await ctx.store.query('disasters', [['reporterId', '==', uid]])) {
    writes.push(r.data.status === 'pending' ? { type: 'delete', path: `disasters/${r.id}` } : { type: 'update', path: `disasters/${r.id}`, data: { reporterName: null } });
  }
  writes.push({ type: 'delete', path: `profiles/${uid}` }, { type: 'delete', path: userPath(uid) });
  for (let i = 0; i < writes.length; i += 400) await ctx.store.commit(writes.slice(i, i + 400));
  return { ok: true };
});

/* ---------------- Owned records (tasks, crops, animals, money, water, soil) ---------------- */
async function owned(store: Store, uid: string, coll: string, id: string | null | undefined) {
  if (!id) return null;
  const d = await store.get(`${sub(uid, coll)}/${id}`);
  if (!d) throw badRequest('invalid_reference', 'Linked record not found');
  return d;
}
async function getOwn(store: Store, uid: string, coll: string, id: string) {
  const d = await store.get(`${sub(uid, coll)}/${id}`);
  if (!d) throw notFound();
  return d;
}
async function create(c: Call, coll: string, data: Data) {
  const id = c.ctx.store.newId(sub(c.uid, coll));
  const at = c.now.toISOString();
  const row = { ...nulls(data), createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `${sub(c.uid, coll)}/${id}`, data: row }]);
  c.setStatus(201);
  return { id, ...row };
}
async function remove(c: Call, coll: string) {
  await getOwn(c.ctx.store, c.uid, coll, c.params[0]);
  await c.ctx.store.commit([{ type: 'delete', path: `${sub(c.uid, coll)}/${c.params[0]}` }]);
  return { ok: true };
}
const list = async (c: Call, coll: string) => (await c.ctx.store.query(sub(c.uid, coll))).map(withId) as (Data & { id: string })[];

route('GET', '/me/tasks', 'self:read', async (c) => {
  const from = c.q.get('from'), to = c.q.get('to');
  const tasks = (await list(c, 'tasks'))
    .filter((t) => (!from || (t.dueDate as string) >= from) && (!to || (t.dueDate as string) <= to))
    .sort((a, b) => String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999')) || String(a.dueTime ?? '').localeCompare(String(b.dueTime ?? '')) || String(a.createdAt).localeCompare(String(b.createdAt)));
  return { tasks };
});
route('POST', '/me/tasks', 'self:write', async (c) => {
  const b = taskBody.parse(c.body);
  await owned(c.ctx.store, c.uid, 'cycles', b.cropCycleId);
  return { task: await create(c, 'tasks', { done: false, ...b }) };
});
route('PATCH', '/me/tasks/:id', 'self:write', async (c) => {
  const b = taskBase.partial().parse(c.body);
  const store = c.ctx.store;
  const before = await getOwn(store, c.uid, 'tasks', c.params[0]);
  const at = c.now.toISOString();
  const task: Data & { id: string } = { ...before, ...nulls(b), updatedAt: at, id: c.params[0] };
  const writes: Write[] = [];
  let next = null;
  // Completing a repeating task schedules the next one; the completed one stays as history.
  if (b.done === true && !before.done && task.recurrence !== 'none' && task.dueDate) {
    const id = store.newId(sub(c.uid, 'tasks'));
    next = { id, title: task.title, category: task.category, dueTime: task.dueTime ?? null, recurrence: task.recurrence, cropCycleId: task.cropCycleId ?? null, notes: task.notes ?? null,
      dueDate: nextOccurrence(task.dueDate as string, task.recurrence as 'daily' | 'weekly'), done: false, createdAt: at, updatedAt: at };
    const { id: _i, ...data } = next;
    writes.push({ type: 'set', path: `${sub(c.uid, 'tasks')}/${id}`, data });
    task.recurrence = 'none';
  }
  const { id: _id, ...data } = task;
  writes.unshift({ type: 'set', path: `${sub(c.uid, 'tasks')}/${c.params[0]}`, data });
  await store.commit(writes);
  return { task, next };
});
route('DELETE', '/me/tasks/:id', 'self:write', (c) => remove(c, 'tasks'));

const STATUS_ORDER: Record<string, number> = { growing: 0, planned: 1 };
route('GET', '/me/crop-cycles', 'self:read', async (c) => ({
  cycles: (await list(c, 'cycles')).sort((a, b) => (STATUS_ORDER[a.status as string] ?? 2) - (STATUS_ORDER[b.status as string] ?? 2) || byDesc((x: Data) => x.plantedOn as string)(a, b)),
}));
route('POST', '/me/crop-cycles', 'self:write', async (c) => ({ cycle: await create(c, 'cycles', cycleBody.parse(c.body)) }));
route('PATCH', '/me/crop-cycles/:id', 'self:write', async (c) => {
  const b = cycleBase.partial().parse(c.body);
  const before = await getOwn(c.ctx.store, c.uid, 'cycles', c.params[0]);
  if (b.status === 'harvested' && !b.harvestedOn) b.harvestedOn = c.now.toISOString().slice(0, 10);
  const cycle = { ...before, ...nulls(b), updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: `${sub(c.uid, 'cycles')}/${c.params[0]}`, data: cycle }]);
  return { cycle: { id: c.params[0], ...cycle } };
});
route('DELETE', '/me/crop-cycles/:id', 'self:write', (c) => remove(c, 'cycles'));

route('GET', '/me/animal-groups', 'self:read', async (c) => ({
  groups: (await list(c, 'groups')).sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || String(a.name).localeCompare(String(b.name))),
}));
route('POST', '/me/animal-groups', 'self:write', async (c) => ({ group: await create(c, 'groups', { active: true, ...groupBody.parse(c.body) }) }));
route('DELETE', '/me/animal-groups/:id', 'self:write', async (c) => {
  await getOwn(c.ctx.store, c.uid, 'groups', c.params[0]);
  const events = await c.ctx.store.query(sub(c.uid, 'events'), [['groupId', '==', c.params[0]]]);
  await c.ctx.store.commit([{ type: 'delete', path: `${sub(c.uid, 'groups')}/${c.params[0]}` }, ...events.map((e): Write => ({ type: 'delete', path: `${sub(c.uid, 'events')}/${e.id}` }))]);
  return { ok: true };
});
route('GET', '/me/animal-groups/:id/events', 'self:read', async (c) => {
  await getOwn(c.ctx.store, c.uid, 'groups', c.params[0]);
  const rows = (await c.ctx.store.query(sub(c.uid, 'events'), [['groupId', '==', c.params[0]]])).map(withId) as (Data & { id: string })[];
  return { events: rows.sort((a, b) => byDesc((x: Data) => x.eventDate as string)(a, b) || byDesc((x: Data) => x.createdAt as string)(a, b)) };
});
/** Births/purchases add to the head count, deaths/sales subtract — in the same write. */
route('POST', '/me/animal-groups/:id/events', 'self:write', async (c) => {
  const b = eventBody.parse(c.body);
  const effect = COUNT_EFFECT[b.type] ?? 0;
  if (effect !== 0 && !b.count) throw badRequest('count_required', 'Enter how many animals');
  const change = effect * (b.count ?? 0);
  const group = await getOwn(c.ctx.store, c.uid, 'groups', c.params[0]);
  const head = group.headCount as number;
  if (head + change < 0) throw badRequest('count_exceeds_group', `The group has ${head}`);
  const id = c.ctx.store.newId(sub(c.uid, 'events'));
  const at = c.now.toISOString();
  const event = { ...nulls(b), groupId: c.params[0], countChange: change, createdAt: at };
  const updated = { ...group, ...(change ? { headCount: head + change, updatedAt: at } : {}) };
  await c.ctx.store.commit([
    { type: 'set', path: `${sub(c.uid, 'events')}/${id}`, data: event },
    ...(change ? [{ type: 'update', path: `${sub(c.uid, 'groups')}/${c.params[0]}`, data: { headCount: head + change, updatedAt: at } } as Write] : []),
  ]);
  c.setStatus(201);
  return { event: { id, ...event }, group: { id: c.params[0], ...updated } };
});
route('DELETE', '/me/animal-events/:id', 'self:write', async (c) => {
  const event = await getOwn(c.ctx.store, c.uid, 'events', c.params[0]);
  const writes: Write[] = [{ type: 'delete', path: `${sub(c.uid, 'events')}/${c.params[0]}` }];
  const change = (event.countChange as number) ?? 0;
  if (change) {
    const g = await c.ctx.store.get(`${sub(c.uid, 'groups')}/${event.groupId}`);
    if (g) {
      if ((g.headCount as number) - change < 0) throw badRequest('count_exceeds_group');
      writes.push({ type: 'update', path: `${sub(c.uid, 'groups')}/${event.groupId}`, data: { headCount: (g.headCount as number) - change, updatedAt: c.now.toISOString() } });
    }
  }
  await c.ctx.store.commit(writes);
  return { ok: true };
});

/* Money: riel are whole numbers, dollars kept as cents; never converted between currencies. */
const toMinor = (amount: number, cur: string) => (cur === 'USD' ? Math.round(amount * 100) : Math.round(amount));
const fromMinor = (minor: number, cur: string) => (cur === 'USD' ? minor / 100 : minor);
const presentTx = (t: Data & { id: string }) => { const { amountMinor, ...rest } = t; return { cropCycleId: null, animalGroupId: null, note: null, ...rest, amount: fromMinor(amountMinor as number, t.currency as string) }; };
async function txRows(c: Call) {
  const from = c.q.get('from'), to = c.q.get('to'), cycle = c.q.get('cropCycleId');
  return (await list(c, 'transactions')).filter((t) =>
    (!from || (t.occurredOn as string) >= from) && (!to || (t.occurredOn as string) <= to) && (!cycle || t.cropCycleId === cycle));
}
route('GET', '/me/transactions', 'self:read', async (c) => ({
  transactions: (await txRows(c)).sort((a, b) => byDesc((x: Data) => x.occurredOn as string)(a, b) || byDesc((x: Data) => x.createdAt as string)(a, b)).slice(0, 500).map(presentTx),
}));
route('POST', '/me/transactions', 'self:write', async (c) => {
  const { amount, ...b } = txBody.parse(c.body);
  await owned(c.ctx.store, c.uid, 'cycles', b.cropCycleId);
  await owned(c.ctx.store, c.uid, 'groups', b.animalGroupId);
  return { transaction: presentTx(await create(c, 'transactions', { ...b, amountMinor: toMinor(amount, b.currency) })) };
});
route('DELETE', '/me/transactions/:id', 'self:write', (c) => remove(c, 'transactions'));
route('GET', '/me/finance/summary', 'self:read', async (c) => {
  const rows = await txRows(c);
  const cat = new Map<string, { currency: string; kind: string; category: string; total: number; count: number }>();
  const cyc = new Map<string, { cropCycleId: string; currency: string; kind: string; total: number }>();
  for (const t of rows) {
    const k = `${t.currency}|${t.kind}|${t.category}`;
    const e = cat.get(k) ?? { currency: t.currency as string, kind: t.kind as string, category: t.category as string, total: 0, count: 0 };
    e.total += t.amountMinor as number; e.count += 1; cat.set(k, e);
    if (t.cropCycleId) {
      const ck = `${t.cropCycleId}|${t.currency}|${t.kind}`;
      const ce = cyc.get(ck) ?? { cropCycleId: t.cropCycleId as string, currency: t.currency as string, kind: t.kind as string, total: 0 };
      ce.total += t.amountMinor as number; cyc.set(ck, ce);
    }
  }
  const totals: Record<string, { income: number; expense: number; profit: number }> = {};
  for (const r of cat.values()) (totals[r.currency] ??= { income: 0, expense: 0, profit: 0 })[r.kind as 'income' | 'expense'] += fromMinor(r.total, r.currency);
  for (const [cur, t] of Object.entries(totals)) t.profit = cur === 'USD' ? Math.round((t.income - t.expense) * 100) / 100 : t.income - t.expense;
  return {
    range: { from: c.q.get('from'), to: c.q.get('to') },
    totals,
    byCategory: [...cat.values()].map((r) => ({ ...r, total: fromMinor(r.total, r.currency) })),
    byCycle: [...cyc.values()].map((r) => ({ ...r, total: fromMinor(r.total, r.currency) })),
  };
});
route('GET', '/me/finance/export.csv', 'self:read', async (c) => {
  const rows = (await txRows(c)).sort(byAsc((x: Data) => x.occurredOn as string));
  const cycles = new Map((await list(c, 'cycles')).map((x) => [x.id, x.crop as string]));
  const groups = new Map((await list(c, 'groups')).map((x) => [x.id, x.name as string]));
  const header = ['date', 'type', 'category', 'amount', 'currency', 'crop_cycle', 'animal_group', 'note'];
  const lines = rows.map((t) => [t.occurredOn, t.kind, t.category, fromMinor(t.amountMinor as number, t.currency as string), t.currency,
    t.cropCycleId ? cycles.get(t.cropCycleId as string) : null, t.animalGroupId ? groups.get(t.animalGroupId as string) : null, t.note].map(csvCell).join(','));
  c.setHeaders({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="farm-finance-${c.now.toISOString().slice(0, 10)}.csv"` });
  return '﻿' + [header.join(','), ...lines].join('\r\n') + '\r\n'; // BOM so Excel reads Khmer correctly
});

/* ---------------- Weather (Open-Meteo, called directly from the phone) ---------------- */
route('GET', '/me/weather', 'self:read', async (c) => {
  const p = await c.ctx.store.get(`profiles/${c.uid}`);
  const consents = await currentConsents(c.ctx.store, c.uid);
  let lat: number, lng: number, basis: 'farm_gps' | 'province';
  if (consents.location?.granted && p?.latitude != null && p.longitude != null) [lat, lng, basis] = [p.latitude as number, p.longitude as number, 'farm_gps'];
  else if (p?.provinceCode && PROVINCE_CENTROIDS[p.provinceCode as string]) { [lat, lng] = PROVINCE_CENTROIDS[p.provinceCode as string]; basis = 'province'; }
  else throw badRequest('location_required', 'Set your province in your farm profile');
  const doFetch = c.ctx.fetch ?? fetch;
  let data;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await doFetch(openMeteoUrl(lat, lng), { signal: ctrl.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) throw new Error(`open-meteo ${res.status}`);
    data = parseOpenMeteo(await res.json(), c.now);
  } catch {
    throw new HttpError(502, 'weather_unavailable', 'The weather provider did not respond');
  }
  return { ...data, location: { basis, provinceCode: p?.provinceCode ?? null, lat: basis === 'farm_gps' ? lat : null, lng: basis === 'farm_gps' ? lng : null }, advice: fieldAdvice(data) };
});

/* ---------------- Water and soil ---------------- */
route('GET', '/me/water-sources', 'self:read', async (c) => ({ sources: (await list(c, 'waterSources')).sort(byAsc((x: Data) => x.name as string)) }));
route('POST', '/me/water-sources', 'self:write', async (c) => ({ source: await create(c, 'waterSources', sourceBody.parse(c.body)) }));
route('DELETE', '/me/water-sources/:id', 'self:write', (c) => remove(c, 'waterSources'));
route('GET', '/me/irrigation-equipment', 'self:read', async (c) => ({ equipment: (await list(c, 'equipment')).sort(byAsc((x: Data) => x.name as string)) }));
route('POST', '/me/irrigation-equipment', 'self:write', async (c) => ({ equipment: await create(c, 'equipment', equipmentBody.parse(c.body)) }));
route('DELETE', '/me/irrigation-equipment/:id', 'self:write', (c) => remove(c, 'equipment'));
route('GET', '/me/irrigation-logs', 'self:read', async (c) => {
  const rows = (await list(c, 'irrigationLogs')).sort((a, b) => byDesc((x: Data) => x.irrigatedOn as string)(a, b) || byDesc((x: Data) => x.createdAt as string)(a, b));
  const since = new Date(c.now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const recent = rows.filter((r) => (r.irrigatedOn as string) >= since);
  return {
    logs: rows.slice(0, 200),
    last30Days: { volumeM3: recent.reduce((s, r) => s + ((r.volumeM3 as number) ?? 0), 0), hours: recent.reduce((s, r) => s + ((r.hours as number) ?? 0), 0), count: recent.length },
  };
});
route('POST', '/me/irrigation-logs', 'self:write', async (c) => {
  const b = logBody.parse(c.body);
  await owned(c.ctx.store, c.uid, 'cycles', b.cropCycleId);
  await owned(c.ctx.store, c.uid, 'waterSources', b.sourceId);
  const equipment = await owned(c.ctx.store, c.uid, 'equipment', b.equipmentId);
  let volumeM3 = b.volumeM3 ?? null;
  let volumeEstimated = false;
  // Estimate only when the farmer gave hours and the pump has a known flow; never guess otherwise.
  if (volumeM3 == null && b.hours != null && equipment?.flowM3PerHour) {
    volumeM3 = Math.round(b.hours * (equipment.flowM3PerHour as number) * 10) / 10;
    volumeEstimated = true;
  }
  return { log: await create(c, 'irrigationLogs', { ...b, volumeM3, volumeEstimated }) };
});
route('DELETE', '/me/irrigation-logs/:id', 'self:write', (c) => remove(c, 'irrigationLogs'));
const withInterpretation = (t: Data & { id: string }) => ({ ...t, interpretation: interpretSoil(t as never) });
route('GET', '/me/soil-tests', 'self:read', async (c) => ({ tests: (await list(c, 'soilTests')).sort(byDesc((x: Data) => x.sampledOn as string)).map(withInterpretation) }));
route('POST', '/me/soil-tests', 'self:write', async (c) => {
  const b = soilBody.parse(c.body);
  await owned(c.ctx.store, c.uid, 'cycles', b.cropCycleId);
  return { test: withInterpretation(await create(c, 'soilTests', b)) };
});
route('DELETE', '/me/soil-tests/:id', 'self:write', (c) => remove(c, 'soilTests'));

/* ---------------- Notifications ---------------- */
/** In-app notification for another user, unless they switched that kind off. */
async function notify(c: Call, userId: string, pref: 'cases' | 'market', kind: string, titleKey: string, params: Record<string, string>, link: string) {
  const prefs = await c.ctx.store.get(`${sub(userId, 'settings')}/notifications`);
  if (prefs && prefs[pref] === false) return;
  const id = c.ctx.store.newId(sub(userId, 'notifications'));
  await c.ctx.store.commit([{ type: 'set', path: `${sub(userId, 'notifications')}/${id}`, data: { kind, titleKey, params, link, readAt: null, from: c.uid, createdAt: c.now.toISOString() } }]);
}
route('GET', '/me/notifications', 'self:read', async (c) => {
  const rows = (await list(c, 'notifications')).sort(byDesc((x: Data) => x.createdAt as string));
  return { notifications: rows.slice(0, 50).map(({ from: _f, ...n }) => n), unread: rows.filter((n) => !n.readAt).length };
});
route('POST', '/me/notifications/read', 'self:write', async (c) => {
  const { ids } = z.object({ ids: z.array(docId).max(100).optional() }).parse(c.body);
  const rows = (await list(c, 'notifications')).filter((n) => !n.readAt && (!ids?.length || ids.includes(n.id)));
  if (rows.length) await c.ctx.store.commit(rows.map((n) => ({ type: 'update', path: `${sub(c.uid, 'notifications')}/${n.id}`, data: { readAt: c.now.toISOString() } })));
  return { ok: true };
});
route('GET', '/me/notifications/prefs', 'self:read', async (c) => ({ prefs: { ...DEFAULT_PREFS, ...(await c.ctx.store.get(`${sub(c.uid, 'settings')}/notifications`)) } }));
route('PUT', '/me/notifications/prefs', 'self:write', async (c) => {
  const b = prefsBody.parse(c.body);
  const prefs = { ...DEFAULT_PREFS, ...(await c.ctx.store.get(`${sub(c.uid, 'settings')}/notifications`)), ...b };
  await c.ctx.store.commit([{ type: 'set', path: `${sub(c.uid, 'settings')}/notifications`, data: prefs }]);
  return { prefs };
});

/* ---------------- Library (approved documents; staff review with four eyes) ---------------- */
const summary = (d: Data & { id: string }) => {
  const { bodyKm: _b, bodyEn: _e, pdfText: _p, ...s } = d;
  return { isDemo: false, reviewedAt: null, ...s };
};
const docFilter = (c: Call) => (d: Data) => {
  const cat = c.q.get('category'), sub = c.q.get('subcategory'), q = c.q.get('q')?.trim();
  if (cat && d.category !== cat) return false;
  if (sub && d.subcategory !== sub) return false;
  // Same or similar words in the title, summary, publisher or the typed "other" category.
  if (q && searchScore(q, [d.titleKm, d.titleEn, d.summaryKm, d.summaryEn, d.publisher, d.categoryOther].filter((v) => typeof v === 'string').join(' \n ')) === 0) return false;
  return true;
};
route('GET', '/library', 'self:read', async (c) => ({
  documents: (await c.ctx.store.query('library', [['status', '==', 'approved']])).map(withId).filter(docFilter(c))
    .sort((a, b) => byDesc((x: Data) => x.publishedOn as string)(a, b) || byDesc((x: Data) => x.updatedAt as string)(a, b)).slice(0, 500).map(summary),
}));
route('GET', '/library/bookmarks', 'self:read', async (c) => {
  const marks = (await list(c, 'bookmarks')).sort(byDesc((x: Data) => x.createdAt as string));
  const docs = await Promise.all(marks.map(async (m) => ({ id: m.id, d: await c.ctx.store.get(`library/${m.id}`).catch(() => null) })));
  return { documents: docs.filter((x) => x.d?.status === 'approved').map((x) => summary({ id: x.id, ...x.d! })) };
});
route('GET', '/library/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const d = await c.ctx.store.get(`library/${id}`).catch(() => null);
  if (!d || (d.status !== 'approved' && !can(c.role, 'knowledge:manage'))) throw notFound();
  const bm = await c.ctx.store.get(`${sub(c.uid, 'bookmarks')}/${id}`);
  const { pdfText: _p, ...doc } = d;
  return { document: { isDemo: false, reviewedAt: null, ...doc, id }, bookmarked: !!bm };
});
route('PUT', '/library/:id/bookmark', 'self:write', async (c) => {
  const d = await c.ctx.store.get(`library/${c.params[0]}`).catch(() => null);
  if (!d || d.status !== 'approved') throw notFound();
  await c.ctx.store.commit([{ type: 'set', path: `${sub(c.uid, 'bookmarks')}/${c.params[0]}`, data: { createdAt: c.now.toISOString() } }]);
  return { bookmarked: true };
});
route('DELETE', '/library/:id/bookmark', 'self:write', async (c) => {
  await c.ctx.store.commit([{ type: 'delete', path: `${sub(c.uid, 'bookmarks')}/${c.params[0]}` }]);
  return { bookmarked: false };
});
async function audit(c: Call, action: string, targetType: string, targetId: string, metadata: Data = {}) {
  const id = c.ctx.store.newId('audit');
  return { type: 'set', path: `audit/${id}`, data: { actorId: c.uid, action, targetType, targetId, metadata, createdAt: c.now.toISOString() } } as Write;
}
route('GET', '/admin/library', 'knowledge:manage', async (c) => {
  const status = c.q.get('status');
  const rows = status ? await c.ctx.store.query('library', [['status', '==', status]]) : await c.ctx.store.query('library');
  return { documents: rows.map(withId).filter(docFilter(c)).sort(byDesc((x: Data) => x.updatedAt as string)).slice(0, 200).map(summary) };
});
route('POST', '/admin/library', 'knowledge:manage', async (c) => {
  const { pdfText, ...b } = docBody.parse(c.body);
  const id = c.ctx.store.newId('library');
  const at = c.now.toISOString();
  // Published at once: the admin who adds a document is trusted (no second reviewer).
  const doc = { ...nulls(b), status: 'approved', createdBy: c.uid, reviewedBy: c.uid, reviewedAt: at, isDemo: false, createdAt: at, updatedAt: at };
  const text = pdfText ? await aiTextWrites(c, 'library', id, { title: b.titleKm, pdfUrl: b.pdfUrl }, pdfText, 'pdf') : await aiStubWrites(c, 'library', id, { title: b.titleKm, pdfUrl: b.pdfUrl });
  await c.ctx.store.commit([{ type: 'set', path: `library/${id}`, data: doc }, ...text, await audit(c, 'document.created', 'document', id)]);
  c.setStatus(201);
  return { document: { id, ...doc } };
});
const TRANSITIONS: Record<string, { from: string[]; to: string; action: string; fourEyes?: boolean }> = {
  submit: { from: ['draft'], to: 'in_review', action: 'document.submitted' },
  approve: { from: ['draft', 'in_review'], to: 'approved', action: 'document.approved' },
  archive: { from: ['draft', 'in_review', 'approved'], to: 'archived', action: 'document.archived' },
  return: { from: ['in_review'], to: 'draft', action: 'document.returned' },
};
route('POST', '/admin/library/:id/(submit|approve|archive|return)', 'knowledge:manage', async (c) => {
  const [id, step] = c.params;
  const t = TRANSITIONS[step];
  const d = await c.ctx.store.get(`library/${id}`);
  if (!d) throw notFound();
  if (!t.from.includes(d.status as string)) throw new HttpError(409, 'invalid_transition', `Cannot ${step} a ${d.status} document`);
  if (t.fourEyes && d.createdBy === c.uid) throw forbidden('reviewer_must_differ');
  const meta: Data = {};
  if (step === 'return') meta.note = z.object({ note: z.string().trim().min(3).max(500) }).parse(c.body).note;
  const at = c.now.toISOString();
  const patch = { status: t.to, updatedAt: at, ...(t.to === 'approved' ? { reviewedBy: c.uid, reviewedAt: at } : {}) };
  await c.ctx.store.commit([{ type: 'update', path: `library/${id}`, data: patch }, await audit(c, t.action, 'document', id, meta)]);
  return { document: { id, ...d, ...patch } };
});

/** Editing text sends it back to draft: whoever wrote the current text can't also approve it. */
// Cover image only (made in the app from page 1 of the PDF): no new review needed, the text is unchanged.
route('PUT', '/admin/library/:id/thumbnail', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = z.object({ thumbnail: z.string().max(200_000).regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/), pdfText: z.string().max(60_000).nullish() }).parse(c.body);
  const d = await c.ctx.store.get(`library/${id}`);
  if (!d) throw notFound();
  // Text the AI already read stays (it is better than what PDF.js gets).
  const text = b.pdfText && (await aiEntry(c.ctx.store, 'library', id))?.by !== 'ai' ? await aiTextWrites(c, 'library', id, { title: String(d.titleKm ?? '') }, b.pdfText, 'pdf') : [];
  await c.ctx.store.commit([{ type: 'update', path: `library/${id}`, data: { thumbnail: b.thumbnail } }, ...text]);
  return { ok: true };
});
route('PATCH', '/admin/library/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const { pdfText, ...b } = docBody.partial().parse(c.body);
  const d = await c.ctx.store.get(`library/${id}`);
  if (!d) throw notFound();
  const at = c.now.toISOString();
  // Edits stay published (an archived document stays archived until approved again).
  // A new PDF brings its own text (or none until it is read again for the AI).
  const title = String(b.titleKm ?? d.titleKm ?? '');
  const text = pdfText ? await aiTextWrites(c, 'library', id, { title, pdfUrl: b.pdfUrl ?? (d.pdfUrl as string | null) }, pdfText, 'pdf')
    : b.pdfUrl !== undefined && (b.pdfUrl ?? null) !== (d.pdfUrl ?? null)
      ? (b.pdfUrl ? await aiStubWrites(c, 'library', id, { title, pdfUrl: b.pdfUrl }) : await aiTextWrites(c, 'library', id, { title }, null, 'pdf')) : [];
  const patch = { ...nulls(b), status: d.status === 'archived' ? 'archived' : 'approved', reviewedBy: c.uid, reviewedAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'update', path: `library/${id}`, data: patch }, ...text, await audit(c, 'document.edited', 'document', id, { previousStatus: d.status })]);
  return { document: { id, ...d, ...patch } };
});
route('DELETE', '/admin/library/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const d = await c.ctx.store.get(`library/${id}`);
  if (!d) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `library/${id}` }, ...(await aiTextWrites(c, 'library', id, { title: '' }, null, 'pdf')), await audit(c, 'document.deleted', 'document', id, { titleKm: d.titleKm })]);
  return { ok: true };
});

/* ---------------- Officer directory (four-eyes verification) ---------------- */
const publicOfficer = (o: Data & { id: string }) => ({
  id: o.id, name: o.name, title: o.title, organization: o.organization, provinceCode: o.provinceCode, district: o.district ?? null, commune: o.commune ?? null,
  expertise: o.expertise ?? [], phone: o.phone ?? null, email: o.email ?? null, officeAddress: o.officeAddress ?? null, verifiedAt: o.verifiedAt ?? null,
  photo: o.photo ?? null, communes: o.communes ?? [], workingHours: o.workingHours ?? null, canReceiveCases: !!o.userId,
});
route('GET', '/officers', 'self:read', async (c) => {
  const province = c.q.get('province');
  const rows = await c.ctx.store.query('officers', [['status', '==', 'verified'], ...(province ? [['provinceCode', '==', province] as [string, '==', string]] : [])]);
  const district = c.q.get('district')?.trim().toLowerCase(), q = c.q.get('q')?.trim().toLowerCase();
  return { officers: rows.map(withId)
    .filter((o) => (!district || [o.district, ...((o.communes as string[]) ?? [])].some((v) => String(v ?? '').toLowerCase().includes(district)))
      && (!q || [o.name, o.title, o.organization, ...((o.expertise as string[]) ?? [])].some((v) => String(v ?? '').toLowerCase().includes(q))))
    .sort((a, b) => String(a.provinceCode).localeCompare(String(b.provinceCode)) || String(a.name).localeCompare(String(b.name))).map(publicOfficer) };
});
/** `accountPhone` (a phone number or a Google email) → the linked account; the officer must have signed in once. */
async function resolveAccount(store: Store, account: string | null | undefined): Promise<string | null> {
  if (!account) return null;
  const v = account.trim();
  let rows: Row[];
  if (v.includes('@')) rows = await store.query('users', [['email', '==', v.toLowerCase()]]);
  else {
    const phone = normalizeCambodianPhone(v);
    if (!phone) throw badRequest('invalid_phone');
    rows = await store.query('users', [['phone', '==', phone]]);
  }
  if (!rows.length) throw badRequest('account_not_found', 'Ask the officer to sign in to the app once first');
  return rows[0].id;
}
route('GET', '/admin/officers', 'directory:verify', async (c) => {
  const status = c.q.get('status');
  const rows = status ? await c.ctx.store.query('officers', [['status', '==', status]]) : await c.ctx.store.query('officers');
  return { officers: rows.map(withId).sort(byDesc((x: Data) => x.updatedAt as string)).slice(0, 300) };
});
route('POST', '/admin/officers', 'directory:verify', async (c) => {
  const { accountPhone, ...b } = officerBody.parse(c.body);
  const userId = await resolveAccount(c.ctx.store, accountPhone);
  const id = c.ctx.store.newId('officers');
  const at = c.now.toISOString();
  const o = { ...nulls(b), userId, status: 'pending', createdBy: c.uid, verifiedBy: null, verifiedAt: null, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `officers/${id}`, data: o }, await audit(c, 'officer.created', 'officer', id)]);
  c.setStatus(201);
  return { officer: { id, ...o } };
});
route('POST', '/admin/officers/:id/verify', 'directory:verify', async (c) => {
  const id = c.params[0];
  const o = await c.ctx.store.get(`officers/${id}`);
  if (!o) throw notFound();
  if (o.status !== 'pending') throw new HttpError(409, 'invalid_transition');
  if (o.createdBy === c.uid) throw forbidden('verifier_must_differ');
  const at = c.now.toISOString();
  const patch = { status: 'verified', verifiedBy: c.uid, verifiedAt: at, updatedAt: at };
  const writes: Write[] = [{ type: 'update', path: `officers/${id}`, data: patch }, await audit(c, 'officer.verified', 'officer', id)];
  // The linked account answers cases for this province (read by the Firestore rules).
  if (o.userId) {
    const u = await c.ctx.store.get(`users/${o.userId}`);
    if (u) writes.push({ type: 'update', path: `users/${o.userId}`, data: { officerProvinces: [...new Set([...((u.officerProvinces as string[]) ?? []), o.provinceCode as string])], updatedAt: at } });
  }
  await c.ctx.store.commit(writes);
  return { officer: { id, ...o, ...patch } };
});
route('POST', '/admin/officers/:id/reject', 'directory:verify', async (c) => {
  const id = c.params[0];
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(c.body);
  const o = await c.ctx.store.get(`officers/${id}`);
  if (!o) throw notFound();
  const patch = { status: 'rejected', updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'update', path: `officers/${id}`, data: patch }, await audit(c, 'officer.rejected', 'officer', id, { reason })]);
  return { officer: { id, ...o, ...patch } };
});

/** Provinces an officer's account answers cases for = their remaining verified entries. */
async function provincesWrite(c: Call, userId: string | null | undefined, without: string): Promise<Write[]> {
  if (!userId) return [];
  const u = await c.ctx.store.get(`users/${userId}`);
  if (!u) return [];
  const rows = await c.ctx.store.query('officers', [['userId', '==', userId]]);
  const provinces = [...new Set(rows.filter((r) => r.id !== without && r.data.status === 'verified').map((r) => r.data.provinceCode as string))];
  return [{ type: 'update', path: `users/${userId}`, data: { officerProvinces: provinces, updatedAt: c.now.toISOString() } }];
}
/** Changing an entry needs a second admin to verify it again (it leaves the public directory until then). */
route('PATCH', '/admin/officers/:id', 'directory:verify', async (c) => {
  const id = c.params[0];
  const { accountPhone, ...b } = officerBody.partial().parse(c.body);
  const o = await c.ctx.store.get(`officers/${id}`);
  if (!o) throw notFound();
  const userId = accountPhone === undefined ? (o.userId as string | null) ?? null : await resolveAccount(c.ctx.store, accountPhone);
  const at = c.now.toISOString();
  const patch = { ...nulls(b), userId, status: 'pending', createdBy: c.uid, verifiedBy: null, verifiedAt: null, updatedAt: at };
  const writes: Write[] = [{ type: 'update', path: `officers/${id}`, data: patch }, await audit(c, 'officer.edited', 'officer', id, { previousStatus: o.status })];
  if (o.status === 'verified') writes.push(...await provincesWrite(c, o.userId as string, id));
  await c.ctx.store.commit(writes);
  return { officer: { id, ...o, ...patch } };
});
route('DELETE', '/admin/officers/:id', 'directory:verify', async (c) => {
  const id = c.params[0];
  const o = await c.ctx.store.get(`officers/${id}`);
  if (!o) throw notFound();
  await c.ctx.store.commit([
    { type: 'delete', path: `officers/${id}` },
    ...(o.status === 'verified' ? await provincesWrite(c, o.userId as string, id) : []),
    await audit(c, 'officer.deleted', 'officer', id, { name: o.name }),
  ]);
  return { ok: true };
});

/* ---------------- Cases (farmer ↔ officers of the farm's province) ---------------- */
const presentCase = (r: Data & { id: string }) => {
  const { farmerName: _n, farmerPhone: _p, ...rest } = r;
  return rest;
};
async function caseAccess(c: Call, id: string) {
  const k = await c.ctx.store.get(`cases/${id}`).catch(() => null);
  if (!k) throw notFound();
  if (k.farmerId === c.uid) return { k, as: 'farmer' as const };
  if (can(c.role, 'cases:respond')) {
    if (can(c.role, 'users:manage')) return { k, as: 'officer' as const };
    const u = await c.ctx.store.get(`users/${c.uid}`);
    if (((u?.officerProvinces as string[]) ?? []).includes(k.provinceCode as string)) return { k, as: 'officer' as const };
  }
  throw notFound();
}
route('POST', '/cases', 'self:write', async (c) => {
  const b = caseBody.parse(c.body);
  const store = c.ctx.store;
  const mine = await store.query('cases', [['farmerId', '==', c.uid]]);
  if (mine.filter((r) => r.data.status === 'open').length >= MAX_OPEN_CASES) throw new HttpError(429, 'too_many_open_cases');
  let province = b.provinceCode ?? ((await store.get(`profiles/${c.uid}`))?.provinceCode as string | undefined);
  if (b.officerId) {
    // Asking a particular officer: the case goes to that officer's province, so they can answer it.
    const o = await store.get(`officers/${b.officerId}`).catch(() => null);
    if (!o || o.status !== 'verified') throw badRequest('invalid_reference');
    province = o.provinceCode as string;
  }
  if (!province) throw badRequest('location_required');
  const u = (await store.get(`users/${c.uid}`))!;
  const id = store.newId('cases');
  const at = c.now.toISOString();
  const k = {
    farmerId: c.uid, provinceCode: province, type: b.type, title: b.title, description: b.description, officerId: b.officerId ?? null,
    urgent: ['outbreak', 'poisoning', 'mass_deaths'].includes(b.type), status: 'open', createdAt: at, updatedAt: at,
    // Officers see the farmer's name and phone so they can call.
    farmerName: u.displayName ?? null, farmerPhone: u.phone ?? null,
  };
  await store.commit([{ type: 'set', path: `cases/${id}`, data: k }]);
  // Tell every linked officer in the province.
  const covering = await store.query('officers', [['status', '==', 'verified'], ['provinceCode', '==', province]]);
  for (const o of covering) if (o.data.userId) await notify(c, o.data.userId as string, 'cases', 'case_new', 'notif.caseNew', { title: k.title }, `/officer/cases/${id}`).catch(() => undefined);
  c.setStatus(201);
  return { case: presentCase({ id, ...k }) };
});
route('GET', '/cases', 'self:read', async (c) => ({
  cases: (await c.ctx.store.query('cases', [['farmerId', '==', c.uid]])).map(withId).sort(byDesc((x: Data) => x.updatedAt as string)).map(presentCase),
}));
route('GET', '/cases/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const { k, as } = await caseAccess(c, id);
  const messages = (await c.ctx.store.query(`cases/${id}/messages`)).map(withId).sort(byAsc((x: Data) => x.createdAt as string))
    .map((m) => ({ id: m.id, authorRole: m.authorRole, body: m.body, createdAt: m.createdAt }));
  return { case: presentCase({ id, ...k }), messages, viewerRole: as, ...(as === 'officer' ? { farmer: { name: k.farmerName ?? null, phone: k.farmerPhone ?? null } } : {}) };
});
route('POST', '/cases/:id/messages', 'self:write', async (c) => {
  const id = c.params[0];
  const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(c.body);
  const { k, as } = await caseAccess(c, id);
  if (k.status === 'closed') throw new HttpError(409, 'case_closed');
  const mid = c.ctx.store.newId(`cases/${id}/messages`);
  const at = c.now.toISOString();
  const m = { authorId: c.uid, authorRole: as, body, createdAt: at };
  await c.ctx.store.commit([
    { type: 'set', path: `cases/${id}/messages/${mid}`, data: m },
    { type: 'update', path: `cases/${id}`, data: { updatedAt: at, ...(as === 'officer' && k.status === 'open' ? { status: 'in_progress' } : {}) } },
  ]);
  if (as === 'officer') await notify(c, k.farmerId as string, 'cases', 'case_reply', 'notif.caseReply', { title: k.title as string }, `/cases/${id}`).catch(() => undefined);
  c.setStatus(201);
  return { message: { id: mid, authorRole: as, body, createdAt: at } };
});
route('PATCH', '/cases/:id/status', 'self:write', async (c) => {
  const id = c.params[0];
  const { status } = z.object({ status: z.enum(CASE_STATUS) }).parse(c.body);
  const { k, as } = await caseAccess(c, id);
  // Farmers may only close their own case; officers set any status.
  if (as === 'farmer' && status !== 'closed') throw forbidden();
  const at = c.now.toISOString();
  await c.ctx.store.commit([{ type: 'update', path: `cases/${id}`, data: { status, updatedAt: at } }]);
  if (as === 'officer') await notify(c, k.farmerId as string, 'cases', 'case_status', 'notif.caseStatus', { title: k.title as string, status }, `/cases/${id}`).catch(() => undefined);
  return { case: presentCase({ id, ...k, status, updatedAt: at }) };
});
route('GET', '/officer/cases', 'cases:respond', async (c) => {
  const status = c.q.get('status');
  let rows: Row[];
  if (can(c.role, 'users:manage')) rows = await c.ctx.store.query('cases');
  else {
    const provinces = ((await c.ctx.store.get(`users/${c.uid}`))?.officerProvinces as string[]) ?? [];
    if (!provinces.length) return { cases: [], provinces: [] };
    rows = await c.ctx.store.query('cases', [['provinceCode', 'in', provinces.slice(0, 30)]]);
  }
  return {
    cases: rows.map(withId).filter((r) => !status || r.status === status)
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || byDesc((x: Data) => x.updatedAt as string)(a, b)).slice(0, 200).map(presentCase),
  };
});

/* ---------------- Market: prices (staff, always with source and date) and listings ---------------- */
/* Market opportunities: wholesalers, buyers, exporters, processors by province (entered by admins). */
const MARKET_CONTACT_KINDS = ['wholesaler', 'buyer', 'exporter', 'processor', 'collector', 'other'] as const;
const marketContactBody = z.object({
  name: z.string().trim().min(2).max(160), kind: z.enum(MARKET_CONTACT_KINDS).default('wholesaler'), category: z.enum(DOC_CATEGORIES).nullish(),
  products: optText(300), provinceCode: z.enum(PROVINCE_CODES).nullish(), address: optText(300), contactName: optText(120), phone: optText(60),
  link: optUrl(), note: optText(3000), photo: z.string().max(160_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).nullish(),
});
/* "Something new" counters: each section has a number that goes up when something is added; the app
   shows how many are new since the farmer last looked (like a notification badge). */
async function bumpActivity(c: Call, section: 'market' | 'community'): Promise<Write> {
  const d = await c.ctx.store.get(`activity/${section}`).catch(() => null);
  return { type: 'set', path: `activity/${section}`, data: { seq: Number(d?.seq ?? 0) + 1, at: c.now.toISOString() } };
}
route('GET', '/activity', 'self:read', async (c) => {
  const [m, k] = await Promise.all([c.ctx.store.get('activity/market').catch(() => null), c.ctx.store.get('activity/community').catch(() => null)]);
  return { market: { seq: Number(m?.seq ?? 0), at: (m?.at as string) ?? null }, community: { seq: Number(k?.seq ?? 0), at: (k?.at as string) ?? null } };
});

route('GET', '/market/contacts', 'self:read', async (c) => ({
  contacts: (await c.ctx.store.query('marketContacts')).map(withId).sort((a, b) => String(a.name).localeCompare(String(b.name), 'km')),
}));
route('POST', '/admin/market/contacts', 'knowledge:manage', async (c) => {
  const b = marketContactBody.parse(c.body);
  const id = c.ctx.store.newId('marketContacts');
  const at = c.now.toISOString();
  const doc = { ...nulls(b), createdBy: c.uid, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `marketContacts/${id}`, data: doc }, await audit(c, 'market_contact.created', 'marketContact', id), await bumpActivity(c, 'market')]);
  c.setStatus(201);
  return { contact: { id, ...doc } };
});
route('PATCH', '/admin/market/contacts/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`marketContacts/${id}`);
  if (!prev) throw notFound();
  const b = marketContactBody.parse(c.body);
  const doc = { ...nulls(b), createdBy: prev.createdBy, createdAt: prev.createdAt, updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: `marketContacts/${id}`, data: doc }, await audit(c, 'market_contact.edited', 'marketContact', id)]);
  return { contact: { id, ...doc } };
});
route('DELETE', '/admin/market/contacts/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  await c.ctx.store.commit([{ type: 'delete', path: `marketContacts/${id}` }, await audit(c, 'market_contact.deleted', 'marketContact', id)]);
  return { ok: true };
});

route('GET', '/market/prices', 'self:read', async (c) => {
  const province = c.q.get('province');
  const rows = (await c.ctx.store.query('prices')).map(withId).filter((p) => !province || p.provinceCode === province || p.provinceCode == null);
  // Latest record per product + market.
  const latest = new Map<string, Data & { id: string }>();
  for (const p of rows.sort((a, b) => byDesc((x: Data) => x.observedOn as string)(a, b) || byDesc((x: Data) => x.createdAt as string)(a, b))) {
    const key = `${p.product || p.productKm}|${p.market}`;
    if (!latest.has(key)) latest.set(key, p);
  }
  return {
    prices: [...latest.values()].sort((a, b) => String(a.product).localeCompare(String(b.product)) || String(a.market).localeCompare(String(b.market)))
      .map(({ priceMinor, createdBy: _c, ...p }) => ({ isDemo: false, productEn: null, provinceCode: null, sourceUrl: null, ...p, price: fromMinor(priceMinor as number, p.currency as string) })),
  };
});
route('POST', '/admin/market/prices', 'knowledge:manage', async (c) => {
  const { price, ...b } = priceBody.parse(c.body);
  const id = c.ctx.store.newId('prices');
  const row = { ...nulls(b), priceMinor: toMinor(price, b.currency), createdBy: c.uid, isDemo: false, createdAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: `prices/${id}`, data: row }, await audit(c, 'price.recorded', 'market_price', id, { product: b.product, source: b.source }), await bumpActivity(c, 'market')]);
  c.setStatus(201);
  return { price: { id, ...row, price } };
});
route('GET', '/admin/market/prices', 'knowledge:manage', async (c) => ({
  prices: (await c.ctx.store.query('prices')).map(withId)
    .sort((a, b) => byDesc((x: Data) => x.observedOn as string)(a, b) || byDesc((x: Data) => x.createdAt as string)(a, b)).slice(0, 300)
    .map(({ priceMinor, ...p }) => ({ isDemo: false, productEn: null, provinceCode: null, sourceUrl: null, ...p, price: fromMinor(priceMinor as number, p.currency as string) })),
}));
route('PATCH', '/admin/market/prices/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const { price, ...b } = priceBody.partial().parse(c.body);
  const p = await c.ctx.store.get(`prices/${id}`);
  if (!p) throw notFound();
  const currency = (b.currency ?? p.currency) as string;
  const amount = price ?? fromMinor(p.priceMinor as number, p.currency as string);
  const patch = { ...nulls(b), priceMinor: toMinor(amount, currency), updatedBy: c.uid, updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'update', path: `prices/${id}`, data: patch }, await audit(c, 'price.edited', 'market_price', id, { product: (b.product ?? p.product) as string })]);
  const { priceMinor: _m, ...rest } = { ...p, ...patch };
  return { price: { id, ...rest, price: amount } };
});
route('DELETE', '/admin/market/prices/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const p = await c.ctx.store.get(`prices/${id}`);
  if (!p) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `prices/${id}` }, await audit(c, 'price.deleted', 'market_price', id, { product: p.product as string })]);
  return { ok: true };
});
const presentListing = (l: Data & { id: string }, uid?: string) => {
  const { priceMinor, sellerPhone, ...rest } = l;
  return { ...rest, price: priceMinor == null ? null : fromMinor(priceMinor as number, l.currency as string), sellerPhone: l.showPhone ? sellerPhone ?? null : null, ...(uid ? { mine: l.sellerId === uid } : {}) };
};
route('GET', '/market/listings', 'self:read', async (c) => {
  const province = c.q.get('province'), q = c.q.get('q')?.trim().toLowerCase();
  const nowIso = c.now.toISOString();
  const rows = (await c.ctx.store.query('listings', [['status', '==', 'active']])).map(withId)
    .filter((l) => (l.expiresAt as string) > nowIso && (!province || l.provinceCode === province) && (!q || String(l.title).toLowerCase().includes(q)));
  return { listings: rows.sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 100).map((l) => presentListing(l, c.uid)) };
});
route('GET', '/market/listings/mine', 'self:read', async (c) => ({
  listings: (await c.ctx.store.query('listings', [['sellerId', '==', c.uid]])).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).map((l) => presentListing(l)),
}));
route('POST', '/market/listings', 'self:write', async (c) => {
  const { price, ...b } = listingBody.parse(c.body);
  const store = c.ctx.store;
  const dayAgo = new Date(c.now.getTime() - 86_400_000).toISOString();
  const mine = await store.query('listings', [['sellerId', '==', c.uid]]);
  if (mine.filter((r) => (r.data.createdAt as string) >= dayAgo).length >= LISTINGS_PER_DAY) throw new HttpError(429, 'listing_daily_limit');
  const province = b.provinceCode ?? ((await store.get(`profiles/${c.uid}`))?.provinceCode as string | undefined);
  if (!province) throw badRequest('location_required');
  const u = (await store.get(`users/${c.uid}`))!;
  const id = store.newId('listings');
  const at = c.now.toISOString();
  const l = {
    ...nulls(b), description: b.description ?? null, district: b.district ?? null, provinceCode: province, sellerId: c.uid,
    sellerName: u.displayName ?? null, sellerPhone: b.showPhone ? u.phone ?? null : null,
    priceMinor: price != null ? toMinor(price, b.currency) : null, status: 'pending', moderationNote: null, reportCount: 0,
    expiresAt: new Date(c.now.getTime() + LISTING_DAYS * 86_400_000).toISOString(), createdAt: at, updatedAt: at,
  };
  await store.commit([{ type: 'set', path: `listings/${id}`, data: l }]);
  c.setStatus(201);
  return { listing: presentListing({ id, ...l }) };
});
route('PATCH', '/market/listings/:id', 'self:write', async (c) => {
  const id = c.params[0];
  const { status } = z.object({ status: z.enum(['sold', 'removed']) }).parse(c.body);
  const l = await c.ctx.store.get(`listings/${id}`).catch(() => null);
  if (!l || l.sellerId !== c.uid) throw notFound();
  const patch = { status, updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'update', path: `listings/${id}`, data: patch }]);
  return { listing: presentListing({ id, ...l, ...patch }) };
});
route('POST', '/market/listings/:id/report', 'self:write', async (c) => {
  const id = c.params[0];
  const b = z.object({ reason: z.enum(['fraud', 'wrong_price', 'prohibited', 'duplicate', 'other']), details: z.string().trim().max(1000).nullish() }).parse(c.body);
  const l = await c.ctx.store.get(`listings/${id}`).catch(() => null);
  if (!l || l.status !== 'active') throw notFound();
  if (l.sellerId === c.uid) throw forbidden('cannot_report_own');
  if (await c.ctx.store.get(`listings/${id}/reports/${c.uid}`)) throw new HttpError(409, 'already_reported');
  const count = ((l.reportCount as number) ?? 0) + 1;
  // Several independent reports pull the listing out of view until a moderator looks at it.
  await c.ctx.store.commit([
    { type: 'set', path: `listings/${id}/reports/${c.uid}`, data: { reason: b.reason, details: b.details ?? null, resolved: false, createdAt: c.now.toISOString() } },
    { type: 'update', path: `listings/${id}`, data: { reportCount: count, ...(count >= REPORTS_TO_HIDE ? { status: 'pending' } : {}) } },
  ]);
  c.setStatus(201);
  return { ok: true, hidden: count >= REPORTS_TO_HIDE };
});
route('GET', '/admin/market/listings', 'content:moderate', async (c) => {
  const status = c.q.get('status') || 'pending';
  const rows = (await c.ctx.store.query('listings', [['status', '==', status]])).map(withId)
    .sort((a, b) => Number(b.reportCount ?? 0) - Number(a.reportCount ?? 0) || byDesc((x: Data) => x.createdAt as string)(a, b)).slice(0, 200);
  return {
    listings: await Promise.all(rows.map(async (l) => ({
      ...presentListing(l),
      reports: (await c.ctx.store.query(`listings/${l.id}/reports`)).filter((r) => !r.data.resolved).map((r) => ({ reason: r.data.reason, details: r.data.details ?? null })),
    }))),
  };
});
route('POST', '/admin/market/listings/:id/moderate', 'content:moderate', async (c) => {
  const id = c.params[0];
  const { decision, note } = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).nullish() }).parse(c.body);
  if (decision === 'reject' && !note) throw badRequest('note_required', 'Explain the rejection to the seller');
  const l = await c.ctx.store.get(`listings/${id}`);
  if (!l) throw notFound();
  const patch = { status: decision === 'approve' ? 'active' : 'rejected', moderatedBy: c.uid, moderationNote: note ?? null, updatedAt: c.now.toISOString() };
  const reports = await c.ctx.store.query(`listings/${id}/reports`);
  await c.ctx.store.commit([
    { type: 'update', path: `listings/${id}`, data: patch },
    ...reports.map((r): Write => ({ type: 'update', path: `listings/${id}/reports/${r.id}`, data: { resolved: true } })),
    await audit(c, `listing.${decision === 'approve' ? 'approved' : 'rejected'}`, 'listing', id, { note: note ?? null }),
    ...(decision === 'approve' ? [await bumpActivity(c, 'market')] : []),
  ]);
  await notify(c, l.sellerId as string, 'market', 'listing_moderated', decision === 'approve' ? 'notif.listingApproved' : 'notif.listingRejected', { title: l.title as string, note: note ?? '' }, '/market?tab=mine').catch(() => undefined);
  return { listing: presentListing({ id, ...l, ...patch }) };
});

/* ---------------- User administration ---------------- */
route('GET', '/admin/users', 'users:read', async (c) => {
  const q = c.q.get('q')?.trim().toLowerCase(), limit = Math.min(100, Number(c.q.get('limit') ?? 25) || 25);
  const digits = q?.replace(/\D/g, '') ?? '';
  const rows = (await c.ctx.store.query('users')).map(withId).filter((u) => !q
    || String(u.displayName ?? '').toLowerCase().includes(q) || String(u.email ?? '').includes(q) || (digits.length >= 3 && String(u.phone ?? '').includes(digits)));
  return {
    total: rows.length,
    users: rows.sort(byDesc((x: Data) => x.createdAt as string)).slice(0, limit).map((u) => ({
      id: u.id, displayName: u.displayName ?? null, role: u.role, status: u.status, isDemo: false, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt ?? null,
      provinceCode: u.provinceCode ?? null, phone: u.phone ? maskPhone(u.phone as string) : null, email: u.email ? maskEmail(u.email as string) : null,
    })),
  };
});
/* Accounts made by admins: officers (with the province, district and commune they serve) and farmers.
   The sign-in itself (user name + password) is created in Firebase Auth on the admin's phone first. */
const accountBody = z.object({
  displayName: z.string().trim().min(2).max(80), role: z.enum(['farmer', 'officer']), phone: optText(30),
  provinceCode: z.enum(PROVINCE_CODES).nullish(), officerProvinces: z.array(z.enum(PROVINCE_CODES)).max(25).default([]),
  officerDistrict: optText(120), officerCommune: optText(120),
});
const presentAccount = (u: Data & { id: string }) => ({
  id: u.id, username: u.username ?? null, displayName: u.displayName ?? null, role: u.role, status: u.status, phone: u.phone ?? null,
  provinceCode: u.provinceCode ?? null, officerProvinces: u.officerProvinces ?? [], officerDistrict: u.officerDistrict ?? null, officerCommune: u.officerCommune ?? null,
  createdAt: u.createdAt, lastLoginAt: u.lastLoginAt ?? null,
});
route('GET', '/admin/accounts', 'users:manage', async (c) => ({
  accounts: (await c.ctx.store.query('users', [['accountType', '==', 'admin_made']])).map(withId)
    .filter((u) => u.status !== 'deleted').sort(byDesc((x: Data) => x.createdAt as string)).map(presentAccount),
}));
route('POST', '/admin/accounts', 'users:manage', async (c) => {
  const b = accountBody.extend({ uid: z.string().min(6).max(128).regex(/^[A-Za-z0-9]+$/), username: z.string().trim().min(3).max(40).regex(/^[a-z0-9._-]+$/) }).parse(c.body);
  if (await c.ctx.store.get(`users/${b.uid}`)) throw new HttpError(409, 'username_taken');
  const at = c.now.toISOString();
  const province = b.provinceCode ?? b.officerProvinces[0] ?? null;
  const user = {
    email: `${b.username}@accounts.smartagri.app`, username: b.username, phone: b.phone, displayName: b.displayName, lang: 'km', role: b.role, status: 'active',
    officerProvinces: b.role === 'officer' ? (b.officerProvinces.length ? b.officerProvinces : province ? [province] : []) : [],
    officerDistrict: b.role === 'officer' ? b.officerDistrict : null, officerCommune: b.role === 'officer' ? b.officerCommune : null,
    provinceCode: province, accountType: 'admin_made', createdBy: c.uid, createdAt: at, updatedAt: at, lastLoginAt: null,
  };
  // Officers start straight away (no farm set-up); farmers set up their farm at first sign-in.
  const profile: Write[] = b.role === 'officer' && province ? [{ type: 'set', path: `profiles/${b.uid}`, data: { provinceCode: province, latitude: null, longitude: null, waterSources: [], farmingTypes: [], updatedAt: at } }] : [];
  await c.ctx.store.commit([{ type: 'set', path: `users/${b.uid}`, data: user }, ...profile, await audit(c, 'account.created', 'user', b.uid, { role: b.role })]);
  c.setStatus(201);
  return { account: presentAccount({ id: b.uid, ...user }) };
});
route('PATCH', '/admin/accounts/:id', 'users:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`users/${id}`);
  if (!prev || prev.accountType !== 'admin_made') throw notFound();
  const b = accountBody.parse(c.body);
  const province = b.provinceCode ?? b.officerProvinces[0] ?? null;
  const patch = {
    displayName: b.displayName, role: b.role, phone: b.phone, provinceCode: province,
    officerProvinces: b.role === 'officer' ? (b.officerProvinces.length ? b.officerProvinces : province ? [province] : []) : [],
    officerDistrict: b.role === 'officer' ? b.officerDistrict : null, officerCommune: b.role === 'officer' ? b.officerCommune : null, updatedAt: c.now.toISOString(),
  };
  await c.ctx.store.commit([{ type: 'update', path: `users/${id}`, data: patch }, await audit(c, 'account.edited', 'user', id)]);
  return { account: presentAccount({ id, ...prev, ...patch }) };
});
// The sign-in cannot be removed from the phone (Firebase only allows that on a server): the account is
// closed instead, so it can no longer use the app.
route('DELETE', '/admin/accounts/:id', 'users:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`users/${id}`);
  if (!prev || prev.accountType !== 'admin_made') throw notFound();
  await c.ctx.store.commit([{ type: 'update', path: `users/${id}`, data: { status: 'deleted', officerProvinces: [], updatedAt: c.now.toISOString() } }, await audit(c, 'account.deleted', 'user', id)]);
  return { ok: true };
});

route('PATCH', '/admin/users/:id/role', 'users:manage', async (c) => {
  const id = c.params[0];
  const { role } = z.object({ role: z.enum(['farmer', 'officer', 'moderator', 'admin', 'super_admin']) }).parse(c.body);
  const target = await c.ctx.store.get(`users/${id}`);
  if (!target) throw notFound();
  if (!canChangeRole({ id: c.uid, role: c.role }, { id, role: target.role as Role }, role)) throw forbidden('role_change_not_allowed');
  await c.ctx.store.commit([
    { type: 'update', path: `users/${id}`, data: { role, updatedAt: c.now.toISOString() } },
    await audit(c, 'user.role_changed', 'user', id, { from: target.role, to: role }),
  ]);
  return { id, role };
});

/* ---------------- AI consultant (Gemini through Firebase AI Logic, as in Digital Care) ---------------- */
// The model and the daily limit live in Firestore (app_config/ai), so the owner can change them without
// an app update. The farm context is shared with the model only if the farmer agreed (ai_personalization).
export const AI_DEFAULTS = { model: 'gemini-3.5-flash', dailyLimit: 20 };
export const AI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const aiConfigBody = z.object({ model: z.string().trim().regex(/^gemini-[a-z0-9.-]{1,60}$/), dailyLimit: z.number().int().min(1).max(500) });

async function aiConfig(store: Store) {
  const c = await store.get('app_config/ai').catch(() => null);
  return { model: typeof c?.model === 'string' ? c.model : AI_DEFAULTS.model, dailyLimit: typeof c?.dailyLimit === 'number' ? c.dailyLimit : AI_DEFAULTS.dailyLimit };
}
/** Cambodia's date (UTC+7), so the daily allowance resets at local midnight. */
const khDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export interface FarmContext {
  provinceCode: string | null; landAreaHa: number | null; soilType: string | null; farmingTypes: string[]; waterSources: string[];
  crops: { crop: string; variety: string | null; status: string; plantedOn: string | null; areaHa: number | null }[];
  animals: { species: string; name: string; headCount: number }[];
}

route('GET', '/ai/status', 'self:read', async (c) => {
  const cfg = await aiConfig(c.ctx.store);
  const used = ((await c.ctx.store.get(`${sub(c.uid, 'aiUsage')}/${khDay(c.now)}`))?.count as number) ?? 0;
  return { dailyLimit: cfg.dailyLimit, used, remaining: Math.max(0, cfg.dailyLimit - used), models: [...new Set([cfg.model, ...AI_FALLBACK_MODELS])] };
});

/** Counts one question against today's allowance and returns what the app needs to ask the model. */
route('POST', '/ai/start', 'self:write', async (c) => {
  const store = c.ctx.store;
  const cfg = await aiConfig(store);
  const path = `${sub(c.uid, 'aiUsage')}/${khDay(c.now)}`;
  const used = ((await store.get(path))?.count as number) ?? 0;
  if (used >= cfg.dailyLimit) throw new HttpError(429, 'ai_daily_limit', `${cfg.dailyLimit} questions a day`);
  const ask = z.object({ question: z.string().max(4000).optional(), sector: z.string().max(40).optional(), item: z.string().max(40).optional(), topic: z.string().max(40).optional() }).parse(c.body ?? {});
  // Greetings and thanks need no look-up; anything else: the app's references, at most ~6 s.
  const found: { pdf?: { title: string; url: string } } = {};
  const smallTalk = /^\s*(hi+|hello|hey|yo|ok(ay)?|thanks?( you)?|thank you|good (morning|afternoon|evening)|សួស្តី|ជំរាបសួរ|អរគុណ(ច្រើន)?|បាទ|ចាស|ok)\s*[!.?។]*\s*$/i.test(ask.question ?? '');
  const refsP = smallTalk ? Promise.resolve([] as AiReference[])
    : Promise.race([appReferences(store, ask, found).catch(() => [] as AiReference[]), new Promise<AiReference[]>((r) => setTimeout(() => r([]), 6000))]);
  await store.commit([{ type: 'set', path, data: { count: used + 1, updatedAt: c.now.toISOString() } }]);
  let context: FarmContext | null = null;
  if (!smallTalk && (await currentConsents(store, c.uid)).ai_personalization?.granted) {
    const p = await store.get(`profiles/${c.uid}`);
    const cycles = (await list(c, 'cycles')).filter((x) => x.status === 'growing' || x.status === 'planned').slice(0, 10);
    const groups = (await list(c, 'groups')).filter((x) => x.active !== false).slice(0, 10);
    context = {
      provinceCode: (p?.provinceCode as string) ?? null, landAreaHa: (p?.landAreaHa as number) ?? null, soilType: (p?.soilType as string) ?? null,
      farmingTypes: (p?.farmingTypes as string[]) ?? [], waterSources: (p?.waterSources as string[]) ?? [],
      crops: cycles.map((x) => ({ crop: x.crop as string, variety: (x.variety as string) ?? null, status: x.status as string, plantedOn: (x.plantedOn as string) ?? null, areaHa: (x.areaHa as number) ?? null })),
      animals: groups.map((x) => ({ species: x.species as string, name: x.name as string, headCount: x.headCount as number })),
    };
  }
  const references = await refsP;
  return { models: [...new Set([cfg.model, ...AI_FALLBACK_MODELS])], context, references, pdf: found.pdf ?? null, remaining: cfg.dailyLimit - used - 1 };
});

export interface AiReference { kind: 'knowledge' | 'library' | 'community' | 'opportunity' | 'alert' | 'coop' | 'market' | 'stats' | 'disaster' | 'service' | 'officer' | 'species'; title: string; text: string }
/**
 * What the app itself holds about the question, looked up before the AI answers: knowledge articles
 * and files (with the text inside their PDFs), approved library documents (with PDF text), support
 * opportunities, current warnings, cooperatives, market prices, the agricultural statistics, verified
 * disaster reports and farmers' posts (marked as unverified). Everything is scored with the same
 * same-or-similar word search; the crop/animal and topic the farmer came from count extra.
 */
async function appReferences(store: Store, ask: { question?: string; sector?: string; item?: string; topic?: string }, found: { pdf?: { title: string; url: string } } = {}): Promise<AiReference[]> {
  const { SECTORS } = await import('../../data/knowledge');
  const question = ask.question ?? '';
  const strip = (s: string) => s.replace(/^(ដំណាំ|ការចិញ្ចឹម|ព័ត៌មានអំពី)/, '');
  const itemName = new Map<string, string>();
  for (const s of SECTORS) for (const g of s.groups) for (const it of g.items) itemName.set(`${s.id}__${it.id}`, `${it.km} ${strip(it.km)} ${it.en}`);
  // Crops/animals named in the question (Khmer questions have no spaces, so names are matched directly).
  const ql = question.toLowerCase();
  const named: { key: string; words: string[] }[] = [];
  for (const s of SECTORS) for (const g of s.groups) for (const it of g.items) {
    const words = [strip(it.km), ...(it.en.length > 3 ? [it.en.toLowerCase()] : [])].filter((w) => w.length > 1);
    if (words.some((w) => ql.includes(w))) named.push({ key: `${s.id}__${it.id}`, words });
  }
  // A sector named whose items are its topics (rubber: technique, varieties, planting…): all of them.
  for (const s of SECTORS) if (s.flat && [s.km, s.en.toLowerCase()].some((w) => w.length > 1 && ql.includes(w.toLowerCase()))) {
    for (const g of s.groups) for (const it of g.items) if (!named.some((n) => n.key === `${s.id}__${it.id}`)) named.push({ key: `${s.id}__${it.id}`, words: [s.km.toLowerCase()] });
  }
  const mentions = (text: string) => { const t = text.toLowerCase(); return named.some((n) => n.words.some((w) => t.includes(w))); };
  const today = new Date().toISOString().slice(0, 10);
  type Cand = { ref: AiReference; text: string; boost: number; doc: string };
  const cands: Cand[] = [];
  // Long texts (a PDF's pages) are cut into passages, so the passage that answers is found and sent.
  const add = (kind: AiReference['kind'], title: string, body: string, boost = 0) => {
    const text = body.trim();
    if (!text) return;
    if (text.length <= 2000) { cands.push({ ref: { kind, title, text }, text: `${title}\n${text}`, boost, doc: title }); return; }
    const size = 1600, step = 1300;
    for (let at = 0, part = 1; at < text.length; at += step, part++) {
      const chunk = text.slice(at, at + size);
      cands.push({ ref: { kind, title: `${title} (ផ្នែក ${part})`, text: chunk }, text: `${title}\n${chunk}`, boost, doc: title });
      if (at + size >= text.length) break;
    }
  };
  // Reads are kept for 5 minutes on this phone (and cleared when it writes), so asking again is fast
  // and costs no new reads from the free Firestore allowance.
  const safe = (col: string, f?: Parameters<Store['query']>[1]) => cachedRead(store, `q:${col}:${JSON.stringify(f ?? [])}`, async () => (await store.query(col, f).catch(() => [])).map((r) => r.data));
  const here = (d: Data) => (ask.sector && d.sector === ask.sector && d.item === ask.item ? (d.topic === ask.topic ? 0.6 : 0.35) : 0)
    + (named.some((n) => n.key === `${d.sector}__${d.item}`) ? 0.6 : 0);

  // Only the parts of the app the question is about are read (faster, fewer free reads):
  // a crop/animal named (or the page the farmer came from) → that item's knowledge; words about
  // officers, prices, support, services, cooperatives, disasters, notices → that section.
  const on = (re: RegExp) => re.test(question);
  const want = {
    officers: on(/មន្ត្រី|officer|extension|អ្នកបច្ចេកទេស/i),
    market: on(/តម្លៃ|ទីផ្សារ|លក់|ទិញ|price|market|sell|buy/i),
    opps: on(/ឥណទាន|កម្ចី|ជំនួយ|អាហារូបករណ៍|ការងារ|job|វគ្គ|បណ្តុះបណ្តាល|បណ្ដុះបណ្ដាល|គម្រោង|ឱកាស|credit|loan|grant|aid|scholarship|training|project|opportunit/i),
    services: on(/សេវា|លិខិត|ប័ណ្ណ|អាជ្ញាប័ណ្ណ|ចុះបញ្ជី|ថ្លៃ|service|licen[cs]e|permit|certificate|regist|fee/i),
    coops: on(/សហគមន៍|សហករណ៍|coop/i),
    disasters: on(/គ្រោះ|ទឹកជំនន់|រាំងស្ងួត|ព្យុះ|បាក់ដី|disaster|flood|drought|storm|landslide/i),
    alerts: on(/ព្រមាន|ជូនដំណឹង|ព័ត៌មាន|អាកាសធាតុ|ភ្លៀង|warning|alert|notice|announcement|news|weather|rain/i),
    community: on(/កសិករផ្សេង|បទពិសោធន៍|សហគមន៍អ្នកប្រើ|other farmers|experience|community/i),
    species: on(/រុក្ខជាតិ|សត្វ|ឈ្មោះ|ហៅថា|plant|animal|species|called/i) || named.length > 0,
  };
  const items = [...new Set([...named.map((x) => x.key.split('__')[1]), ...(ask.item ? [ask.item] : [])])].slice(0, 10);
  const specific = items.length > 0 || Object.values(want).some(Boolean);
  const reads: Promise<unknown>[] = [cachedRead(store, 'catalog', () => aiCatalog(store))];
  const kq = (col: string) => (items.length ? safe(col, [['item', 'in', items]]) : specific ? Promise.resolve([] as Data[]) : safe(col));
  reads.push(kq('knowledge'), kq('knowledgeEntries'));
  if (!specific) reads.push(safe('library', [['status', '==', 'approved']]));
  if (want.officers) reads.push(safe('officers', [['status', '==', 'verified']]));
  if (want.market) reads.push(safe('prices'));
  if (want.opps) reads.push(safe('opportunities', [['status', '==', 'active']]));
  if (want.services) reads.push(safe('publicServices'));
  if (want.coops) reads.push(safe('coops', [['status', '==', 'active']]));
  if (want.disasters) reads.push(safe('disasters', [['published', '==', true]]));
  if (want.alerts || !specific) reads.push(safe('alerts', [['status', '==', 'active']]));
  if (want.community) reads.push(safe('posts', [['status', '==', 'active']]));
  if (want.species) reads.push(safe('species'));
  await Promise.all(reads.map((p) => p.catch(() => null)));

  for (const a of await kq('knowledge')) add('knowledge', `${itemName.get(`${a.sector}__${a.item}`) ?? a.item} – ${a.topic}`, String(a.bodyKm ?? ''), here(a));
  for (const e of await kq('knowledgeEntries')) add('knowledge', `${itemName.get(`${e.sector}__${e.item}`) ?? e.item} – ${e.title}`, String(e.body ?? ''), here(e));
  if (!specific) for (const d of await safe('library', [['status', '==', 'approved']])) add('library', `${d.titleKm}${d.publisher ? ` (${d.publisher})` : ''}`, [d.summaryKm, d.bodyKm].filter(Boolean).join('\n'));

  // PDFs, like a notebook: the catalog (one read) says which files fit; only those files are read.
  const catalog = Object.values(await cachedRead(store, 'catalog', () => aiCatalog(store)));
  const picked = catalog.filter((e) => e.chars > 0).map((e) => {
    const card = `${e.title}\n${e.summary}\n${e.keywords.join(' ')}`;
    const place = (ask.sector && e.sector === ask.sector && e.item === ask.item ? 0.35 : 0) + (named.some((n) => n.key === `${e.sector}__${e.item}`) || mentions(card) ? 0.4 : 0);
    return { e, score: (question ? Math.max(searchScore(question, card), overlapScore(question, e.title), overlapScore(question, card) * 0.85) : 0) + place };
  }).filter((x) => x.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 3);
  // Files not yet summarised by the AI have no keywords: those of the page the farmer is on still count.
  if (picked.length < 3 && ask.sector) for (const e of catalog) {
    if (picked.length >= 3) break;
    if (e.chars > 0 && !e.keywords.length && e.sector === ask.sector && e.item === ask.item && !picked.some((p) => p.e === e)) picked.push({ e, score: 0.35 });
  }
  await Promise.all(picked.map(({ e }) => cachedRead(store, `text:${e.col}:${e.id}`, () => store.get(`aiText/${aiKey(e.col, e.id)}`).catch(() => null))));
  for (const { e } of picked) {
    const t = await cachedRead(store, `text:${e.col}:${e.id}`, () => store.get(`aiText/${aiKey(e.col, e.id)}`).catch(() => null));
    const title = e.col === 'library' ? e.title : `${itemName.get(`${e.sector}__${e.item}`) ?? e.item ?? ''} – ${e.title}`;
    if (t && typeof t.text === 'string') add(e.col === 'library' ? 'library' : 'knowledge', `${title} (PDF)`, t.text, 0.25);
  }

  // PDFs the AI has not read yet (no text saved): found by their title; the best one is sent whole to
  // the AI with the question, so it can still answer from the farmer's own documents.
  {
    const readTitles = new Set(catalog.filter((e) => e.chars > 0).map((e) => e.title));
    const pdfs: { title: string; url: string; text: string; place: number }[] = [];
    for (const e of catalog) if (!e.chars && e.pdfUrl) pdfs.push({ title: e.title, url: e.pdfUrl, text: `${e.title} ${itemName.get(`${e.sector}__${e.item}`) ?? ''}`, place: named.some((n) => n.key === `${e.sector}__${e.item}`) ? 0.3 : 0 });
    for (const e of await kq('knowledgeEntries')) if (typeof e.pdfUrl === 'string' && e.pdfUrl && !readTitles.has(String(e.title))) {
      pdfs.push({ title: String(e.title), url: e.pdfUrl, text: `${e.title} ${itemName.get(`${e.sector}__${e.item}`) ?? ''}`, place: 0.3 + (ask.item && e.item === ask.item ? 0.2 : 0) });
    }
    for (const a of await kq('knowledge')) if (typeof a.pdfUrl === 'string' && a.pdfUrl) {
      const title = `${itemName.get(`${a.sector}__${a.item}`)?.split(' ')[0] ?? a.item} – ${a.topic}`;
      if (!readTitles.has(title)) pdfs.push({ title, url: a.pdfUrl, text: `${title} ${itemName.get(`${a.sector}__${a.item}`) ?? ''} ${a.bodyKm ?? ''}`.slice(0, 600), place: 0.2 });
    }
    const best = pdfs.map((p) => ({ p, score: (question ? Math.max(searchScore(question, p.text), overlapScore(question, p.title), overlapScore(question, p.text) * 0.85) : 0) + p.place })).sort((a, b) => b.score - a.score)[0];
    const readBest = picked[0]?.score ?? 0;
    if (best && best.score >= 0.45 && best.score > readBest) found.pdf = { title: best.p.title, url: best.p.url };
  }

  if (want.opps) for (const o of await safe('opportunities', [['status', '==', 'active']])) if (!o.deadline || String(o.deadline) >= today) add('opportunity', `${o.title} (${o.organization ?? ''}${o.deadline ? `, deadline ${o.deadline}` : ''})`, String(o.description ?? ''), 0.1);
  if (want.alerts || !specific) for (const a of await safe('alerts', [['status', '==', 'active']])) if (!a.validUntil || String(a.validUntil) >= today) add('alert', `${a.title}${a.validUntil ? ` (until ${a.validUntil})` : ''}`, String(a.body || a.title), 0.1);
  if (want.coops) for (const k of await safe('coops', [['status', '==', 'active']])) add('coop', `${k.name} (${k.provinceCode})`, [k.description, (k.products as string[] | undefined)?.join(', '), k.type].filter(Boolean).join(' · '), 0.1);
  if (want.market) {
    const prices = await safe('prices');
    for (const p of [...prices].sort((a, b) => String(b.observedOn).localeCompare(String(a.observedOn))).slice(0, 60)) add('market', `${p.productKm ?? p.product} – ${p.market ?? ''}`, `${p.price} ${p.currency}/${p.unit} on ${p.observedOn}${p.source ? ` (source: ${p.source})` : ''}`);
  }
  // The statistics only when the question is about figures for the sector.
  if (/ស្ថិតិ|សេដ្ឋកិច្ច|GDP|ផលិតផលក្នុងស្រុក|តម្លៃបន្ថែម|កំណើន|ភាគរយ|អនុវិស័យ|statistic|economy|growth|value added|share|sub-?sector/i.test(question)) {
    const st = (await store.get('stats/agri').catch(() => null)) ?? DEFAULT_AGRI_STATS;
    add('stats', 'ស្ថិតិកសិកម្ម Agricultural statistics', `GDP share %: ${JSON.stringify(st.share)}\nValue added (billion riel): ${JSON.stringify(st.valueAdded)}\nGrowth % (constant prices): ${JSON.stringify(st.growth)}\nSub-sectors %: ${JSON.stringify(st.subsectors)}`, 0.5);
  }
  if (want.disasters) for (const d of await safe('disasters', [['published', '==', true]])) add('disaster', `${d.type} – ${d.provinceCode} (${String(d.createdAt).slice(0, 10)}, ${d.status})`, String(d.description ?? ''), 0.05);
  if (want.community) for (const p of (await safe('posts', [['status', '==', 'active']])).slice(0, 300)) add('community', 'Farmer post', String(p.text ?? ''));
  // Agricultural officers: counts per province, and the officers of a province the question names.
  if (want.officers) {
    const offs = await safe('officers', [['status', '==', 'verified']]);
    const per = new Map<string, number>();
    for (const o of offs) per.set(String(o.provinceCode), (per.get(String(o.provinceCode)) ?? 0) + 1);
    const pname = (code: string) => { const p = PROVINCES.find((x) => x.code === code); return p ? `${p.km} (${p.en})` : code; };
    add('officer', 'Verified agricultural officers in the app, by province', `${offs.length} in total. ${[...per].map(([k, n]) => `${pname(k)}: ${n}`).join('; ')}`, 0.6);
    for (const p of PROVINCES) {
      if (!question.includes(p.km) && !ql.includes(p.en.toLowerCase())) continue;
      const inP = offs.filter((o) => o.provinceCode === p.code);
      add('officer', `Agricultural officers in ${p.km} (${p.en}): ${inP.length}`, inP.slice(0, 40).map((o) => [o.name, o.title, o.organization, o.district, (o.expertise as string[] | undefined)?.join(', '), o.phone].filter(Boolean).join(' · ')).join('\n') || 'None listed in the app yet.', 0.7);
    }
  }
  if (want.services) for (const s of await safe('publicServices')) add('service', `${s.name} (${s.category})`, [s.feeRiel != null ? `Fee: ${s.feeRiel} riel` : s.feeText ? `Fee: ${s.feeText}` : '', s.duration ? `Processing time: ${s.duration}` : '', s.validity ? `Validity: ${s.validity}` : '', s.office ? `Where: ${s.office}` : '', s.note ?? ''].filter(Boolean).join('\n'), 0.1);
  // Plants and animals in the app, with the names farmers use locally.
  if (want.species) for (const sp of await safe('species')) {
    const names = [sp.nameKm, ...((sp.aliases as string[] | undefined) ?? []), sp.nameEn, sp.scientific].filter(Boolean).join(' / ');
    add('species', `${names} (${sp.kind === 'animal' ? 'animal' : 'plant'})`, String(sp.text ?? ''), mentions(names) || ql.includes(String(sp.nameKm ?? '§')) ? 0.6 : 0);
  }
  // Score: same or similar words in the question; the place the farmer came from counts extra.
  // (Khmer questions have no spaces: the 3-letter overlap finds passages that share the question's words.)
  const scored = cands.map((c) => ({ ...c, score: Math.max(question ? searchScore(question, c.text) : 0, question ? overlapScore(question, c.text) * 0.9 : 0, c.boost > 0 ? 0 : mentions(c.text) ? 0.55 : 0) + c.boost }))
    .filter((c) => c.score >= 0.45)
    .sort((a, b) => b.score - a.score);
  const out: AiReference[] = [];
  const perKind = new Map<string, number>();
  const perDoc = new Map<string, number>();
  for (const c of scored) {
    const n = perKind.get(c.ref.kind) ?? 0;
    const d = perDoc.get(c.doc) ?? 0;
    if (n >= (c.ref.kind === 'community' ? 2 : 7) || d >= 4) continue;
    perKind.set(c.ref.kind, n + 1);
    perDoc.set(c.doc, d + 1);
    out.push({ ...c.ref, text: excerpt(c.ref.text, question, c.ref.kind === 'community' ? 600 : 1600) });
    if (out.length >= 14) break;
  }
  return out;
}

/* Short-lived cache of what the assistant reads, per store (cleared by any write through handle). */
const readCache = new WeakMap<Store, Map<string, { at: number; v: Promise<unknown> }>>();
function cachedRead<T>(store: Store, key: string, read: () => Promise<T>): Promise<T> {
  let m = readCache.get(store);
  if (!m) { m = new Map(); readCache.set(store, m); }
  const hit = m.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v as Promise<T>;
  const v = read();
  m.set(key, { at: Date.now(), v });
  v.catch(() => m!.delete(key));
  return v;
}

/** The part of a long text around the first word of the question it contains. */
function excerpt(text: string, question: string, max: number): string {
  if (text.length <= max) return text;
  const words = question.split(/\s+/).filter((w) => w.length > 1);
  const lower = text.toLowerCase();
  let at = -1;
  for (const w of words) { at = lower.indexOf(w.toLowerCase()); if (at >= 0) break; }
  const start = Math.max(0, Math.min(text.length - max, at - Math.floor(max / 3)));
  return `${start > 0 ? '…' : ''}${text.slice(start, start + max)}${start + max < text.length ? '…' : ''}`;
}

/* ---------------- Files for the AI: the text of every PDF in the app ---------------- */
// Like a notebook of sources: each PDF's text is kept once in aiText/{col}__{id} (out of the lists, so
// they stay light), and one small catalog (aiCatalog/main) holds a summary and keywords of every file.
// A question reads the catalog, picks the few files that fit, and reads only those.
type AiCol = 'library' | 'knowledgeEntries' | 'knowledge';
interface AiCatalogEntry { col: AiCol; id: string; title: string; pdfUrl?: string | null; sector: string | null; item: string | null; by: 'ai' | 'pdf'; chars: number; summary: string; keywords: string[]; updatedAt: string }
const aiKey = (col: string, id: string) => `${col}__${id}`;
async function aiCatalog(store: Store): Promise<Record<string, AiCatalogEntry>> {
  const d = await store.get('aiCatalog/main').catch(() => null);
  return ((d?.docs as Record<string, AiCatalogEntry> | undefined) ?? {});
}
async function aiEntry(store: Store, col: AiCol, id: string): Promise<AiCatalogEntry | null> {
  return (await aiCatalog(store))[aiKey(col, id)] ?? null;
}
/** Writes that save (or, with text null, remove) a file's text and its catalog line. */
async function aiTextWrites(c: Call, col: AiCol, id: string, info: { title: string; sector?: string | null; item?: string | null; pdfUrl?: string | null }, text: string | null, by: 'ai' | 'pdf',
  meta?: { summary?: string | null; keywords?: string[] | null }): Promise<Write[]> {
  const docs = { ...(await aiCatalog(c.ctx.store)) };
  const key = aiKey(col, id);
  const at = c.now.toISOString();
  if (!text) {
    if (!docs[key]) return [];
    delete docs[key];
    return [{ type: 'delete', path: `aiText/${key}` }, { type: 'set', path: 'aiCatalog/main', data: { docs, updatedAt: at } }];
  }
  const clean = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60_000);
  docs[key] = {
    col, id, title: info.title, pdfUrl: info.pdfUrl ?? docs[key]?.pdfUrl ?? null, sector: info.sector ?? null, item: info.item ?? null, by, chars: clean.length,
    summary: (meta?.summary ?? clean.slice(0, 500)).slice(0, 900), keywords: (meta?.keywords ?? []).slice(0, 40).map((k) => k.slice(0, 40)), updatedAt: at,
  };
  return [{ type: 'set', path: `aiText/${key}`, data: { col, id, title: info.title, text: clean, by, updatedAt: at } }, { type: 'set', path: 'aiCatalog/main', data: { docs, updatedAt: at } }];
}
const aiInfo = (col: AiCol, r: Data) => ({
  ...(col === 'library' ? { title: String(r.titleKm ?? '') }
    : col === 'knowledgeEntries' ? { title: String(r.title ?? ''), sector: r.sector as string, item: r.item as string }
    : { title: knowledgeTitle(String(r.sector), String(r.item), String(r.topic)), sector: r.sector as string, item: r.item as string }),
  pdfUrl: typeof r.pdfUrl === 'string' ? r.pdfUrl : null,
});
/** A catalog line for a PDF not read yet (title and link only), so the assistant can still find it. */
async function aiStubWrites(c: Call, col: AiCol, id: string, info: { title: string; sector?: string | null; item?: string | null; pdfUrl?: string | null }): Promise<Write[]> {
  if (!info.pdfUrl) return [];
  const docs = { ...(await aiCatalog(c.ctx.store)) };
  const key = aiKey(col, id);
  const prev = docs[key];
  if (prev && prev.chars > 0 && prev.pdfUrl === info.pdfUrl) return [];
  docs[key] = { col, id, title: info.title, pdfUrl: info.pdfUrl, sector: info.sector ?? null, item: info.item ?? null, by: 'pdf', chars: 0, summary: info.title, keywords: [], updatedAt: c.now.toISOString() };
  return [{ type: 'set', path: 'aiCatalog/main', data: { docs, updatedAt: c.now.toISOString() } }];
}
/** "ស្រូវ – ការដាំដុះ" from cultivation / rice / planting. */
function knowledgeTitle(sector: string, item: string, topic: string): string {
  const s = SECTORS.find((x) => x.id === sector);
  const it = s?.groups.flatMap((g) => g.items).find((x) => x.id === item);
  const tp = s?.topics.find((x) => x.id === topic);
  return [it?.km ?? item, tp?.km].filter(Boolean).join(' – ');
}

route('GET', '/admin/ai/sources', 'knowledge:manage', async (c) => {
  const cat = await aiCatalog(c.ctx.store);
  const out: Data[] = [];
  for (const col of ['library', 'knowledgeEntries', 'knowledge'] as AiCol[]) {
    for (const r of (await c.ctx.store.query(col, [])).map(withId)) {
      if (typeof r.pdfUrl !== 'string' || !r.pdfUrl || (col === 'library' && r.status === 'archived')) continue;
      const e = cat[aiKey(col, r.id)];
      out.push({ col, id: r.id, title: aiInfo(col, r).title, pdfUrl: r.pdfUrl, chars: e?.chars ?? 0, by: e?.chars ? e.by : null, indexed: !!e?.keywords.length });
    }
  }
  return { sources: out };
});
route('PUT', '/admin/ai/sources/(library|knowledgeEntries|knowledge)/:id', 'knowledge:manage', async (c) => {
  const [col, id] = c.params as [AiCol, string];
  const b = z.object({ text: z.string().trim().min(20).max(60_000), by: z.enum(['ai', 'pdf']), summary: z.string().max(2000).nullish(), keywords: z.array(z.string().max(60)).max(60).nullish() }).parse(c.body);
  const d = await c.ctx.store.get(`${col}/${id}`);
  if (!d) throw notFound();
  await c.ctx.store.commit(await aiTextWrites(c, col, id, aiInfo(col, d), b.text, b.by, b));
  return { ok: true, chars: Math.min(b.text.length, 60_000) };
});
// Moves the text older versions kept inside each document into aiText (once; the lists get light).
route('POST', '/admin/ai/migrate', 'knowledge:manage', async (c) => {
  let moved = 0;
  for (const col of ['library', 'knowledgeEntries', 'knowledge'] as AiCol[]) {
    for (const r of (await c.ctx.store.query(col, [])).map(withId)) {
      // Every PDF has a line in the catalog (title + link), so the assistant can find even unread ones.
      if (typeof r.pdfUrl === 'string' && r.pdfUrl && !(await aiEntry(c.ctx.store, col, r.id))) await c.ctx.store.commit(await aiStubWrites(c, col, r.id, aiInfo(col, r)));
      if (typeof r.pdfText !== 'string' && r.pdfTextBy == null) continue;
      const text = typeof r.pdfText === 'string' && r.pdfText.trim().length >= 20 ? r.pdfText : null;
      const writes = text ? await aiTextWrites(c, col, r.id, aiInfo(col, r), text, r.pdfTextBy === 'ai' ? 'ai' : 'pdf') : [];
      await c.ctx.store.commit([...writes, { type: 'update', path: `${col}/${r.id}`, data: { pdfText: null, pdfTextBy: null } }]);
      moved++;
    }
  }
  return { moved };
});

route('GET', '/admin/ai-config', 'users:manage', async (c) => ({ config: await aiConfig(c.ctx.store) }));
route('PUT', '/admin/ai-config', 'users:manage', async (c) => {
  if (c.role !== 'super_admin') throw forbidden();
  const b = aiConfigBody.parse(c.body);
  await c.ctx.store.commit([
    { type: 'set', path: 'app_config/ai', data: { ...b, updatedAt: c.now.toISOString(), updatedBy: c.uid } },
    await audit(c, 'ai_config.updated', 'app_config', 'ai', b),
  ]);
  return { config: b };
});

/* ---------------- Community (Phase 5): farmers ask and share; moderators keep it safe ---------------- */
// Posts are farmers' own experience, not verified advice (the app says so). Three reports from different
// people hide a post or comment until a moderator restores or removes it.
const POST_TOPICS = [...DOC_CATEGORIES, 'market', 'fish', 'water_soil'] as const;
export const POSTS_PER_DAY = 10;
export const COMMENTS_PER_DAY = 50;
const postBody = z.object({ topic: z.enum(POST_TOPICS), text: z.string().trim().min(5).max(2000), provinceCode: z.enum(PROVINCE_CODES).optional() });
const commentBody = z.object({ text: z.string().trim().min(1).max(1000) });
const reportBody = z.object({ reason: z.enum(['wrong_info', 'dangerous', 'spam', 'abuse', 'other']), details: z.string().trim().max(500).nullish() });

const presentPost = (p: Data & { id: string }, uid: string) => ({
  id: p.id, topic: p.topic, text: p.text, provinceCode: p.provinceCode ?? null, authorName: p.authorName ?? null, authorRole: p.authorRole ?? 'farmer',
  status: p.status, commentCount: p.commentCount ?? 0, reportCount: p.reportCount ?? 0, createdAt: p.createdAt, mine: p.authorId === uid,
});
const presentComment = (c: Data & { id: string }, uid: string) => ({
  id: c.id, text: c.text, authorName: c.authorName ?? null, authorRole: c.authorRole ?? 'farmer', status: c.status, createdAt: c.createdAt, mine: c.authorId === uid,
});
/** Staff answers are marked, so farmers can tell an officer's reply from a neighbour's. */
const publicRole = (role: Role) => (role === 'farmer' ? 'farmer' : role === 'officer' ? 'officer' : 'staff');

async function ownRecentCount(c: Call, coll: string, field = 'authorId') {
  const dayAgo = new Date(c.now.getTime() - 86_400_000).toISOString();
  return (await c.ctx.store.query(coll, [[field, '==', c.uid]])).filter((r) => (r.data.createdAt as string) >= dayAgo).length;
}

route('GET', '/community/posts', 'self:read', async (c) => {
  const topic = c.q.get('topic'), province = c.q.get('province'), q = c.q.get('q')?.trim() ?? '';
  const rows = (await c.ctx.store.query('posts', [['status', '==', 'active']])).map(withId)
    .filter((p) => (!topic || p.topic === topic) && (!province || p.provinceCode === province))
    .sort(byDesc((x: Data) => x.createdAt as string));
  // With a search, the same words come first, then similar words; newest first within each.
  const found = q ? searchItems(rows, q, (p) => String(p.text)) : rows.map((item) => ({ item, score: 1 }));
  return { posts: found.slice(0, 100).map(({ item, score }) => ({ ...presentPost(item, c.uid), ...(q ? { match: matchKind(score) } : {}) })) };
});
route('POST', '/community/posts', 'self:write', async (c) => {
  const b = postBody.parse(c.body);
  if (await ownRecentCount(c, 'posts') >= POSTS_PER_DAY) throw new HttpError(429, 'post_daily_limit');
  const u = (await c.ctx.store.get(`users/${c.uid}`))!;
  const province = b.provinceCode ?? ((await c.ctx.store.get(`profiles/${c.uid}`))?.provinceCode as string | undefined) ?? null;
  const id = c.ctx.store.newId('posts');
  const at = c.now.toISOString();
  const p = { authorId: c.uid, authorName: u.displayName ?? null, authorRole: publicRole(c.role), topic: b.topic, text: b.text, provinceCode: province,
    status: 'active', commentCount: 0, reportCount: 0, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `posts/${id}`, data: p }, await bumpActivity(c, 'community')]);
  c.setStatus(201);
  return { post: presentPost({ id, ...p }, c.uid) };
});
async function visiblePost(c: Call, id: string) {
  const p = await c.ctx.store.get(`posts/${id}`).catch(() => null);
  if (!p || (p.status !== 'active' && p.authorId !== c.uid && !can(c.role, 'content:moderate'))) throw notFound();
  return p;
}
route('GET', '/community/posts/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const p = await visiblePost(c, id);
  const staff = can(c.role, 'content:moderate');
  const comments = (await c.ctx.store.query(`posts/${id}/comments`, staff ? [] : [['status', '==', 'active']])).map(withId)
    .sort(byAsc((x: Data) => x.createdAt as string)).map((x) => presentComment(x, c.uid));
  return { post: presentPost({ id, ...p }, c.uid), comments };
});
route('POST', '/community/posts/:id/comments', 'self:write', async (c) => {
  const id = c.params[0];
  const { text: body } = commentBody.parse(c.body);
  const p = await visiblePost(c, id);
  if (p.status !== 'active') throw new HttpError(409, 'post_closed');
  if (await ownRecentCount(c, `posts/${id}/comments`) >= COMMENTS_PER_DAY) throw new HttpError(429, 'post_daily_limit');
  const u = (await c.ctx.store.get(`users/${c.uid}`))!;
  const cid = c.ctx.store.newId(`posts/${id}/comments`);
  const at = c.now.toISOString();
  const cm = { authorId: c.uid, authorName: u.displayName ?? null, authorRole: publicRole(c.role), text: body, status: 'active', reportCount: 0, createdAt: at };
  await c.ctx.store.commit([
    { type: 'set', path: `posts/${id}/comments/${cid}`, data: cm },
    { type: 'update', path: `posts/${id}`, data: { commentCount: ((p.commentCount as number) ?? 0) + 1, updatedAt: at } },
  ]);
  if (p.authorId !== c.uid) await notify(c, p.authorId as string, 'cases', 'community_reply', 'notif.communityReply', { name: (u.displayName as string) ?? '' }, `/community/${id}`).catch(() => undefined);
  c.setStatus(201);
  return { comment: presentComment({ id: cid, ...cm }, c.uid) };
});
/** Authors take down their own words; moderators remove anything. Removed text stays out of view. */
route('DELETE', '/community/posts/:id', 'self:write', async (c) => {
  const id = c.params[0];
  const p = await c.ctx.store.get(`posts/${id}`).catch(() => null);
  if (!p) throw notFound();
  const mod = can(c.role, 'content:moderate') && p.authorId !== c.uid;
  if (p.authorId !== c.uid && !mod) throw forbidden();
  await c.ctx.store.commit([
    { type: 'update', path: `posts/${id}`, data: { status: 'removed', updatedAt: c.now.toISOString(), ...(mod ? { moderatedBy: c.uid } : {}) } },
    ...(mod ? [await audit(c, 'post.removed', 'post', id)] : []),
  ]);
  return { ok: true };
});
route('DELETE', '/community/posts/:id/comments/:id', 'self:write', async (c) => {
  const [id, cid] = c.params;
  const cm = await c.ctx.store.get(`posts/${id}/comments/${cid}`).catch(() => null);
  if (!cm) throw notFound();
  const mod = can(c.role, 'content:moderate') && cm.authorId !== c.uid;
  if (cm.authorId !== c.uid && !mod) throw forbidden();
  const p = await c.ctx.store.get(`posts/${id}`).catch(() => null);
  await c.ctx.store.commit([
    { type: 'update', path: `posts/${id}/comments/${cid}`, data: { status: 'removed', ...(mod ? { moderatedBy: c.uid } : {}) } },
    ...(p && cm.status === 'active' && p.status === 'active' ? [{ type: 'update', path: `posts/${id}`, data: { commentCount: Math.max(0, ((p.commentCount as number) ?? 1) - 1), updatedAt: c.now.toISOString() } } as Write] : []),
    ...(mod ? [await audit(c, 'comment.removed', 'post', id, { commentId: cid })] : []),
  ]);
  return { ok: true };
});
route('POST', '/community/posts/:id/report', 'self:write', async (c) => {
  const id = c.params[0];
  const b = reportBody.parse(c.body);
  const p = await c.ctx.store.get(`posts/${id}`).catch(() => null);
  if (!p || p.status !== 'active') throw notFound();
  if (p.authorId === c.uid) throw forbidden('cannot_report_own');
  if (await c.ctx.store.get(`posts/${id}/reports/${c.uid}`)) throw new HttpError(409, 'already_reported');
  const count = ((p.reportCount as number) ?? 0) + 1;
  await c.ctx.store.commit([
    { type: 'set', path: `posts/${id}/reports/${c.uid}`, data: { reason: b.reason, details: b.details ?? null, resolved: false, createdAt: c.now.toISOString() } },
    { type: 'update', path: `posts/${id}`, data: { reportCount: count, ...(count >= REPORTS_TO_HIDE ? { status: 'hidden' } : {}) } },
  ]);
  c.setStatus(201);
  return { ok: true, hidden: count >= REPORTS_TO_HIDE };
});
route('GET', '/admin/community', 'content:moderate', async (c) => {
  const status = c.q.get('status') || 'hidden';
  const rows = (await c.ctx.store.query('posts', [['status', '==', status]])).map(withId)
    .sort((a, b) => Number(b.reportCount ?? 0) - Number(a.reportCount ?? 0) || byDesc((x: Data) => x.createdAt as string)(a, b)).slice(0, 200);
  return {
    posts: await Promise.all(rows.map(async (p) => ({
      ...presentPost(p, c.uid),
      reports: (await c.ctx.store.query(`posts/${p.id}/reports`)).filter((r) => !r.data.resolved).map((r) => ({ reason: r.data.reason, details: r.data.details ?? null })),
    }))),
  };
});
route('POST', '/admin/community/:id/moderate', 'content:moderate', async (c) => {
  const id = c.params[0];
  const { decision, note } = z.object({ decision: z.enum(['restore', 'remove']), note: z.string().trim().max(500).nullish() }).parse(c.body);
  const p = await c.ctx.store.get(`posts/${id}`);
  if (!p) throw notFound();
  const reports = await c.ctx.store.query(`posts/${id}/reports`);
  await c.ctx.store.commit([
    { type: 'update', path: `posts/${id}`, data: { status: decision === 'restore' ? 'active' : 'removed', reportCount: 0, moderatedBy: c.uid, updatedAt: c.now.toISOString() } },
    ...reports.map((r): Write => ({ type: 'update', path: `posts/${id}/reports/${r.id}`, data: { resolved: true } })),
    await audit(c, decision === 'restore' ? 'post.restored' : 'post.removed', 'post', id, { note: note ?? null }),
  ]);
  return { ok: true };
});

/* ---------------- Admin dashboard (Phase 5): what needs attention, and the audit trail ---------------- */
route('GET', '/admin/stats', 'users:read', async (c) => {
  const store = c.ctx.store;
  const weekAgo = new Date(c.now.getTime() - 7 * 86_400_000).toISOString();
  const [users, cases, listings, docs, officers, posts] = await Promise.all([
    store.query('users'), store.query('cases'), store.query('listings', [['status', '==', 'pending']]),
    store.query('library', [['status', '==', 'in_review']]), store.query('officers', [['status', '==', 'pending']]), store.query('posts', [['status', '==', 'hidden']]),
  ]);
  const byRole: Record<string, number> = {};
  for (const u of users) byRole[u.data.role as string] = (byRole[u.data.role as string] ?? 0) + 1;
  const openCases = cases.filter((k) => k.data.status === 'open' || k.data.status === 'in_progress');
  return {
    users: { total: users.length, newThisWeek: users.filter((u) => (u.data.createdAt as string) >= weekAgo).length, guests: users.filter((u) => !u.data.email && !u.data.phone).length, byRole },
    cases: { open: openCases.length, urgent: openCases.filter((k) => k.data.urgent).length, thisWeek: cases.filter((k) => (k.data.createdAt as string) >= weekAgo).length },
    queues: { listings: listings.length, documents: docs.length, officers: officers.length, posts: posts.length },
  };
});
route('GET', '/admin/audit', 'audit:read', async (c) => {
  const rows = (await c.ctx.store.query('audit')).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 100);
  const names = new Map<string, string | null>();
  for (const id of new Set(rows.map((r) => r.actorId as string))) {
    const u = await c.ctx.store.get(`users/${id}`).catch(() => null);
    names.set(id, (u?.displayName as string) ?? null);
  }
  return { entries: rows.map((r) => ({ id: r.id, action: r.action, targetType: r.targetType, targetId: r.targetId, metadata: r.metadata ?? {}, createdAt: r.createdAt, actorName: names.get(r.actorId as string) ?? null })) };
});

/* ---------------- Modern agricultural cooperatives ---------------- */
// Admins keep the list (name, place, type, members, products, contact, photo) and post news. Farmers
// search by province/district, apply to join, follow the request, and get the cooperative's news once
// they are members.
// cash_crops and mixed are no longer offered in the app, but older records may still carry them.
const COOP_TYPES = ['vegetables', 'rice', 'mango', 'banana', 'pepper', 'pineapple', 'fruit', 'livestock', 'fishery', 'cash_crops', 'mixed', 'other'] as const;
/** Photos are kept small and stored with the record (Firestore, free plan): a JPEG data URL. */
const photo = z.string().max(400_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).nullish();
const coopBody = z.object({
  name: z.string().trim().min(2).max(160), provinceCode: z.enum(PROVINCE_CODES), district: optText(80), commune: optText(80), village: optText(80),
  type: z.enum(COOP_TYPES), typeOther: optText(80), memberCount: z.number().int().min(0).max(1_000_000).default(0), products: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  contactName: optText(120), contactPhone: optText(30), description: optText(4000), joinInfo: optText(2000), photo,
  establishedYear: z.number().int().min(1950).max(2100).nullish(),
});
const coopNewsBody = z.object({ title: z.string().trim().min(2).max(160), body: z.string().trim().max(4000).default('') });
const applyBody = z.object({ name: z.string().trim().min(2).max(120), phone: z.string().trim().min(6).max(30), village: optText(160), message: optText(1000) });

const presentCoop = (r: Data & { id: string }, withPhoto = true) => {
  const { createdBy: _c, ...rest } = r;
  return { typeOther: null, district: null, commune: null, village: null, contactName: null, contactPhone: null, description: null, joinInfo: null, photo: null, establishedYear: null, products: [], ...rest, ...(withPhoto ? {} : { photo: null }) };
};
route('GET', '/coops', 'self:read', async (c) => {
  const province = c.q.get('province'), district = c.q.get('district')?.trim().toLowerCase(), type = c.q.get('type'), q = c.q.get('q')?.trim().toLowerCase();
  const rows = (await c.ctx.store.query('coops', [['status', '==', 'active'], ...(province ? [['provinceCode', '==', province] as [string, '==', string]] : [])])).map(withId)
    .filter((r) => (!type || r.type === type) && (!district || String(r.district ?? '').toLowerCase().includes(district))
      && (!q || searchScore(q, [r.name, r.typeOther ?? '', ...(r.products as string[] ?? []), r.description ?? ''].join(' ')) > 0));
  return { coops: rows.sort((a, b) => String(a.name).localeCompare(String(b.name))).map((r) => presentCoop(r)) };
});
route('GET', '/coops/mine', 'self:read', async (c) => ({
  applications: (await c.ctx.store.query('coopApplications', [['userId', '==', c.uid]])).map(withId).sort(byDesc((x: Data) => x.createdAt as string)),
}));
route('GET', '/coops/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const k = await c.ctx.store.get(`coops/${id}`).catch(() => null);
  if (!k || (k.status !== 'active' && !can(c.role, 'knowledge:manage'))) throw notFound();
  const news = (await c.ctx.store.query(`coops/${id}/news`)).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 50);
  const mine = (await c.ctx.store.query('coopApplications', [['userId', '==', c.uid]])).map(withId).filter((a) => a.coopId === id && a.status !== 'withdrawn')
    .sort(byDesc((x: Data) => x.createdAt as string))[0] ?? null;
  return { coop: presentCoop({ id, ...k }), news, application: mine };
});
route('POST', '/coops/:id/apply', 'self:write', async (c) => {
  const id = c.params[0];
  const b = applyBody.parse(c.body);
  const k = await c.ctx.store.get(`coops/${id}`).catch(() => null);
  if (!k || k.status !== 'active') throw notFound();
  const mine = (await c.ctx.store.query('coopApplications', [['userId', '==', c.uid]])).filter((a) => a.data.coopId === id && ['pending', 'approved'].includes(a.data.status as string));
  if (mine.length) throw new HttpError(409, 'already_applied');
  const aid = c.ctx.store.newId('coopApplications');
  const at = c.now.toISOString();
  const a = { coopId: id, coopName: k.name, provinceCode: k.provinceCode, userId: c.uid, ...nulls(b), status: 'pending', note: null, decidedBy: null, decidedAt: null, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `coopApplications/${aid}`, data: a }]);
  c.setStatus(201);
  return { application: { id: aid, ...a } };
});
route('POST', '/coops/applications/:id/withdraw', 'self:write', async (c) => {
  const id = c.params[0];
  const a = await c.ctx.store.get(`coopApplications/${id}`).catch(() => null);
  if (!a || a.userId !== c.uid) throw notFound();
  if (a.status !== 'pending') throw new HttpError(409, 'invalid_transition');
  await c.ctx.store.commit([{ type: 'update', path: `coopApplications/${id}`, data: { status: 'withdrawn', updatedAt: c.now.toISOString() } }]);
  return { ok: true };
});
// Admin side
route('GET', '/admin/coops', 'knowledge:manage', async (c) => ({
  coops: (await c.ctx.store.query('coops')).map(withId).sort((a, b) => String(a.name).localeCompare(String(b.name))).map((r) => presentCoop(r, false)),
}));
route('POST', '/admin/coops', 'knowledge:manage', async (c) => {
  const b = coopBody.parse(c.body);
  const id = c.ctx.store.newId('coops');
  const at = c.now.toISOString();
  const k = { ...nulls(b), products: b.products, status: 'active', createdBy: c.uid, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `coops/${id}`, data: k }, await audit(c, 'coop.created', 'coop', id, { name: b.name })]);
  c.setStatus(201);
  return { coop: presentCoop({ id, ...k }) };
});
route('PATCH', '/admin/coops/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = coopBody.partial().extend({ status: z.enum(['active', 'archived']).optional() }).parse(c.body);
  const k = await c.ctx.store.get(`coops/${id}`);
  if (!k) throw notFound();
  const patch = { ...nulls(b), updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'update', path: `coops/${id}`, data: patch }, await audit(c, 'coop.edited', 'coop', id)]);
  return { coop: presentCoop({ id, ...k, ...patch }) };
});
route('DELETE', '/admin/coops/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const k = await c.ctx.store.get(`coops/${id}`);
  if (!k) throw notFound();
  const news = await c.ctx.store.query(`coops/${id}/news`);
  await c.ctx.store.commit([
    { type: 'delete', path: `coops/${id}` },
    ...news.map((n): Write => ({ type: 'delete', path: `coops/${id}/news/${n.id}` })),
    await audit(c, 'coop.deleted', 'coop', id, { name: k.name }),
  ]);
  return { ok: true };
});
route('POST', '/admin/coops/:id/news', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = coopNewsBody.parse(c.body);
  const k = await c.ctx.store.get(`coops/${id}`);
  if (!k) throw notFound();
  const nid = c.ctx.store.newId(`coops/${id}/news`);
  const at = c.now.toISOString();
  await c.ctx.store.commit([{ type: 'set', path: `coops/${id}/news/${nid}`, data: { ...b, createdBy: c.uid, createdAt: at } }, await audit(c, 'coop.news', 'coop', id)]);
  // Members hear about it.
  const members = (await c.ctx.store.query('coopApplications', [['coopId', '==', id]])).filter((a) => a.data.status === 'approved');
  for (const m of members) await notify(c, m.data.userId as string, 'cases', 'coop_news', 'notif.coopNews', { coop: k.name as string, title: b.title }, `/coops/${id}`).catch(() => undefined);
  c.setStatus(201);
  return { news: { id: nid, ...b, createdAt: at } };
});
route('DELETE', '/admin/coops/:id/news/:id', 'knowledge:manage', async (c) => {
  const [id, nid] = c.params;
  await c.ctx.store.commit([{ type: 'delete', path: `coops/${id}/news/${nid}` }]);
  return { ok: true };
});
route('GET', '/admin/coop-applications', 'knowledge:manage', async (c) => {
  const status = c.q.get('status') || 'pending';
  return { applications: (await c.ctx.store.query('coopApplications', [['status', '==', status]])).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 300) };
});
route('POST', '/admin/coop-applications/:id/decide', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const { decision, note } = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).nullish() }).parse(c.body);
  const a = await c.ctx.store.get(`coopApplications/${id}`);
  if (!a) throw notFound();
  if (a.status !== 'pending') throw new HttpError(409, 'invalid_transition');
  const at = c.now.toISOString();
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const writes: Write[] = [{ type: 'update', path: `coopApplications/${id}`, data: { status, note: note ?? null, decidedBy: c.uid, decidedAt: at, updatedAt: at } }, await audit(c, `coop_application.${status}`, 'coop', a.coopId as string)];
  if (decision === 'approve') {
    const k = await c.ctx.store.get(`coops/${a.coopId}`);
    if (k) writes.push({ type: 'update', path: `coops/${a.coopId}`, data: { memberCount: ((k.memberCount as number) ?? 0) + 1, updatedAt: at } });
  }
  await c.ctx.store.commit(writes);
  await notify(c, a.userId as string, 'cases', 'coop_application', decision === 'approve' ? 'notif.coopApproved' : 'notif.coopRejected', { coop: a.coopName as string, note: note ?? '' }, `/coops/${a.coopId}`).catch(() => undefined);
  return { ok: true };
});

/* ---------------- Alerts: news, tips and warnings from staff (weather, floods, pests, market…) ---------------- */
const ALERT_KINDS = ['announcement', 'weather', 'heavy_rain', 'flood', 'landslide', 'storm', 'drought', 'pest', 'disease', 'livestock', 'market', 'tip', 'other'] as const;
/** Saves a notice's photos one per record (up to ~900 KB each), removing ones no longer there. */
function alertPhotoWrites(id: string, images: string[], before: number): Write[] {
  const w: Write[] = images.map((image, i) => ({ type: 'set', path: `alertMedia/${id}__${i}`, data: { alertId: id, n: i, image } }));
  for (let i = images.length; i < Math.max(before, 8); i++) if (i < before) w.push({ type: 'delete', path: `alertMedia/${id}__${i}` });
  if (before) w.push({ type: 'delete', path: `alertMedia/${id}` });
  return w;
}
const alertImage = (max: number) => z.string().max(max).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const alertBody = z.object({
  title: z.string().trim().min(3).max(160), body: z.string().trim().max(4000).default(''), kind: z.enum(ALERT_KINDS),
  severity: z.enum(['info', 'warning', 'danger']).default('info'), provinces: z.array(z.enum(PROVINCE_CODES)).max(25).default([]),
  validUntil: isoDate.nullish(), source: optText(200), sourceUrl: optUrl(),
  // A notice can carry photos (kept in alertMedia), a small cover for lists, a PDF and a sound file (Drive links).
  cover: alertImage(170_000).nullish(), images: z.array(alertImage(900_000)).max(8).optional(),
  pdfUrl: optUrl(), audioUrl: optUrl(),
  durationSec: z.number().int().min(0).max(36_000).nullish(),
});
const SEVERITY_ORDER: Record<string, number> = { danger: 0, warning: 1, info: 2 };
route('GET', '/alerts', 'self:read', async (c) => {
  const province = (c.q.get('province') || ((await c.ctx.store.get(`profiles/${c.uid}`))?.provinceCode as string | undefined)) ?? null;
  const today = new Date(c.now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const rows = (await c.ctx.store.query('alerts', [['status', '==', 'active']])).map(withId)
    .filter((a) => (!a.validUntil || (a.validUntil as string) >= today) && (!(a.provinces as string[])?.length || (province != null && (a.provinces as string[]).includes(province))));
  return { alerts: rows.sort((a, b) => (SEVERITY_ORDER[a.severity as string] ?? 3) - (SEVERITY_ORDER[b.severity as string] ?? 3) || byDesc((x: Data) => x.createdAt as string)(a, b)).slice(0, 150) };
});
route('GET', '/alerts/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const a = await c.ctx.store.get(`alerts/${id}`);
  if (!a || (a.status !== 'active' && !can(c.role, 'knowledge:manage'))) throw notFound();
  // Each photo is its own record (alertMedia/{id}__{n}); older notices kept them together.
  const n = Number(a.imageCount ?? 0);
  let images: string[] = [];
  if (n) {
    const each = await Promise.all(Array.from({ length: n }, (_, i) => c.ctx.store.get(`alertMedia/${id}__${i}`).catch(() => null)));
    images = each.map((d) => d?.image as string | undefined).filter((x): x is string => !!x);
    if (!images.length) images = ((await c.ctx.store.get(`alertMedia/${id}`).catch(() => null))?.images as string[] | undefined) ?? [];
  }
  return { alert: { id, ...a }, images };
});
route('GET', '/admin/alerts', 'knowledge:manage', async (c) => ({
  alerts: (await c.ctx.store.query('alerts')).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 200),
}));
route('POST', '/admin/alerts', 'knowledge:manage', async (c) => {
  const { images = [], ...b } = alertBody.parse(c.body);
  const id = c.ctx.store.newId('alerts');
  const at = c.now.toISOString();
  const a = { ...nulls(b), provinces: b.provinces, imageCount: images.length, status: 'active', createdBy: c.uid, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `alerts/${id}`, data: a }, ...alertPhotoWrites(id, images, 0),
    await audit(c, 'alert.published', 'alert', id, { kind: b.kind, severity: b.severity })]);
  c.setStatus(201);
  return { alert: { id, ...a } };
});
route('PATCH', '/admin/alerts/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const { images, ...b } = alertBody.partial().extend({ status: z.enum(['active', 'archived']).optional() }).parse(c.body);
  const a = await c.ctx.store.get(`alerts/${id}`);
  if (!a) throw notFound();
  const patch = { ...nulls(b), ...(images ? { imageCount: images.length } : {}), updatedAt: c.now.toISOString() };
  const media: Write[] = images ? alertPhotoWrites(id, images, Number(a.imageCount ?? 0)) : [];
  await c.ctx.store.commit([{ type: 'update', path: `alerts/${id}`, data: patch }, ...media, await audit(c, 'alert.edited', 'alert', id)]);
  return { alert: { id, ...a, ...patch } };
});
route('DELETE', '/admin/alerts/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const a = await c.ctx.store.get(`alerts/${id}`);
  if (!a) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `alerts/${id}` }, ...alertPhotoWrites(id, [], Number(a.imageCount ?? 0)), await audit(c, 'alert.deleted', 'alert', id)]);
  return { ok: true };
});

/* ---------------- Plants and animals: names (also local ones), photos, formatted text ---------------- */
// Written by admins; the AI uses the local names when it answers and when it looks at a photo.
const SPECIES_HTML = /^[\s\S]*$/;
const speciesImage = (max: number) => z.string().max(max).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const speciesBody = z.object({
  kind: z.enum(['plant', 'animal']), nameKm: z.string().trim().min(1).max(120), aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  nameEn: optText(120), scientific: optText(160), category: optText(80), html: z.string().max(60_000).regex(SPECIES_HTML).default(''),
  cover: speciesImage(125_000).nullish(), images: z.array(speciesImage(170_000)).max(6).refine((a) => a.join('').length <= 980_000, 'photos too large').optional(),
});
/** Plain text of the formatted description (for search and the AI). */
const htmlText = (html: string) => html.replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20_000);
route('GET', '/species', 'self:read', async (c) => ({
  species: (await c.ctx.store.query('species')).map(withId).map(({ html: _h, ...r }) => ({ ...r, text: String(r.text ?? '').slice(0, 300) }) as Data)
    .sort((a, b) => String(a.nameKm).localeCompare(String(b.nameKm), 'km')),
}));
route('GET', '/species/:id', 'self:read', async (c) => {
  const id = c.params[0];
  const s = await c.ctx.store.get(`species/${id}`);
  if (!s) throw notFound();
  const m = s.imageCount ? await c.ctx.store.get(`speciesMedia/${id}`).catch(() => null) : null;
  return { species: { id, ...s }, images: (m?.images as string[] | undefined) ?? [] };
});
route('POST', '/admin/species', 'knowledge:manage', async (c) => {
  const { images = [], ...b } = speciesBody.parse(c.body);
  const id = c.ctx.store.newId('species');
  const at = c.now.toISOString();
  const doc = { ...nulls(b), aliases: b.aliases, html: b.html, text: htmlText(b.html), imageCount: images.length, createdBy: c.uid, createdAt: at, updatedBy: c.uid, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `species/${id}`, data: doc }, ...(images.length ? [{ type: 'set' as const, path: `speciesMedia/${id}`, data: { images } }] : []), await audit(c, 'species.created', 'species', id)]);
  c.setStatus(201);
  return { species: { id, ...doc } };
});
route('PATCH', '/admin/species/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`species/${id}`);
  if (!prev) throw notFound();
  const { images, ...b } = speciesBody.parse(c.body);
  const doc = { ...nulls(b), aliases: b.aliases, html: b.html, text: htmlText(b.html), imageCount: images ? images.length : prev.imageCount ?? 0,
    createdBy: prev.createdBy, createdAt: prev.createdAt, updatedBy: c.uid, updatedAt: c.now.toISOString() };
  const media: Write[] = !images ? [] : images.length ? [{ type: 'set', path: `speciesMedia/${id}`, data: { images } }] : prev.imageCount ? [{ type: 'delete', path: `speciesMedia/${id}` }] : [];
  await c.ctx.store.commit([{ type: 'set', path: `species/${id}`, data: doc }, ...media, await audit(c, 'species.edited', 'species', id)]);
  return { species: { id, ...doc } };
});
route('DELETE', '/admin/species/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const s = await c.ctx.store.get(`species/${id}`);
  if (!s) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `species/${id}` }, ...(s.imageCount ? [{ type: 'delete' as const, path: `speciesMedia/${id}` }] : []), await audit(c, 'species.deleted', 'species', id)]);
  return { ok: true };
});

/* ---------------- Agricultural knowledge (sector → item → topic), written by admins ---------------- */
// One article per topic, kept under a predictable ID (sector__item__topic). Admins write, add photos and a
// PDF, edit and delete; everyone signed in (also guests) reads. The AI uses these articles as references.
const knowledgeBody = z.object({
  sector: z.enum(['cultivation', 'livestock', 'aquaculture', 'rubber']),
  item: z.string().regex(/^[a-z_]{2,40}$/), topic: z.string().regex(/^[a-z_]{2,40}$/),
  bodyKm: z.string().trim().max(30_000).default(''), bodyEn: optText(30_000),
  images: z.array(z.string().max(300_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)).max(3).default([]),
  pdfUrl: optUrl(), source: optText(300),
});
const knowledgeId = (b: { sector: string; item: string; topic: string }) => `${b.sector}__${b.item}__${b.topic}`;

route('GET', '/knowledge', 'self:read', async (c) => {
  const sector = c.q.get('sector'), item = c.q.get('item');
  if (!sector) throw badRequest('validation_error', 'sector is required');
  const rows = (await c.ctx.store.query('knowledge', [['sector', '==', sector], ...(item ? [['item', '==', item] as [string, '==', string]] : [])])).map(withId);
  // Listing a whole sector only needs which topics exist (to show counts), not the text and photos.
  return { articles: item ? rows.map(({ pdfText: _p, ...r }) => r) : rows.map(({ id, sector: s2, item: it, topic, updatedAt }) => ({ id, sector: s2, item: it, topic, updatedAt })) };
});
route('PUT', '/admin/knowledge', 'knowledge:manage', async (c) => {
  const b = knowledgeBody.parse(c.body);
  const id = knowledgeId(b);
  const prev = await c.ctx.store.get(`knowledge/${id}`);
  const at = c.now.toISOString();
  // The PDF's text (read for the AI, kept in aiText) stays while the PDF is the same.
  const kInfo = { title: knowledgeTitle(b.sector, b.item, b.topic), sector: b.sector, item: b.item, pdfUrl: b.pdfUrl ?? null };
  const gone = (prev?.pdfUrl ?? null) === (b.pdfUrl ?? null) ? [] : b.pdfUrl ? await aiStubWrites(c, 'knowledge', id, kInfo) : await aiTextWrites(c, 'knowledge', id, kInfo, null, 'pdf');
  const doc = { ...nulls(b), images: b.images, updatedBy: c.uid, updatedAt: at, createdAt: (prev?.createdAt as string) ?? at };
  await c.ctx.store.commit([{ type: 'set', path: `knowledge/${id}`, data: doc }, ...gone, await audit(c, prev ? 'knowledge.edited' : 'knowledge.created', 'knowledge', id)]);
  return { article: { id, ...doc } };
});
route('DELETE', '/admin/knowledge/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  if (!(await c.ctx.store.get(`knowledge/${id}`))) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `knowledge/${id}` }, ...(await aiTextWrites(c, 'knowledge', id, { title: '' }, null, 'pdf')), await audit(c, 'knowledge.deleted', 'knowledge', id)]);
  return { ok: true };
});

/* ---------------- More knowledge per topic: articles, PDFs, audio and pictures ---------------- */
// Besides the main article of a topic, admins add as many entries as they like. Lists send only a small
// cover (thumb); the full pictures come with one entry.
const KENTRY_KINDS = ['article', 'pdf', 'audio', 'image'] as const;
const dataImage = (max: number) => z.string().max(max).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const kEntryBody = z.object({
  sector: z.enum(['cultivation', 'livestock', 'aquaculture', 'rubber']),
  item: z.string().regex(/^[a-z_]{2,40}$/), topic: z.string().regex(/^[a-z_]{2,40}$/),
  kind: z.enum(KENTRY_KINDS), title: z.string().trim().min(2).max(200), publishedOn: isoDate,
  body: optText(30_000), images: z.array(dataImage(220_000)).max(4).default([]), thumb: dataImage(45_000).nullish(),
  pdfUrl: optUrl(), pdfText: z.string().max(60_000).nullish(), audioUrl: optUrl(), durationSec: z.number().int().min(0).max(36_000).nullish(), source: optText(300),
}).superRefine((b, ctx) => {
  const need = b.kind === 'pdf' ? b.pdfUrl : b.kind === 'audio' ? b.audioUrl : b.kind === 'image' ? b.images.length > 0 : (b.body ?? '').length >= 5;
  if (!need) ctx.addIssue({ code: 'custom', message: `${b.kind} needs its content`, path: [b.kind] });
});
const kEntrySummary = ({ images, body, pdfText: _p, pdfTextBy: _b, ...rest }: Data) => ({ ...rest, imageCount: Array.isArray(images) ? images.length : 0, excerpt: typeof body === 'string' ? body.slice(0, 160) : null });
/* Photos on the knowledge cards: built into the app, or chosen by an admin (stored here, one per card). */
route('GET', '/knowledge/photos', 'self:read', async (c) => {
  const sector = c.q.get('sector') ?? '_';
  const rows = await c.ctx.store.query('knowledgePhotos', [['sector', '==', sector]]);
  return { photos: Object.fromEntries(rows.map((r) => [String(r.data.item), String(r.data.image)])) };
});
route('PUT', '/admin/knowledge/photos/([a-z_]{1,20})/([a-z_]{2,40})', 'knowledge:manage', async (c) => {
  const [sector, item] = c.params;
  if (!/^(_|cultivation|livestock|aquaculture|rubber)$/.test(sector) || !/^[a-z_]{2,40}$/.test(item)) throw badRequest('validation_error', 'Unknown card');
  const b = z.object({ image: dataImage(160_000) }).parse(c.body);
  await c.ctx.store.commit([{ type: 'set', path: `knowledgePhotos/${sector}__${item}`, data: { sector, item, image: b.image, updatedBy: c.uid, updatedAt: c.now.toISOString() } },
    await audit(c, 'knowledge.photo_set', 'knowledgePhoto', `${sector}__${item}`)]);
  return { ok: true };
});
route('DELETE', '/admin/knowledge/photos/(_|cultivation|livestock|aquaculture|rubber)/([a-z_]{2,40})', 'knowledge:manage', async (c) => {
  const [sector, item] = c.params;
  await c.ctx.store.commit([{ type: 'delete', path: `knowledgePhotos/${sector}__${item}` }, await audit(c, 'knowledge.photo_removed', 'knowledgePhoto', `${sector}__${item}`)]);
  return { ok: true };
});

route('GET', '/knowledge/entries', 'self:read', async (c) => {
  const sector = c.q.get('sector'), item = c.q.get('item'), topic = c.q.get('topic');
  if (!sector || !item) throw badRequest('validation_error', 'sector and item are required');
  const rows = (await c.ctx.store.query('knowledgeEntries', [['sector', '==', sector], ['item', '==', item]])).map(withId)
    .filter((e) => !topic || e.topic === topic)
    .sort((a, b) => String(b.publishedOn).localeCompare(String(a.publishedOn)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  return { entries: rows.map(kEntrySummary) };
});
route('GET', '/knowledge/entries/:id', 'self:read', async (c) => {
  const e = await c.ctx.store.get(`knowledgeEntries/${c.params[0]}`);
  if (!e) throw notFound();
  return { entry: { id: c.params[0], ...e } };
});
route('POST', '/admin/knowledge/entries', 'knowledge:manage', async (c) => {
  const { pdfText, ...b } = kEntryBody.parse(c.body);
  const id = c.ctx.store.newId('knowledgeEntries');
  const at = c.now.toISOString();
  const doc = { ...nulls(b), images: b.images, createdBy: c.uid, updatedBy: c.uid, createdAt: at, updatedAt: at };
  const info = { title: b.title, sector: b.sector, item: b.item, pdfUrl: b.pdfUrl ?? null };
  const text = pdfText ? await aiTextWrites(c, 'knowledgeEntries', id, info, pdfText, 'pdf') : await aiStubWrites(c, 'knowledgeEntries', id, info);
  await c.ctx.store.commit([{ type: 'set', path: `knowledgeEntries/${id}`, data: doc }, ...text, await audit(c, 'knowledge.entry_created', 'knowledgeEntry', id)]);
  return { entry: { id, ...doc } };
});
route('PATCH', '/admin/knowledge/entries/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`knowledgeEntries/${id}`);
  if (!prev) throw notFound();
  const { pdfText, ...b } = kEntryBody.parse(c.body);
  // Keep the PDF's text when the same PDF stays (the edit form does not send it again).
  const info = { title: b.title, sector: b.sector, item: b.item, pdfUrl: b.pdfUrl ?? null };
  const text = pdfText ? await aiTextWrites(c, 'knowledgeEntries', id, info, pdfText, 'pdf')
    : b.pdfUrl !== prev.pdfUrl ? (b.pdfUrl ? await aiStubWrites(c, 'knowledgeEntries', id, info) : await aiTextWrites(c, 'knowledgeEntries', id, info, null, 'pdf')) : [];
  const doc = { ...nulls(b), images: b.images, createdBy: prev.createdBy, createdAt: prev.createdAt, updatedBy: c.uid, updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: `knowledgeEntries/${id}`, data: doc }, ...text, await audit(c, 'knowledge.entry_edited', 'knowledgeEntry', id)]);
  return { entry: { id, ...doc } };
});
// Cover and PDF text made in the app from the entry's PDF (no other change).
route('PUT', '/admin/knowledge/entries/:id/cover', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = z.object({ thumb: dataImage(45_000), pdfText: z.string().max(60_000).nullish() }).parse(c.body);
  const e = await c.ctx.store.get(`knowledgeEntries/${id}`);
  if (!e) throw notFound();
  const text = b.pdfText && (await aiEntry(c.ctx.store, 'knowledgeEntries', id))?.by !== 'ai'
    ? await aiTextWrites(c, 'knowledgeEntries', id, { title: String(e.title ?? ''), sector: e.sector as string, item: e.item as string }, b.pdfText, 'pdf') : [];
  await c.ctx.store.commit([{ type: 'update', path: `knowledgeEntries/${id}`, data: { thumb: b.thumb } }, ...text]);
  return { ok: true };
});
route('DELETE', '/admin/knowledge/entries/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  if (!(await c.ctx.store.get(`knowledgeEntries/${id}`))) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `knowledgeEntries/${id}` }, ...(await aiTextWrites(c, 'knowledgeEntries', id, { title: '' }, null, 'pdf')), await audit(c, 'knowledge.entry_deleted', 'knowledgeEntry', id)]);
  return { ok: true };
});

/* ---------------- Opportunities and support (credit, aid, scholarships, training, buyers, projects) ---------------- */
const OPP_TYPES = ['credit', 'aid', 'scholarship', 'training', 'market', 'project'] as const;
const oppBody = z.object({
  // Only the type and a title are needed; everything else is optional.
  type: z.enum(OPP_TYPES), title: z.string().trim().min(2).max(200), organization: z.string().trim().max(200).default(''),
  description: z.string().trim().max(8000).default(''), provinces: z.array(z.enum(PROVINCE_CODES)).max(25).default([]),
  deadline: isoDate.nullish(), contactName: optText(120), contactPhone: optText(30), link: optUrl(),
  photo, pdfUrl: optUrl(),
});
/* ---------------- Disaster reports: farmers report, admins check, verified ones go on the map ---------------- */
// A farmer reports heavy rain, flood, landslide, storm or drought where they are. Admins mark it as being
// checked, verified, or not confirmable; a verified report can be published, which puts it on the map and
// in the warnings (an alert for that province). Reporters are told when the status changes.
export const DISASTER_TYPES = ['heavy_rain', 'flood', 'landslide', 'storm', 'drought'] as const;
const DISASTER_SEVERITY = ['low', 'medium', 'high', 'critical'] as const;
const DISASTERS_PER_DAY = 10;
const smallImage = (max: number) => z.string().max(max).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const disasterBody = z.object({
  type: z.enum(DISASTER_TYPES), severity: z.enum(DISASTER_SEVERITY),
  provinceCode: z.enum(PROVINCE_CODES), district: optText(80), commune: optText(80), village: optText(80),
  lat: z.number().min(9).max(15.5).nullish(), lng: z.number().min(102).max(108.5).nullish(),
  description: z.string().trim().min(10).max(2000),
  photos: z.array(smallImage(250_000)).max(3).default([]),
  thumb: smallImage(40_000).nullish(),
  videoUrl: optUrl(),
});
const presentDisaster = (r: Data & { id: string }, full: boolean, mine: boolean) => {
  const { reporterId: _r, photos, reviewedBy: _rv, ...rest } = r;
  return { district: null, commune: null, village: null, lat: null, lng: null, thumb: null, videoUrl: null, reviewNote: null, alertId: null,
    ...rest, photos: full ? (photos ?? []) : [], mine, reporterName: full || mine ? r.reporterName ?? null : null };
};
route('GET', '/disasters', 'self:read', async (c) => {
  const type = c.q.get('type'), province = c.q.get('province');
  const rows = (await c.ctx.store.query('disasters', [['published', '==', true]])).map(withId)
    .filter((r) => (!type || r.type === type) && (!province || r.provinceCode === province))
    .sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 300);
  return { reports: rows.map((r) => presentDisaster(r, false, r.reporterId === c.uid)) };
});
route('GET', '/disasters/mine', 'self:read', async (c) => ({
  reports: (await c.ctx.store.query('disasters', [['reporterId', '==', c.uid]])).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).map((r) => presentDisaster(r, false, true)),
}));
route('POST', '/disasters', 'self:write', async (c) => {
  const b = disasterBody.parse(c.body);
  if (await ownRecentCount(c, 'disasters', 'reporterId') >= DISASTERS_PER_DAY) throw new HttpError(429, 'report_daily_limit');
  const u = await c.ctx.store.get(`users/${c.uid}`);
  const id = c.ctx.store.newId('disasters');
  const at = c.now.toISOString();
  const d = { ...b, lat: b.lat ?? null, lng: b.lng ?? null, thumb: b.thumb ?? null, videoUrl: b.videoUrl ?? null,
    reporterId: c.uid, reporterName: (u?.displayName as string | undefined) ?? null, status: 'pending', published: false,
    reviewedBy: null, reviewedAt: null, reviewNote: null, alertId: null, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `disasters/${id}`, data: d }]);
  return { report: presentDisaster({ ...d, id }, true, true) };
});
route('GET', '/disasters/:id', 'self:read', async (c) => {
  const r = await c.ctx.store.get(`disasters/${c.params[0]}`).catch(() => null);
  const admin = can(c.role, 'knowledge:manage');
  if (!r || !(r.published === true || r.reporterId === c.uid || admin)) throw notFound();
  return { report: presentDisaster({ ...r, id: c.params[0] }, true, r.reporterId === c.uid) };
});
route('DELETE', '/disasters/:id', 'self:write', async (c) => {
  const r = await c.ctx.store.get(`disasters/${c.params[0]}`).catch(() => null);
  if (!r || r.reporterId !== c.uid) throw notFound();
  if (r.status !== 'pending') throw new HttpError(409, 'already_reviewed');
  await c.ctx.store.commit([{ type: 'delete', path: `disasters/${c.params[0]}` }]);
  return { ok: true };
});
route('GET', '/admin/disasters', 'knowledge:manage', async (c) => {
  const status = c.q.get('status');
  const rows = (await c.ctx.store.query('disasters')).map(withId).filter((r) => !status || r.status === status)
    .sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 300);
  return { reports: rows.map((r) => presentDisaster(r, false, false)).map((r, i) => ({ ...r, reporterName: rows[i].reporterName ?? null })) };
});
const SEVERITY_TO_ALERT: Record<string, 'info' | 'warning' | 'danger'> = { low: 'info', medium: 'warning', high: 'danger', critical: 'danger' };
route('PATCH', '/admin/disasters/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = z.object({ status: z.enum(['reviewing', 'verified', 'unconfirmed', 'resolved']), note: optText(1000), publish: z.boolean().default(false) }).parse(c.body);
  const r = await c.ctx.store.get(`disasters/${id}`);
  if (!r) throw notFound();
  // Only verified (or later resolved) reports can be on the map.
  const publish = (b.status === 'verified' || b.status === 'resolved') && (b.publish || (b.status === 'resolved' && r.published === true));
  const at = c.now.toISOString();
  const writes: Write[] = [];
  let alertId = (r.alertId as string | null) ?? null;
  if (publish && !alertId && b.status === 'verified') {
    // A warning for that province, shown for 7 days (admins can edit or remove it under Alerts).
    alertId = c.ctx.store.newId('alerts');
    const until = new Date(c.now.getTime() + 7 * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 10);
    const place = [r.village, r.commune, r.district].filter(Boolean).join(', ');
    writes.push({ type: 'set', path: `alerts/${alertId}`, data: {
      title: `${DISASTER_TITLE[r.type as string] ?? r.type}${place ? ` · ${place}` : ''}`, body: String(r.description),
      kind: r.type, severity: SEVERITY_TO_ALERT[r.severity as string] ?? 'warning', provinces: [r.provinceCode], validUntil: until,
      source: null, sourceUrl: null, status: 'active', disasterId: id, createdBy: c.uid, createdAt: at, updatedAt: at } });
  }
  if (!publish && alertId) { writes.push({ type: 'update', path: `alerts/${alertId}`, data: { status: 'archived', updatedAt: at } }); alertId = null; }
  writes.push({ type: 'update', path: `disasters/${id}`, data: { status: b.status, published: publish, reviewNote: b.note ?? null, reviewedBy: c.uid, reviewedAt: at, alertId, updatedAt: at } });
  writes.push(await audit(c, `disaster.${b.status}`, 'disaster', id, { published: publish }));
  await c.ctx.store.commit(writes);
  await notify(c, r.reporterId as string, 'cases', 'disaster', 'notif.disasterStatus', { status: b.status }, `/disasters/${id}`).catch(() => undefined);
  return { ok: true, published: publish };
});
route('DELETE', '/admin/disasters/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const r = await c.ctx.store.get(`disasters/${id}`);
  if (!r) throw notFound();
  const writes: Write[] = [{ type: 'delete', path: `disasters/${id}` }, await audit(c, 'disaster.deleted', 'disaster', id)];
  if (r.alertId) writes.push({ type: 'update', path: `alerts/${r.alertId}`, data: { status: 'archived', updatedAt: c.now.toISOString() } });
  await c.ctx.store.commit(writes);
  return { ok: true };
});
/** Khmer titles for the warning made from a verified report (the warning is read by farmers in Khmer). */
const DISASTER_TITLE: Record<string, string> = { heavy_rain: 'ភ្លៀងធ្លាក់ខ្លាំង', flood: 'ទឹកជំនន់', landslide: 'បាក់ដី', storm: 'ព្យុះ', drought: 'គ្រោះរាំងស្ងួត' };

/* ---------------- Agricultural statistics: one document, edited by admins ---------------- */
const yearN = z.number().int().min(1990).max(2100);
const pct = z.number().min(-100).max(100);
const statsBody = z.object({
  share: z.array(z.object({ year: yearN, current: pct, constant: pct })).max(40),
  valueAdded: z.array(z.object({ year: yearN, value: z.number().min(0).max(1e9) })).max(40),
  growth: z.array(z.object({ year: yearN, value: pct })).max(40),
  subsectors: z.array(z.object({ year: yearN, crops: pct, livestock: pct, fisheries: pct, forestry: pct })).max(40),
  note: z.string().trim().max(300).default(''),
});
const byYear = <T extends { year: number }>(rows: T[]) => [...new Map(rows.map((r) => [r.year, r])).values()].sort((a, b) => a.year - b.year);
route('GET', '/stats/agri', 'self:read', async (c) => {
  const d = await c.ctx.store.get('stats/agri').catch(() => null);
  if (!d) return { stats: DEFAULT_AGRI_STATS, saved: false };
  const { updatedBy: _u, ...rest } = d;
  return { stats: rest, saved: true };
});
route('PUT', '/admin/stats/agri', 'knowledge:manage', async (c) => {
  const b = statsBody.parse(c.body);
  const doc = { share: byYear(b.share), valueAdded: byYear(b.valueAdded), growth: byYear(b.growth), subsectors: byYear(b.subsectors), note: b.note, updatedBy: c.uid, updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: 'stats/agri', data: doc }, await audit(c, 'stats.edited', 'stats', 'agri')]);
  const { updatedBy: _u, ...rest } = doc;
  return { stats: rest, saved: true };
});

/* ---------------- Public services: name, category, fee (riel), processing time, validity ---------------- */
const serviceBody = z.object({
  name: z.string().trim().min(2).max(200), category: z.string().trim().min(1).max(80),
  feeRiel: z.number().min(0).max(1e10).nullish(), feeText: optText(120),
  duration: optText(120), validity: optText(120), office: optText(200), note: optText(1000),
});
route('GET', '/public-services', 'self:read', async (c) => ({
  services: (await c.ctx.store.query('publicServices')).map(withId).sort((a, b) => String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name))),
}));
route('POST', '/admin/public-services', 'knowledge:manage', async (c) => {
  const b = serviceBody.parse(c.body);
  const id = c.ctx.store.newId('publicServices');
  const at = c.now.toISOString();
  const doc = { ...nulls(b), createdBy: c.uid, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `publicServices/${id}`, data: doc }, await audit(c, 'service.created', 'publicService', id)]);
  c.setStatus(201);
  return { service: { id, ...doc } };
});
route('PATCH', '/admin/public-services/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const prev = await c.ctx.store.get(`publicServices/${id}`);
  if (!prev) throw notFound();
  const doc = { ...prev, ...nulls(serviceBody.parse(c.body)), updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'set', path: `publicServices/${id}`, data: doc }, await audit(c, 'service.edited', 'publicService', id)]);
  return { service: { id, ...doc } };
});
route('DELETE', '/admin/public-services/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  if (!(await c.ctx.store.get(`publicServices/${id}`))) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `publicServices/${id}` }, await audit(c, 'service.deleted', 'publicService', id)]);
  return { ok: true };
});

route('GET', '/opportunities', 'self:read', async (c) => {
  const type = c.q.get('type');
  const province = (c.q.get('province') || ((await c.ctx.store.get(`profiles/${c.uid}`))?.provinceCode as string | undefined)) ?? null;
  const today = new Date(c.now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const rows = (await c.ctx.store.query('opportunities', [['status', '==', 'active']])).map(withId)
    .filter((o) => (!type || o.type === type) && (!o.deadline || (o.deadline as string) >= today)
      && (!(o.provinces as string[])?.length || c.q.get('all') === '1' || (province != null && (o.provinces as string[]).includes(province))));
  return { opportunities: rows.sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 100).map(({ createdBy: _c, ...o }) => o) };
});
route('GET', '/opportunities/:id', 'self:read', async (c) => {
  const o = await c.ctx.store.get(`opportunities/${c.params[0]}`).catch(() => null);
  if (!o || (o.status !== 'active' && !can(c.role, 'knowledge:manage'))) throw notFound();
  const { createdBy: _c, ...rest } = o;
  return { opportunity: { id: c.params[0], ...rest } };
});
route('GET', '/admin/opportunities', 'knowledge:manage', async (c) => ({
  opportunities: (await c.ctx.store.query('opportunities')).map(withId).sort(byDesc((x: Data) => x.createdAt as string)).slice(0, 300).map(({ photo: _p, ...o }) => o),
}));
route('POST', '/admin/opportunities', 'knowledge:manage', async (c) => {
  const b = oppBody.parse(c.body);
  const id = c.ctx.store.newId('opportunities');
  const at = c.now.toISOString();
  const o = { ...nulls(b), provinces: b.provinces, status: 'active', createdBy: c.uid, createdAt: at, updatedAt: at };
  await c.ctx.store.commit([{ type: 'set', path: `opportunities/${id}`, data: o }, await audit(c, 'opportunity.created', 'opportunity', id, { type: b.type })]);
  c.setStatus(201);
  return { opportunity: { id, ...o } };
});
route('PATCH', '/admin/opportunities/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  const b = oppBody.partial().extend({ status: z.enum(['active', 'archived']).optional() }).parse(c.body);
  const o = await c.ctx.store.get(`opportunities/${id}`);
  if (!o) throw notFound();
  const patch = { ...nulls(b), updatedAt: c.now.toISOString() };
  await c.ctx.store.commit([{ type: 'update', path: `opportunities/${id}`, data: patch }, await audit(c, 'opportunity.edited', 'opportunity', id)]);
  return { opportunity: { id, ...o, ...patch } };
});
route('DELETE', '/admin/opportunities/:id', 'knowledge:manage', async (c) => {
  const id = c.params[0];
  if (!(await c.ctx.store.get(`opportunities/${id}`))) throw notFound();
  await c.ctx.store.commit([{ type: 'delete', path: `opportunities/${id}` }, await audit(c, 'opportunity.deleted', 'opportunity', id)]);
  return { ok: true };
});

/* ---------------- AI conversation history: kept with the account, back on every device ---------------- */
const MAX_HISTORY = 200;
route('GET', '/ai/history', 'self:read', async (c) => ({
  messages: (await list(c, 'aiMessages')).sort(byAsc((x: Data) => `${x.createdAt}${x.seq ?? ''}`)).slice(-MAX_HISTORY)
    .map(({ id, role, text, hadPhoto, createdAt }) => ({ id, role, text, hadPhoto: !!hadPhoto, createdAt })),
}));
route('POST', '/ai/history', 'self:write', async (c) => {
  const { messages } = z.object({ messages: z.array(z.object({
    role: z.enum(['user', 'assistant']), text: z.string().max(20_000).default(''), hadPhoto: z.boolean().default(false),
  })).min(1).max(4) }).parse(c.body);
  const at = c.now.toISOString();
  const writes: Write[] = messages.map((m, i) => ({ type: 'set', path: `${sub(c.uid, 'aiMessages')}/${c.ctx.store.newId(sub(c.uid, 'aiMessages'))}`, data: { ...m, seq: i, createdAt: at } }));
  // Keep the history to a reasonable size: the oldest messages go first.
  const all = (await list(c, 'aiMessages')).sort(byAsc((x: Data) => `${x.createdAt}${x.seq ?? ''}`));
  const extra = all.length + messages.length - MAX_HISTORY;
  if (extra > 0) for (const old of all.slice(0, extra)) writes.push({ type: 'delete', path: `${sub(c.uid, 'aiMessages')}/${old.id}` });
  await c.ctx.store.commit(writes);
  return { ok: true };
});
route('DELETE', '/ai/history', 'self:write', async (c) => {
  const all = await list(c, 'aiMessages');
  for (let i = 0; i < all.length; i += 400) await c.ctx.store.commit(all.slice(i, i + 400).map((m): Write => ({ type: 'delete', path: `${sub(c.uid, 'aiMessages')}/${m.id}` })));
  return { ok: true };
});
