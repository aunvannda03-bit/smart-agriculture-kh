// Firebase-mode scenarios, run twice: against an in-memory store (cloud.test.ts, every test run) and against
// the Firestore emulator with the real security rules (src/__rules__/rules.test.ts, in CI). The second run
// proves the rules allow everything the app legitimately does.
import { expect } from 'vitest';
import { describe, it } from 'vitest';
import { handle, type CloudUser, type Ctx } from '../lib/cloud/backend';
import type { Data, Store } from '../lib/cloud/store';
import { DEFAULT_AGRI_STATS } from '../data/agriStats';

export const OWNER = 'aunvannda06@gmail.com';
export interface Env {
  /** Store seen by `user` (in the emulator: a client signed in as that user, under the security rules). */
  storeFor(user: CloudUser | null): Store;
  /** Privileged access for test setup and checks (rules bypassed). */
  read(path: string): Promise<Data | null>;
  update(path: string, data: Data): Promise<void>;
  paths?(): Promise<string[]>;
  now(): Date;
  advance(ms: number): void;
}

export const person = (uid: string, email = `${uid}@gmail.com`): CloudUser => ({ uid, email, emailVerified: true, phone: null, displayName: `Name ${uid}` });

export function scenarios(env: Env) {
  function as(user: CloudUser | null, fetchImpl?: typeof fetch) {
    const ctx: Ctx = { store: env.storeFor(user), user, ownerEmail: OWNER, now: () => env.now(), fetch: fetchImpl };
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await handle(ctx, method, path, body);
      if (r.status === 500) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
      return { status: r.status, body: r.body as any, headers: r.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
    };
    return {
      call,
      get: (p: string) => call('GET', p), post: (p: string, b?: unknown) => call('POST', p, b ?? {}),
      patch: (p: string, b: unknown) => call('PATCH', p, b), put: (p: string, b?: unknown) => call('PUT', p, b ?? {}), del: (p: string, b?: unknown) => call('DELETE', p, b ?? {}),
    };
  }
  async function farmer(uid: string, province = 'KCH') {
    const c = as(person(uid));
    expect((await c.post('/auth/firebase')).body).toMatchObject({ isNewUser: true, needsOnboarding: true });
    const r = await c.post('/me/onboarding', { displayName: `Farmer ${uid}`, lang: 'km', provinceCode: province, acceptTerms: true, aiPersonalization: false });
    expect(r.status).toBe(200);
    return c;
  }
  const setRole = (uid: string, role: string) => env.update(`users/${uid}`, { role });

  describe('Firebase mode: accounts', () => {
    it('creates the account on first Google sign-in and onboards it', async () => {
      const c = await farmer('f1');
      const me = (await c.get('/me')).body;
      expect(me.user).toMatchObject({ id: 'f1', email: 'f1@gmail.com', displayName: 'Farmer f1', role: 'farmer' });
      expect(me.profile.provinceCode).toBe('KCH');
      expect(me.consents.terms_privacy.granted).toBe(true);
      expect(me.permissions).toEqual(['self:read', 'self:write']);
      expect((await c.post('/auth/firebase')).body).toMatchObject({ isNewUser: false, needsOnboarding: false });
    });

    it('makes only the owner’s verified Google address super admin', async () => {
      await as(person('o1', OWNER)).post('/auth/firebase');
      expect((await env.read('users/o1'))!.role).toBe('super_admin');
      await as({ ...person('o2', OWNER), emailVerified: false }).post('/auth/firebase');
      expect((await env.read('users/o2'))!.role).toBe('farmer');
    });

    it('requires sign-in and refuses suspended accounts', async () => {
      expect((await as(null).get('/me')).status).toBe(401);
      await farmer('f1');
      await env.update('users/f1', { status: 'suspended' });
      expect((await as(person('f1')).get('/me')).body.error).toBe('account_suspended');
      expect((await as(person('f1')).post('/auth/firebase')).status).toBe(403);
    });

    it('keeps location only with consent and erases it when consent is withdrawn', async () => {
      const c = await farmer('f1');
      const withGps = { provinceCode: 'KCH', latitude: 12.2, longitude: 104.6 };
      expect((await c.put('/me/profile', withGps)).body.error).toBe('location_consent_required');
      await c.post('/me/consents', { type: 'location', granted: true });
      expect((await c.put('/me/profile', withGps)).body.profile.latitude).toBe(12.2);
      await c.post('/me/consents', { type: 'location', granted: false });
      expect((await c.get('/me')).body.profile.latitude).toBeNull();
      expect((await c.post('/me/consents', { type: 'terms_privacy', granted: false })).body.error).toBe('terms_required');
    });

    it('exports and then deletes everything the farmer owns', async () => {
      const c = await farmer('f1');
      await c.post('/me/tasks', { title: 'Water the rice' });
      const exp = await c.get('/me/export');
      expect(exp.body.tasks).toHaveLength(1);
      expect(exp.headers?.['Content-Disposition']).toContain('smart-agriculture-data-');
      expect((await c.del('/me', { confirm: 'someone@else.com' })).body.error).toBe('confirmation_mismatch');
      expect((await c.del('/me', { confirm: 'F1@gmail.com' })).status).toBe(200);
      if (env.paths) expect((await env.paths()).filter((k) => k.includes('f1'))).toEqual([]);
      else expect(await env.read('users/f1')).toBeNull();
    });
  });

  describe('Firebase mode: farm records', () => {
    it('repeats a completed weekly task once, and only the newest copy repeats', async () => {
      const c = await farmer('f1');
      const t = (await c.post('/me/tasks', { title: 'Spray', dueDate: '2026-12-08', recurrence: 'weekly' })).body.task;
      expect((await c.post('/me/tasks', { title: 'x', recurrence: 'daily' })).body.error).toBe('validation_error');
      const r = (await c.patch(`/me/tasks/${t.id}`, { done: true })).body;
      expect(r.next).toMatchObject({ dueDate: '2026-12-15', recurrence: 'weekly', done: false });
      expect(r.task.recurrence).toBe('none');
      expect((await c.get('/me/tasks?from=2026-12-10')).body.tasks.map((x: { dueDate: string }) => x.dueDate)).toEqual(['2026-12-15']);
    });

    it('keeps tasks private to their owner', async () => {
      const a = await farmer('f1');
      const b = await farmer('f2');
      const t = (await a.post('/me/tasks', { title: 'Mine' })).body.task;
      expect((await b.patch(`/me/tasks/${t.id}`, { done: true })).status).toBe(404);
      expect((await b.get('/me/tasks')).body.tasks).toEqual([]);
    });

    it('updates the head count with births, deaths and sales, and reverses it on delete', async () => {
      const c = await farmer('f1');
      const g = (await c.post('/me/animal-groups', { species: 'chicken', name: 'Hens', headCount: 10 })).body.group;
      expect((await c.post(`/me/animal-groups/${g.id}/events`, { type: 'birth', eventDate: '2026-12-01', count: 5 })).body.group.headCount).toBe(15);
      const death = (await c.post(`/me/animal-groups/${g.id}/events`, { type: 'mortality', eventDate: '2026-12-02', count: 3 })).body;
      expect(death.group.headCount).toBe(12);
      expect((await c.post(`/me/animal-groups/${g.id}/events`, { type: 'sale', eventDate: '2026-12-03', count: 50 })).body.error).toBe('count_exceeds_group');
      expect((await c.post(`/me/animal-groups/${g.id}/events`, { type: 'sale', eventDate: '2026-12-03' })).body.error).toBe('count_required');
      await c.del(`/me/animal-events/${death.event.id}`);
      expect((await c.get('/me/animal-groups')).body.groups[0].headCount).toBe(15);
    });

    it('totals money per currency without converting, and exports safe CSV', async () => {
      const c = await farmer('f1');
      const cycle = (await c.post('/me/crop-cycles', { crop: 'rice' })).body.cycle;
      await c.post('/me/transactions', { kind: 'expense', category: 'seed', amount: 120000, currency: 'KHR', occurredOn: '2026-11-01', cropCycleId: cycle.id });
      await c.post('/me/transactions', { kind: 'income', category: 'harvest_sale', amount: 900000, currency: 'KHR', occurredOn: '2026-12-01', cropCycleId: cycle.id });
      await c.post('/me/transactions', { kind: 'income', category: 'harvest_sale', amount: 12.35, currency: 'USD', occurredOn: '2026-12-02', note: '=SUM(A1)' });
      expect((await c.post('/me/transactions', { kind: 'income', category: 'seed', amount: 1, currency: 'KHR', occurredOn: '2026-12-02' })).body.error).toBe('validation_error');
      expect((await c.post('/me/transactions', { kind: 'expense', category: 'seed', amount: 1, currency: 'KHR', occurredOn: '2026-12-02', cropCycleId: 'nope' })).body.error).toBe('invalid_reference');
      const s = (await c.get('/me/finance/summary')).body;
      expect(s.totals).toEqual({ KHR: { income: 900000, expense: 120000, profit: 780000 }, USD: { income: 12.35, expense: 0, profit: 12.35 } });
      expect(s.byCycle).toHaveLength(2);
      expect((await c.get('/me/transactions?from=2026-12-01')).body.transactions.map((t: { amount: number }) => t.amount)).toEqual([12.35, 900000]);
      const csv = (await c.get('/me/finance/export.csv')).body as string;
      expect(csv.startsWith('﻿date,type')).toBe(true);
      expect(csv).toContain("'=SUM(A1)");
      expect(csv).toContain('rice');
    });

    it('estimates irrigation volume only from a known pump flow, and interprets soil tests', async () => {
      const c = await farmer('f1');
      const pump = (await c.post('/me/irrigation-equipment', { type: 'pump', name: 'Pump', flowM3PerHour: 12.5 })).body.equipment;
      expect((await c.post('/me/irrigation-logs', { irrigatedOn: '2026-12-07', equipmentId: pump.id, hours: 2 })).body.log).toMatchObject({ volumeM3: 25, volumeEstimated: true });
      expect((await c.post('/me/irrigation-logs', { irrigatedOn: '2026-12-07', hours: 2 })).body.log).toMatchObject({ volumeM3: null, volumeEstimated: false });
      expect((await c.get('/me/irrigation-logs')).body.last30Days).toEqual({ volumeM3: 25, hours: 4, count: 2 });
      const t = (await c.post('/me/soil-tests', { sampledOn: '2026-12-01', ph: 5.2, ecDsM: 1, ecMethod: '1:5' })).body.test;
      expect(t.interpretation).toEqual({ phClass: 'strongly_acid', lowNutrientAvailability: true, ecClass: null, ecNotClassified: true });
    });

    it('gets weather for the province from Open-Meteo, with field advice', async () => {
      const c = await farmer('f1', 'KCH');
      let url = '';
      const hours = Array.from({ length: 48 }, (_, i) => `2026-12-08T${String(i % 24).padStart(2, '0')}:00`);
      const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
      const fake = (async (u: string) => {
        url = u;
        return new Response(JSON.stringify({
          timezone: 'Asia/Phnom_Penh',
          current: { time: '2026-12-08T10:00', temperature_2m: 31, wind_speed_10m: 20 },
          hourly: { time: hours, temperature_2m: hours.map(() => 30), precipitation_probability: hours.map(() => 10), precipitation: hours.map(() => 0) },
          daily: { time: days, temperature_2m_max: days.map(() => 33), temperature_2m_min: days.map(() => 24), precipitation_sum: days.map(() => 0), precipitation_probability_max: days.map(() => 5), weather_code: days.map(() => 1), wind_speed_10m_max: days.map(() => 10) },
        }));
      }) as unknown as typeof fetch;
      const w = (await as(person('f1'), fake).get('/me/weather')).body;
      expect(url).toContain('latitude=12.250');
      expect(w.location).toEqual({ basis: 'province', provinceCode: 'KCH', lat: null, lng: null });
      expect(w.advice).toEqual(['wind_no_spray', 'dry_spell']);
      const down = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
      expect((await as(person('f1'), down).get('/me/weather')).body.error).toBe('weather_unavailable');
      expect(c).toBeTruthy();
    });
  });

  describe('Firebase mode: shared hub', () => {
    it('publishes a library document as soon as an admin adds it', async () => {
      await farmer('a1'); const reader = await farmer('f1');
      await setRole('a1', 'admin');
      const a1 = as(person('a1'));
      const body = { publishedOn: '2026-01-15', titleKm: 'ការដាំស្រូវ', category: 'crops', bodyKm: 'អត្ថបទវែងគ្រប់គ្រាន់សម្រាប់ការធ្វើតេស្ត។ '.repeat(2), publisher: 'MAFF' };
      expect((await reader.post('/admin/library', body)).status).toBe(403);
      const d = (await a1.post('/admin/library', body)).body.document;
      expect(d).toMatchObject({ status: 'approved', createdBy: 'a1', reviewedBy: 'a1' });
      expect((await reader.get('/library')).body.documents.map((x: { id: string }) => x.id)).toEqual([d.id]);
      await reader.put(`/library/${d.id}/bookmark`);
      expect((await reader.get('/library/bookmarks')).body.documents).toHaveLength(1);
      expect((await reader.get('/library?q=nothing')).body.documents).toHaveLength(0);
    });

    it('routes a farmer case to the verified officer of the province, and back', async () => {
      await farmer('a1'); await farmer('a2'); await farmer('off', 'PP');
      await setRole('a1', 'admin'); await setRole('a2', 'admin'); await setRole('off', 'officer');
      const f = await farmer('f1', 'KCH');
      const entry = { name: 'Dara', title: 'Extension officer', organization: 'PDAFF Kampong Chhnang', provinceCode: 'KCH', verificationSource: 'PDAFF staff list 2026', accountPhone: 'off@gmail.com' };
      const o = (await as(person('a1')).post('/admin/officers', entry)).body.officer;
      expect(o.userId).toBe('off');
      expect((await f.get('/officers')).body.officers).toEqual([]);
      expect((await as(person('a1')).post(`/admin/officers/${o.id}/verify`)).body.error).toBe('verifier_must_differ');
      await as(person('a2')).post(`/admin/officers/${o.id}/verify`);
      expect((await env.read('users/off'))!.officerProvinces).toEqual(['KCH']);
      expect((await f.get('/officers?province=KCH')).body.officers[0]).not.toHaveProperty('verificationSource');

      const k = (await f.post('/cases', { type: 'mass_deaths', title: 'Chickens dying', description: 'Ten hens died overnight in the coop.' })).body.case;
      expect(k).toMatchObject({ provinceCode: 'KCH', urgent: true, status: 'open' });
      expect(k).not.toHaveProperty('farmerPhone');
      const officer = as(person('off'));
      expect((await officer.get('/me/notifications')).body.unread).toBe(1);
      expect((await officer.get('/officer/cases')).body.cases.map((x: { id: string }) => x.id)).toEqual([k.id]);
      expect((await officer.get(`/cases/${k.id}`)).body).toMatchObject({ viewerRole: 'officer', farmer: { name: 'Farmer f1' } });
      await officer.post(`/cases/${k.id}/messages`, { body: 'I will visit tomorrow.' });
      expect((await f.get(`/cases/${k.id}`)).body.case.status).toBe('in_progress');
      expect((await f.get('/me/notifications')).body.notifications[0].titleKey).toBe('notif.caseReply');
      const stranger = await farmer('f2');
      expect((await stranger.get(`/cases/${k.id}`)).status).toBe(404);
      expect((await f.patch(`/cases/${k.id}/status`, { status: 'resolved' })).status).toBe(403);
      expect((await f.patch(`/cases/${k.id}/status`, { status: 'closed' })).body.case.status).toBe('closed');
      expect((await f.post(`/cases/${k.id}/messages`, { body: 'hello' })).body.error).toBe('case_closed');
    });

    it('moderates listings, hides them after three reports, and keeps the seller’s phone private unless shown', async () => {
      await farmer('m1'); await setRole('m1', 'moderator');
      const seller = await farmer('s1');
      const l = (await seller.post('/market/listings', { title: 'Jasmine rice', quantity: 500, unit: 'kg', price: 1.2, currency: 'USD' })).body.listing;
      expect(l).toMatchObject({ status: 'pending', provinceCode: 'KCH', price: 1.2 });
      const buyers = [await farmer('b1'), await farmer('b2'), await farmer('b3')];
      expect((await buyers[0].get('/market/listings')).body.listings).toEqual([]);
      const mod = as(person('m1'));
      expect((await mod.post(`/admin/market/listings/${l.id}/moderate`, { decision: 'reject' })).body.error).toBe('note_required');
      await mod.post(`/admin/market/listings/${l.id}/moderate`, { decision: 'approve' });
      const seen = (await buyers[0].get('/market/listings')).body.listings[0];
      expect(seen).toMatchObject({ title: 'Jasmine rice', sellerName: 'Farmer s1', sellerPhone: null, mine: false });
      expect((await seller.post(`/market/listings/${l.id}/report`, { reason: 'fraud' })).body.error).toBe('cannot_report_own');
      for (const b of buyers) await b.post(`/market/listings/${l.id}/report`, { reason: 'fraud' });
      expect((await buyers[0].post(`/market/listings/${l.id}/report`, { reason: 'fraud' })).status).toBe(404);
      expect((await buyers[0].get('/market/listings')).body.listings).toEqual([]);
      expect((await mod.get('/admin/market/listings')).body.listings[0].reports).toHaveLength(3);
      expect((await seller.get('/me/notifications')).body.notifications[0].titleKey).toBe('notif.listingApproved');
    });

    it('limits listings per day', async () => {
      const s = await farmer('s1');
      for (let i = 0; i < 5; i++) expect((await s.post('/market/listings', { title: `Lot ${i}`, quantity: 1, unit: 'kg' })).status).toBe(201);
      expect((await s.post('/market/listings', { title: 'Lot 6', quantity: 1, unit: 'kg' })).body.error).toBe('listing_daily_limit');
      env.advance(25 * 3600_000);
      expect((await s.post('/market/listings', { title: 'Lot 7', quantity: 1, unit: 'kg' })).status).toBe(201);
    });

    it('shows the latest price per product and market, always with its source', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const p = { product: 'paddy', productKm: 'ស្រូវ', market: 'Battambang', unit: 'kg', currency: 'KHR', source: 'MAFF AMIS', sourceKind: 'official' };
      await a.post('/admin/market/prices', { ...p, price: 1100, observedOn: '2026-12-01' });
      await a.post('/admin/market/prices', { ...p, price: 1150, observedOn: '2026-12-07' });
      const prices = (await a.get('/market/prices')).body.prices;
      expect(prices).toHaveLength(1);
      expect(prices[0]).toMatchObject({ price: 1150, source: 'MAFF AMIS', observedOn: '2026-12-07' });
    });

    it('lets admins change roles only below their own, never their own', async () => {
      await farmer('a1'); await farmer('a2'); await farmer('f1');
      await setRole('a1', 'admin'); await setRole('a2', 'admin');
      const a = as(person('a1'));
      expect((await a.patch('/admin/users/f1/role', { role: 'officer' })).body).toEqual({ id: 'f1', role: 'officer' });
      expect((await a.patch('/admin/users/f1/role', { role: 'admin' })).status).toBe(403);
      expect((await a.patch('/admin/users/a2/role', { role: 'farmer' })).status).toBe(403);
      expect((await a.patch('/admin/users/a1/role', { role: 'super_admin' })).status).toBe(403);
      const list = (await a.get('/admin/users')).body;
      expect(list.total).toBe(3);
      expect(list.users.find((u: { id: string }) => u.id === 'f1').email).toBe('f1***@gmail.com');
      expect((await as(person('f1')).get('/admin/users')).status).toBe(403);
    });
  });

  describe('Firebase mode: AI consultant', () => {
    it('shares the farm profile with the AI only when the farmer agreed', async () => {
      const c = await farmer('f1');
      await c.post('/me/crop-cycles', { crop: 'rice', variety: 'Phka Rumduol', plantedOn: '2026-11-01' });
      expect((await c.post('/ai/start')).body.context).toBeNull(); // onboarding said no
      env.advance(60_000);
      await c.post('/me/consents', { type: 'ai_personalization', granted: true });
      const r = (await c.post('/ai/start')).body;
      expect(r.context).toMatchObject({ provinceCode: 'KCH', crops: [{ crop: 'rice', variety: 'Phka Rumduol', status: 'growing' }] });
      expect(r.models[0]).toBe('gemini-3.5-flash');
      expect(r.remaining).toBe(18);
    });

    it('stops at the daily limit and starts again the next Cambodian day', async () => {
      const c = await farmer('f1');
      await as(person('o1', OWNER)).post('/auth/firebase');
      expect((await c.put('/admin/ai-config', { model: 'gemini-x', dailyLimit: 2 })).status).toBe(403);
      expect((await as(person('o1', OWNER)).put('/admin/ai-config', { model: 'gemini-2.5-flash', dailyLimit: 2 })).status).toBe(200);
      expect((await c.post('/ai/start')).body.models[0]).toBe('gemini-2.5-flash');
      await c.post('/ai/start');
      expect((await c.post('/ai/start')).body.error).toBe('ai_daily_limit');
      expect((await c.get('/ai/status')).body).toMatchObject({ dailyLimit: 2, used: 2, remaining: 0 });
      env.advance(24 * 3600_000);
      expect((await c.post('/ai/start')).status).toBe(200);
    });
  });


  describe('Firebase mode: admin edit and delete', () => {
    async function admins() {
      await farmer('a1'); await farmer('a2'); await setRole('a1', 'admin'); await setRole('a2', 'admin');
      return [as(person('a1')), as(person('a2'))] as const;
    }
    const docBody = { publishedOn: '2026-01-15', titleKm: 'ការដាំស្រូវ', category: 'crops', bodyKm: 'អត្ថបទវែងគ្រប់គ្រាន់សម្រាប់ការធ្វើតេស្ត។ '.repeat(2), publisher: 'MAFF' };

    it('keeps an edited library document published, and deletes it', async () => {
      const [a1, a2] = await admins();
      const reader = await farmer('f1');
      const d = (await a1.post('/admin/library', docBody)).body.document;
      const e = (await a2.patch(`/admin/library/${d.id}`, { titleKm: 'ការដាំស្រូវ (កែ)' })).body.document;
      expect(e).toMatchObject({ status: 'approved', createdBy: 'a1', reviewedBy: 'a2', titleKm: 'ការដាំស្រូវ (កែ)' });
      expect((await reader.get('/library')).body.documents.map((x: { titleKm: string }) => x.titleKm)).toEqual(['ការដាំស្រូវ (កែ)']);
      // Archived: out of the library (approving applies only to drafts).
      await a1.post(`/admin/library/${d.id}/archive`);
      expect((await reader.get('/library')).body.documents).toEqual([]);
      expect((await a1.post(`/admin/library/${d.id}/approve`)).status).toBe(409);
      expect((await reader.patch(`/admin/library/${d.id}`, { titleKm: 'hack' })).status).toBe(403);
      expect((await reader.del(`/admin/library/${d.id}`)).status).toBe(403);
      expect((await a1.del(`/admin/library/${d.id}`)).status).toBe(200);
      expect((await reader.get(`/library/${d.id}`)).status).toBe(404);
    });

    it('re-verifies an edited officer and updates the provinces they answer for', async () => {
      const [a1, a2] = await admins();
      await farmer('off', 'PP'); await setRole('off', 'officer');
      const o = (await a1.post('/admin/officers', { name: 'Dara', title: 'Extension officer', organization: 'PDAFF', provinceCode: 'KCH', verificationSource: 'PDAFF staff list 2026', accountPhone: 'off@gmail.com' })).body.officer;
      await a2.post(`/admin/officers/${o.id}/verify`);
      expect((await env.read('users/off'))!.officerProvinces).toEqual(['KCH']);
      const e = (await a2.patch(`/admin/officers/${o.id}`, { provinceCode: 'TKO', phone: '012 345 678' })).body.officer;
      expect(e).toMatchObject({ status: 'pending', provinceCode: 'TKO', userId: 'off', createdBy: 'a2' });
      expect((await env.read('users/off'))!.officerProvinces).toEqual([]);
      expect((await a2.post(`/admin/officers/${o.id}/verify`)).body.error).toBe('verifier_must_differ');
      await a1.post(`/admin/officers/${o.id}/verify`);
      expect((await env.read('users/off'))!.officerProvinces).toEqual(['TKO']);
      await a1.del(`/admin/officers/${o.id}`);
      expect((await env.read('users/off'))!.officerProvinces).toEqual([]);
      expect((await a1.get('/admin/officers')).body.officers).toEqual([]);
    });

    it('edits and deletes market prices', async () => {
      const [a1] = await admins();
      const p = (await a1.post('/admin/market/prices', { product: 'paddy', productKm: 'ស្រូវ', market: 'Battambang', unit: 'kg', currency: 'KHR', price: 1100, observedOn: '2026-12-01', source: 'MAFF AMIS', sourceKind: 'official' })).body.price;
      expect((await a1.patch(`/admin/market/prices/${p.id}`, { price: 1180, currency: 'KHR' })).body.price.price).toBe(1180);
      expect((await a1.get('/admin/market/prices')).body.prices[0]).toMatchObject({ price: 1180, source: 'MAFF AMIS' });
      expect((await a1.get('/market/prices')).body.prices[0].price).toBe(1180);
      expect((await (await farmer('f1')).del(`/admin/market/prices/${p.id}`)).status).toBe(403);
      await a1.del(`/admin/market/prices/${p.id}`);
      expect((await a1.get('/market/prices')).body.prices).toEqual([]);
    });
  });


  describe('Firebase mode: guests (no account)', () => {
    it('lets a guest use everything, then link Gmail and keep the same data', async () => {
      const guestUser: CloudUser = { uid: 'g1', email: null, emailVerified: false, phone: null, displayName: null };
      const g = as(guestUser);
      expect((await g.post('/auth/firebase')).body).toMatchObject({ isNewUser: true, needsOnboarding: true });
      await g.post('/me/onboarding', { displayName: 'Sokha', lang: 'km', provinceCode: 'TKO', acceptTerms: true, aiPersonalization: true });
      const task = (await g.post('/me/tasks', { title: 'Feed the fish' })).body.task;
      expect((await g.post('/ai/start')).status).toBe(200);
      expect((await g.post('/market/listings', { title: 'Morning glory', quantity: 20, unit: 'bunch' })).status).toBe(201);
      expect((await g.get('/me')).body.user).toMatchObject({ email: null, phone: null, role: 'farmer' });
      // Linking Google keeps the uid; the account gets the verified address and keeps its name.
      const linked = as({ uid: 'g1', email: 'sokha@gmail.com', emailVerified: true, phone: null, displayName: 'Sokha Google' });
      expect((await linked.post('/auth/firebase')).body).toMatchObject({ isNewUser: false, needsOnboarding: false });
      expect((await linked.get('/me')).body.user).toMatchObject({ email: 'sokha@gmail.com', displayName: 'Sokha' });
      expect((await linked.get('/me/tasks')).body.tasks.map((x: { id: string }) => x.id)).toEqual([task.id]);
    });

    it('lets a guest delete their account by typing លុប', async () => {
      const g = as({ uid: 'g2', email: null, emailVerified: false, phone: null, displayName: null });
      await g.post('/auth/firebase');
      expect((await g.del('/me', { confirm: 'yes' })).body.error).toBe('confirmation_mismatch');
      expect((await g.del('/me', { confirm: 'លុប' })).status).toBe(200);
      expect(await env.read('users/g2')).toBeNull();
    });
  });


  describe('Firebase mode: community and dashboard', () => {
    it('lets farmers post and reply, marks officer replies, and notifies the author', async () => {
      const a = await farmer('f1', 'TKO');
      const b = await farmer('f2');
      await farmer('off'); await setRole('off', 'officer');
      const p = (await a.post('/community/posts', { topic: 'crops', text: 'My rice leaves have brown spots. Has anyone seen this?' })).body.post;
      expect(p).toMatchObject({ topic: 'crops', provinceCode: 'TKO', authorName: 'Farmer f1', authorRole: 'farmer', status: 'active', mine: true });
      expect((await b.post('/community/posts', { topic: 'crops', text: 'hi' })).body.error).toBe('validation_error');
      await b.post(`/community/posts/${p.id}/comments`, { text: 'Same here after the rain.' });
      env.advance(60_000);
      await as(person('off')).post(`/community/posts/${p.id}/comments`, { text: 'Bring a sample to the district office.' });
      const d = (await b.get(`/community/posts/${p.id}`)).body;
      expect(d.post.commentCount).toBe(2);
      expect(d.comments.map((c: { authorRole: string }) => c.authorRole)).toEqual(['farmer', 'officer']);
      expect((await a.get('/me/notifications')).body.notifications[0].titleKey).toBe('notif.communityReply');
      expect((await b.get('/community/posts?topic=livestock')).body.posts).toEqual([]);
      expect((await b.get('/community/posts?topic=crops')).body.posts).toHaveLength(1);
      // Authors remove their own words; others can't.
      const mine = d.comments.find((c: { authorRole: string }) => c.authorRole === 'farmer');
      expect((await a.del(`/community/posts/${p.id}/comments/${mine.id}`)).status).toBe(403);
      expect((await b.del(`/community/posts/${p.id}/comments/${mine.id}`)).status).toBe(200);
      expect((await b.get(`/community/posts/${p.id}`)).body.post.commentCount).toBe(1);
      expect((await b.del(`/community/posts/${p.id}`)).status).toBe(403);
      expect((await a.del(`/community/posts/${p.id}`)).status).toBe(200);
      expect((await b.get('/community/posts')).body.posts).toEqual([]);
    });

    it('hides a post after three reports until a moderator restores it', async () => {
      const author = await farmer('f1');
      const p = (await author.post('/community/posts', { topic: 'market', text: 'Selling fertilizer cheap, call me!' })).body.post;
      const rs = [await farmer('r1'), await farmer('r2'), await farmer('r3')];
      expect((await author.post(`/community/posts/${p.id}/report`, { reason: 'spam' })).status).toBe(403);
      await rs[0].post(`/community/posts/${p.id}/report`, { reason: 'spam' });
      expect((await rs[0].post(`/community/posts/${p.id}/report`, { reason: 'spam' })).status).toBe(409);
      await rs[1].post(`/community/posts/${p.id}/report`, { reason: 'spam' });
      expect((await rs[2].post(`/community/posts/${p.id}/report`, { reason: 'abuse' })).body.hidden).toBe(true);
      expect((await rs[0].get('/community/posts')).body.posts).toEqual([]);
      expect((await rs[0].get(`/community/posts/${p.id}`)).status).toBe(404);
      expect((await author.get(`/community/posts/${p.id}`)).body.post.status).toBe('hidden');
      await farmer('m1'); await setRole('m1', 'moderator');
      const mod = as(person('m1'));
      expect((await mod.get('/admin/community')).body.posts[0].reports).toHaveLength(3);
      expect((await rs[0].get('/admin/community')).status).toBe(403);
      await mod.post(`/admin/community/${p.id}/moderate`, { decision: 'restore' });
      expect((await rs[0].get('/community/posts')).body.posts).toHaveLength(1);
    });

    it('shows admins what needs attention and the audit trail', async () => {
      await farmer('a1'); await farmer('a2'); await setRole('a1', 'admin'); await setRole('a2', 'admin');
      const f = await farmer('f1');
      await f.post('/cases', { type: 'mass_deaths', title: 'Pigs dying', description: 'Five pigs died since yesterday morning.' });
      const a = as(person('a1'));
      await a.post('/admin/officers', { name: 'Dara', title: 'Officer', organization: 'PDAFF', provinceCode: 'KCH', verificationSource: 'PDAFF staff list 2026' });
      const st = (await a.get('/admin/stats')).body;
      expect(st.users).toMatchObject({ total: 3, byRole: { admin: 2, farmer: 1 } });
      expect(st.cases).toMatchObject({ open: 1, urgent: 1 });
      expect(st.queues).toMatchObject({ officers: 1, documents: 0, listings: 0, posts: 0 });
      expect((await a.get('/admin/audit')).body.entries[0]).toMatchObject({ action: 'officer.created', actorName: 'Farmer a1' });
      expect((await f.get('/admin/stats')).status).toBe(403);
      expect((await f.get('/admin/audit')).status).toBe(403);
    });
  });


  describe('Firebase mode: cooperatives, alerts, officers', () => {
    const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    it('lets admins keep cooperatives and farmers find, join and follow them', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1', 'TKO');
      const k = (await a.post('/admin/coops', { name: 'Bati Organic Rice Cooperative', provinceCode: 'TKO', district: 'Bati', type: 'rice', memberCount: 120, products: ['Phka Rumduol rice', 'rice seed'], contactName: 'Sok Dara', contactPhone: '012 345 678', joinInfo: 'Own at least 0.5 ha of rice.', photo: PHOTO })).body.coop;
      expect((await f.post('/admin/coops', { name: 'Fake', provinceCode: 'TKO', type: 'rice', memberCount: 1 })).status).toBe(403);
      expect((await f.get('/coops?province=TKO&district=bati')).body.coops.map((x: { name: string }) => x.name)).toEqual(['Bati Organic Rice Cooperative']);
      expect((await f.get('/coops?province=PP')).body.coops).toEqual([]);
      expect((await f.get('/coops?q=seed')).body.coops).toHaveLength(1);
      const app = (await f.post(`/coops/${k.id}/apply`, { name: 'Farmer f1', phone: '097 111 2222', village: 'Trapeang', message: 'I grow 2 ha.' })).body.application;
      expect(app).toMatchObject({ status: 'pending', coopName: 'Bati Organic Rice Cooperative' });
      expect((await f.post(`/coops/${k.id}/apply`, { name: 'Farmer f1', phone: '097 111 2222' })).body.error).toBe('already_applied');
      expect((await f.get('/coops/mine')).body.applications[0].status).toBe('pending');
      expect((await a.get('/admin/coop-applications')).body.applications).toHaveLength(1);
      await a.post(`/admin/coop-applications/${app.id}/decide`, { decision: 'approve', note: 'Welcome! Meeting on Sunday.' });
      const d = (await f.get(`/coops/${k.id}`)).body;
      expect(d.application).toMatchObject({ status: 'approved', note: 'Welcome! Meeting on Sunday.' });
      expect(d.coop).toMatchObject({ memberCount: 121, photo: PHOTO, contactPhone: '012 345 678' });
      await a.post(`/admin/coops/${k.id}/news`, { title: 'Seed distribution', body: 'Collect seed at the office on Friday.' });
      expect((await f.get(`/coops/${k.id}`)).body.news[0].title).toBe('Seed distribution');
      expect((await f.get('/me/notifications')).body.notifications.map((x: { titleKey: string }) => x.titleKey)).toEqual(expect.arrayContaining(['notif.coopApproved', 'notif.coopNews']));
      expect((await a.patch(`/admin/coops/${k.id}`, { memberCount: 130 })).body.coop.memberCount).toBe(130);
      await a.del(`/admin/coops/${k.id}`);
      expect((await f.get(`/coops/${k.id}`)).status).toBe(404);
    });

    it('lets a farmer withdraw a pending request', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const k = (await as(person('a1')).post('/admin/coops', { name: 'Kampot Pepper Group', provinceCode: 'KPT', type: 'cash_crops', memberCount: 40 })).body.coop;
      const f = await farmer('f1');
      const app = (await f.post(`/coops/${k.id}/apply`, { name: 'Farmer f1', phone: '097 111 2222' })).body.application;
      expect((await f.post(`/coops/applications/${app.id}/withdraw`)).status).toBe(200);
      expect((await f.get(`/coops/${k.id}`)).body.application).toBeNull();
      expect((await f.post(`/coops/${k.id}/apply`, { name: 'Farmer f1', phone: '097 111 2222' })).status).toBe(201);
    });

    it('shows staff alerts to farmers in the chosen provinces until they expire', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const tko = await farmer('f1', 'TKO');
      const pp = await farmer('f2', 'PP');
      await a.post('/admin/alerts', { title: 'Flood warning: Bassac river', body: 'Water levels rising; move animals to high ground.', kind: 'flood', severity: 'danger', provinces: ['TKO'], validUntil: '2026-12-20', source: 'MOWRAM' });
      await a.post('/admin/alerts', { title: 'Dry-season rice tip', body: 'Check seed quality before sowing.', kind: 'tip', severity: 'info' });
      expect((await tko.get('/alerts')).body.alerts.map((x: { kind: string }) => x.kind)).toEqual(['flood', 'tip']);
      expect((await pp.get('/alerts')).body.alerts.map((x: { kind: string }) => x.kind)).toEqual(['tip']);
      expect((await tko.post('/admin/alerts', { title: 'Fake', body: 'Fake alert text', kind: 'other' })).status).toBe(403);
      env.advance(20 * 86_400_000);
      expect((await tko.get('/alerts')).body.alerts.map((x: { kind: string }) => x.kind)).toEqual(['tip']);
    });

    it('keeps officer photo, communes and hours, and sends a question to the chosen officer\'s province', async () => {
      await farmer('a1'); await farmer('a2'); await setRole('a1', 'admin'); await setRole('a2', 'admin');
      await farmer('off', 'PP'); await setRole('off', 'officer');
      const o = (await as(person('a1')).post('/admin/officers', { name: 'Kim Sophea', title: 'Chief', organization: 'Bati District Office', provinceCode: 'TKO', district: 'Bati', communes: ['Trapeang Sab', 'Chambak'], workingHours: 'Mon–Fri 7:30–17:00', photo: PHOTO, verificationSource: 'PDAFF Takeo staff list', accountPhone: 'off@gmail.com' })).body.officer;
      await as(person('a2')).post(`/admin/officers/${o.id}/verify`);
      const f = await farmer('f1', 'KCH');
      const listed = (await f.get('/officers?province=TKO&district=chambak')).body.officers[0];
      expect(listed).toMatchObject({ name: 'Kim Sophea', photo: PHOTO, communes: ['Trapeang Sab', 'Chambak'], workingHours: 'Mon–Fri 7:30–17:00', canReceiveCases: true });
      expect(listed).not.toHaveProperty('verificationSource');
      const k = (await f.post('/cases', { type: 'crop_problem', title: 'Brown spots', description: 'Brown spots on rice leaves since Monday.', officerId: o.id })).body.case;
      expect(k).toMatchObject({ provinceCode: 'TKO', officerId: o.id });
      expect((await as(person('off')).get(`/cases/${k.id}`)).body.viewerRole).toBe('officer');
    });

    it('links a library document to its PDF', async () => {
      await farmer('a1'); await farmer('a2'); await setRole('a1', 'admin'); await setRole('a2', 'admin');
      const d = (await as(person('a1')).post('/admin/library', { publishedOn: '2026-01-15', titleKm: 'ការដាំស្រូវ', category: 'crops', bodyKm: 'អត្ថបទវែងគ្រប់គ្រាន់សម្រាប់ការធ្វើតេស្ត។ '.repeat(2), publisher: 'MAFF', pdfUrl: 'https://drive.google.com/file/d/abc/view' })).body.document;
      expect((await as(person('a1')).post('/admin/library', { publishedOn: '2026-01-15', titleKm: 'x x x', category: 'crops', bodyKm: 'អត្ថបទវែងគ្រប់គ្រាន់សម្រាប់ការធ្វើតេស្ត។', publisher: 'MAFF', pdfUrl: 'javascript:alert(1)' })).body.error).toBe('validation_error');
      await as(person('a1')).post(`/admin/library/${d.id}/submit`);
      await as(person('a2')).post(`/admin/library/${d.id}/approve`);
      expect((await (await farmer('f1')).get(`/library/${d.id}`)).body.document.pdfUrl).toBe('https://drive.google.com/file/d/abc/view');
    });
  });


  describe('Firebase mode: knowledge, opportunities, AI history', () => {
    const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    it('lets admins write knowledge by topic and farmers (also guests) read it', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const guest = as({ uid: 'g1', email: null, emailVerified: false, phone: null, displayName: null });
      await guest.post('/auth/firebase');
      const body = { sector: 'cultivation', item: 'rice', topic: 'variety', bodyKm: 'ជ្រើសពូជស្រូវផ្ការំដួល សម្រាប់រដូវវស្សា។', images: [PHOTO], pdfUrl: 'https://drive.google.com/file/d/x/view', source: 'CARDI' };
      expect((await guest.put('/admin/knowledge', body)).status).toBe(403);
      const art = (await a.put('/admin/knowledge', body)).body.article;
      expect(art.id).toBe('cultivation__rice__variety');
      await a.put('/admin/knowledge', { ...body, topic: 'water', bodyKm: 'រក្សាទឹក ៥ ស.ម ក្នុងស្រែ។' });
      expect((await guest.get('/knowledge?sector=cultivation')).body.articles.map((x: { topic: string }) => x.topic).sort()).toEqual(['variety', 'water']);
      expect((await guest.get('/knowledge?sector=cultivation')).body.articles[0]).not.toHaveProperty('bodyKm');
      const full = (await guest.get('/knowledge?sector=cultivation&item=rice')).body.articles.find((x: { topic: string }) => x.topic === 'variety');
      expect(full).toMatchObject({ images: [PHOTO], source: 'CARDI' });
      expect((await a.put('/admin/knowledge', { ...body, bodyKm: 'កែថ្មី៖ ពូជផ្ការំដួល។' })).body.article.bodyKm).toBe('កែថ្មី៖ ពូជផ្ការំដួល។');
      await a.del('/admin/knowledge/cultivation__rice__water');
      expect((await guest.get('/knowledge?sector=cultivation&item=rice')).body.articles).toHaveLength(1);
    });

    it('takes disaster reports, lets admins verify and publish them to the map and the warnings', async () => {
      const f = await farmer('f1', 'KCH');
      const other = await farmer('f2', 'KCH');
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const body = { type: 'flood', severity: 'high', provinceCode: 'KCH', district: 'Rolea Bier', lat: 12.25, lng: 104.66, description: 'River over the banks, rice fields under water', photos: [] };
      expect((await f.post('/disasters', { ...body, type: 'earthquake' })).status).toBe(400);
      const r = (await f.post('/disasters', body)).body.report;
      expect(r).toMatchObject({ status: 'pending', published: false, mine: true });
      // Not on the map yet, and other farmers cannot open it.
      expect((await other.get('/disasters')).body.reports).toHaveLength(0);
      expect((await other.get(`/disasters/${r.id}`)).status).toBe(404);
      expect((await f.get('/disasters/mine')).body.reports).toHaveLength(1);
      // Farmers cannot review.
      expect((await f.patch(`/admin/disasters/${r.id}`, { status: 'verified', publish: true })).status).toBe(403);
      expect((await a.get('/admin/disasters?status=pending')).body.reports).toHaveLength(1);
      // "Being checked" cannot be published.
      expect((await a.patch(`/admin/disasters/${r.id}`, { status: 'reviewing', publish: true })).body.published).toBe(false);
      expect((await f.del(`/disasters/${r.id}`)).status).toBe(409);
      expect((await a.patch(`/admin/disasters/${r.id}`, { status: 'verified', publish: true, note: 'Checked with the district office' })).body.published).toBe(true);
      const seen = (await other.get('/disasters')).body.reports;
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ type: 'flood', status: 'verified', reporterName: null, mine: false });
      expect(seen[0]).not.toHaveProperty('reporterId');
      const alerts = (await other.get('/alerts')).body.alerts;
      expect(alerts.some((x: { kind: string; provinces: string[] }) => x.kind === 'flood' && x.provinces.includes('KCH'))).toBe(true);
      const notes = (await f.get('/me/notifications')).body.notifications;
      expect(notes[0]).toMatchObject({ titleKey: 'notif.disasterStatus', link: `/disasters/${r.id}` });
      // Unpublishing takes it off the map and archives the warning.
      await a.patch(`/admin/disasters/${r.id}`, { status: 'unconfirmed' });
      expect((await other.get('/disasters')).body.reports).toHaveLength(0);
      expect((await other.get('/alerts')).body.alerts.some((x: { kind: string }) => x.kind === 'flood')).toBe(false);
    });

    it('lets admins send a notice to everyone for a set time', async () => {
      const f = await farmer('f1', 'KCH');
      const far = await farmer('f3', 'RTK');
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const until = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      expect((await f.post('/admin/alerts', { title: 'Notice', body: 'Office closed Monday', kind: 'announcement', provinces: [], validUntil: until })).status).toBe(403);
      expect((await a.post('/admin/alerts', { title: 'Notice', body: 'Office closed Monday', kind: 'announcement', provinces: [], validUntil: until })).status).toBe(201);
      for (const who of [f, far]) expect((await who.get('/alerts')).body.alerts.map((x: { kind: string }) => x.kind)).toContain('announcement');
    });

    it('accepts typed "other" values: cooperative type, officer expertise, library category', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const k = (await a.post('/admin/coops', { name: 'Durian Growers', provinceCode: 'KPT', type: 'other', typeOther: 'ធូរេន', memberCount: 12 })).body.coop;
      expect(k).toMatchObject({ type: 'other', typeOther: 'ធូរេន' });
      const f = await farmer('f1');
      expect((await f.get('/coops?q=ធូរេន')).body.coops.map((x: { id: string }) => x.id)).toEqual([k.id]);
      expect((await a.post('/admin/coops', { name: 'Mango Group', provinceCode: 'KPT', type: 'mango', memberCount: 5 })).status).toBe(201);
      const doc = await a.post('/admin/library', { publishedOn: '2026-01-15', titleKm: 'Annual report 2025', bodyKm: 'Summary of the year for the province farmers.', category: 'report', publisher: 'PDA', thumbnail: 'data:image/webp;base64,AAAA' });
      expect(doc.status).toBe(201);
      // Saving a cover made from the PDF needs no new review and only admins can do it.
      const id = doc.body.document.id;
      expect((await f.put(`/admin/library/${id}/thumbnail`, { thumbnail: 'data:image/jpeg;base64,BBBB' })).status).toBe(403);
      expect((await a.put(`/admin/library/${id}/thumbnail`, { thumbnail: 'data:image/jpeg;base64,BBBB' })).status).toBe(200);
      expect((await a.post('/admin/library', { publishedOn: '2026-01-15', titleKm: 'Odd one', bodyKm: 'Text that is long enough for a document.', category: 'other', categoryOther: 'ធូរេន', publisher: 'PDA' })).status).toBe(201);
    });

    it('needs only a Khmer title, a category and a date for a library document', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      expect((await a.post('/admin/library', { titleKm: 'ឯកសារ', category: 'crops' })).body.error).toBe('validation_error');
      const d = await a.post('/admin/library', { titleKm: 'ឯកសារ', category: 'crops', publishedOn: '2026-12-01' });
      expect(d.status).toBe(201);
      expect(d.body.document).toMatchObject({ publisher: null, bodyKm: '', publishedOn: '2026-12-01' });
    });

    it('keeps several articles, PDFs, audio and pictures per knowledge topic', async () => {
      const f = await farmer('f1');
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const base = { sector: 'cultivation', item: 'rice', topic: 'planting', publishedOn: '2026-12-01' };
      expect((await f.post('/admin/knowledge/entries', { ...base, kind: 'article', title: 'x x', body: 'ប្រយោគវែងល្មម' })).status).toBe(403);
      // Each kind needs its content.
      expect((await a.post('/admin/knowledge/entries', { ...base, kind: 'audio', title: 'សម្លេង' })).status).toBe(400);
      expect((await a.post('/admin/knowledge/entries', { ...base, kind: 'audio', title: 'វិធីដាំស្រូវ', audioUrl: 'javascript:alert(1)' })).status).toBe(400);
      const au = (await a.post('/admin/knowledge/entries', { ...base, kind: 'audio', title: 'វិធីដាំស្រូវ', audioUrl: 'https://drive.google.com/file/d/abc123456789/view', durationSec: 480 })).body.entry;
      await a.post('/admin/knowledge/entries', { ...base, kind: 'image', title: 'រូបភាព', images: ['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB'], publishedOn: '2026-12-05' });
      await a.post('/admin/knowledge/entries', { ...base, kind: 'pdf', title: 'សៀវភៅ', pdfUrl: 'https://drive.google.com/file/d/def123456789/view', topic: 'variety' });
      const list = (await f.get('/knowledge/entries?sector=cultivation&item=rice')).body.entries;
      // Newest date first (audio and PDF share a date, so their order is not fixed).
      expect(list[0].kind).toBe('image');
      expect(list.map((e: { kind: string }) => e.kind).sort()).toEqual(['audio', 'image', 'pdf']);
      // Lists carry only a count of pictures, not the pictures.
      expect(list[0]).toMatchObject({ kind: 'image', imageCount: 2 });
      expect(list[0]).not.toHaveProperty('images');
      expect((await f.get(`/knowledge/entries/${list[0].id}`)).body.entry.images).toHaveLength(2);
      expect((await a.patch(`/admin/knowledge/entries/${au.id}`, { ...base, kind: 'audio', title: 'វិធីដាំស្រូវ (ថ្មី)', audioUrl: au.audioUrl })).body.entry.title).toBe('វិធីដាំស្រូវ (ថ្មី)');
      expect((await f.del(`/admin/knowledge/entries/${au.id}`)).status).toBe(403);
      expect((await a.del(`/admin/knowledge/entries/${au.id}`)).status).toBe(200);
      expect((await f.get('/knowledge/entries?sector=cultivation&item=rice')).body.entries).toHaveLength(2);
    });

    it('shows everyone the agricultural statistics and lets only admins change them', async () => {
      const f = await farmer('f1');
      const first = (await f.get('/stats/agri')).body;
      expect(first.saved).toBe(false);
      expect(first.stats.valueAdded[9]).toEqual({ year: 2025, value: 33149 });
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const body = { ...DEFAULT_AGRI_STATS, growth: [{ year: 2026, value: 1.4 }, ...DEFAULT_AGRI_STATS.growth], note: 'ទិន្នន័យបឋម' };
      expect((await f.put('/admin/stats/agri', body)).status).toBe(403);
      expect((await a.put('/admin/stats/agri', { ...body, growth: [{ year: 2026, value: 'x' }] })).status).toBe(400);
      expect((await a.put('/admin/stats/agri', body)).body.stats.growth.map((r: { year: number }) => r.year).slice(-2)).toEqual([2025, 2026]);
      const seen = (await f.get('/stats/agri')).body;
      expect(seen).toMatchObject({ saved: true, stats: { note: 'ទិន្នន័យបឋម' } });
      expect(seen.stats).not.toHaveProperty('updatedBy');
    });

    it('gives the AI the app\'s own articles, documents and posts about what the farmer asks', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      await as(person('a1')).put('/admin/knowledge', { sector: 'cultivation', item: 'rice', topic: 'water', bodyKm: 'រក្សាទឹក ៥ ស.ម ក្នុងស្រែ ពេលស្រូវបែកគុម្ព។' });
      const f = await farmer('f1');
      await f.post('/community/posts', { topic: 'crops', text: 'ស្រូវខ្ញុំស្លឹកលឿង ក្រោយទឹកជំនន់' });
      const r = (await f.post('/ai/start', { question: 'តើគួរដាក់ទឹកស្រូវប៉ុន្មាន?' })).body;
      // Only the part the question is about: rice knowledge (posts only when asked about others' experience).
      expect(r.references.map((x: { kind: string }) => x.kind)).toEqual(['knowledge']);
      expect(r.references[0].text).toContain('៥ ស.ម');
      const exp = (await f.post('/ai/start', { question: 'បទពិសោធន៍កសិករផ្សេង ស្រូវស្លឹកលឿង' })).body;
      expect(exp.references.map((x: { kind: string }) => x.kind)).toContain('community');
      const byTopic = (await f.post('/ai/start', { question: 'please explain', sector: 'cultivation', item: 'rice', topic: 'water' })).body;
      expect(byTopic.references[0].kind).toBe('knowledge');
      expect((await f.post('/ai/start', { question: 'hello' })).body.references).toEqual([]);
    });

    it('keeps the AI conversation with the account and clears it on request', async () => {
      const f = await farmer('f1');
      await f.post('/ai/history', { messages: [{ role: 'user', text: 'Rice leaves are yellow' }, { role: 'assistant', text: '• Check nitrogen' }] });
      env.advance(60_000);
      await f.post('/ai/history', { messages: [{ role: 'user', text: 'Thanks', hadPhoto: true }, { role: 'assistant', text: 'You are welcome' }] });
      const h = (await f.get('/ai/history')).body.messages;
      expect(h.map((m: { text: string }) => m.text)).toEqual(['Rice leaves are yellow', '• Check nitrogen', 'Thanks', 'You are welcome']);
      expect(h[2].hadPhoto).toBe(true);
      expect((await (await farmer('f2')).get('/ai/history')).body.messages).toEqual([]);
      await f.del('/ai/history');
      expect((await f.get('/ai/history')).body.messages).toEqual([]);
    });

    it('publishes opportunities by type and province until the deadline', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1', 'TKO');
      await a.post('/admin/opportunities', { type: 'credit', title: 'Low-interest farm loans', organization: 'ARDB', description: 'Loans for rice farmers at low interest.', provinces: ['TKO'], deadline: '2026-12-31', contactPhone: '023 000 000', link: 'https://example.org/loans' });
      await a.post('/admin/opportunities', { type: 'training', title: 'Vegetable training', organization: 'PDAFF Kampot', description: 'Three-day course on safe vegetables.', provinces: ['KPT'] });
      expect((await f.post('/admin/opportunities', { type: 'aid', title: 'x x x', organization: 'xx', description: 'fake fake fake' })).status).toBe(403);
      expect((await f.get('/opportunities')).body.opportunities.map((o: { type: string }) => o.type)).toEqual(['credit']);
      expect((await f.get('/opportunities?all=1')).body.opportunities).toHaveLength(2);
      expect((await f.get('/opportunities?type=training&all=1')).body.opportunities[0].title).toBe('Vegetable training');
      env.advance(30 * 86_400_000);
      expect((await f.get('/opportunities')).body.opportunities).toEqual([]);
    });

    it('lets admins save the text of every PDF for the AI, which then answers from deep inside it', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const doc = (await a.post('/admin/library', { titleKm: 'សៀវភៅណែនាំ', category: 'crops', publishedOn: '2026-12-01', pdfUrl: 'https://drive.google.com/file/d/abc/view' })).body.document;
      // Not read yet: a question that fits its title still brings the PDF itself to the AI.
      expect((await f.post('/ai/start', { question: 'សូមប្រាប់ពីសៀវភៅណែនាំ' })).body.pdf).toMatchObject({ title: 'សៀវភៅណែនាំ', url: 'https://drive.google.com/file/d/abc/view' });
      const src = (await a.get('/admin/ai/sources')).body.sources;
      expect(src).toEqual([expect.objectContaining({ col: 'library', id: doc.id, chars: 0, by: null })]);
      expect((await f.get('/admin/ai/sources')).status).toBe(403);
      const filler = 'ព័ត៌មានទូទៅអំពីការដាំដុះ។ '.repeat(400);
      const text = `${filler}\nការដាំម្រេចត្រូវការបង្គោលរឹងមាំ និងដីមានជីជាតិល្អ។\n${filler}`;
      expect((await f.put(`/admin/ai/sources/library/${doc.id}`, { text, by: 'ai' })).status).toBe(403);
      expect((await a.put(`/admin/ai/sources/library/${doc.id}`, { text, by: 'ai', summary: 'សៀវភៅណែនាំអំពីការដាំម្រេច និងការថែទាំ។', keywords: ['ម្រេច', 'pepper', 'បង្គោល'] })).status).toBe(200);
      expect((await a.get('/admin/ai/sources')).body.sources[0]).toMatchObject({ by: 'ai', indexed: true });
      // The lists stay light: the text is kept apart from the document.
      expect((await f.get(`/library/${doc.id}`)).body.document.pdfText).toBeUndefined();
      // A later cover from PDF.js does not replace what the AI read.
      await a.put(`/admin/library/${doc.id}/thumbnail`, { thumbnail: 'data:image/jpeg;base64,BBBB', pdfText: 'short text from pdf.js that is long enough' });
      expect((await a.get('/admin/ai/sources')).body.sources[0].by).toBe('ai');
      const refs = (await f.post('/ai/start', { question: 'ដាំម្រេចត្រូវការបង្គោល' })).body.references;
      expect(refs.some((r: { kind: string; text: string }) => r.kind === 'library' && r.text.includes('បង្គោលរឹងមាំ'))).toBe(true);
      // Text kept inside a document by older versions moves out.
      await env.update(`library/${doc.id}`, { pdfText: 'old text kept inside the document itself', pdfTextBy: 'pdf' });
      expect((await a.post('/admin/ai/migrate', {})).body.moved).toBe(1);
    });

    it('publishes a notice with photos, a PDF and sound; lists stay light, the page has the photos', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const img = 'data:image/jpeg;base64,AAAA';
      const r = await a.post('/admin/alerts', { title: 'Rice seed fair', kind: 'announcement', images: [img, img], cover: img, pdfUrl: 'https://drive.google.com/file/d/x/view', audioUrl: 'https://drive.google.com/file/d/y/view' });
      expect(r.status).toBe(201);
      const listed = (await f.get('/alerts')).body.alerts.find((x: { id: string }) => x.id === r.body.alert.id);
      expect(listed).toMatchObject({ imageCount: 2, cover: img, body: '' });
      expect(listed.images).toBeUndefined();
      const page = (await f.get(`/alerts/${r.body.alert.id}`)).body;
      expect(page.images).toEqual([img, img]);
      expect(page.alert.pdfUrl).toContain('drive.google.com');
      await a.patch(`/admin/alerts/${r.body.alert.id}`, { images: [] });
      expect((await f.get(`/alerts/${r.body.alert.id}`)).body.images).toEqual([]);
      expect((await a.del(`/admin/alerts/${r.body.alert.id}`)).status).toBe(200);
    });

    it('keeps plants and animals with local names, photos and text; the AI uses the local names', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const img = 'data:image/jpeg;base64,AAAA';
      expect((await f.post('/admin/species', { kind: 'plant', nameKm: 'ត្រកួន' })).status).toBe(403);
      const r = await a.post('/admin/species', { kind: 'plant', nameKm: 'ត្រកួន', aliases: ['ត្រកួនទឹក'], nameEn: 'Water spinach', scientific: 'Ipomoea aquatica', category: 'បន្លែ',
        html: '<h3>ការដាំ</h3><p><b>ដាំ</b>ក្នុងទឹករាក់</p>', images: [img, img], cover: img });
      expect(r.status).toBe(201);
      const list = (await f.get('/species')).body.species;
      expect(list[0]).toMatchObject({ nameKm: 'ត្រកួន', aliases: ['ត្រកួនទឹក'], imageCount: 2 });
      expect(list[0].html).toBeUndefined();
      const page = (await f.get(`/species/${r.body.species.id}`)).body;
      expect(page.images).toHaveLength(2);
      expect(page.species.text).toContain('ដាំក្នុងទឹករាក់');
      const refs = (await f.post('/ai/start', { question: 'ត្រកួនទឹក ដាំយ៉ាងម៉េច?' })).body.references;
      expect(refs.some((x: { kind: string; title: string }) => x.kind === 'species' && x.title.includes('ត្រកួនទឹក'))).toBe(true);
      expect((await a.del(`/admin/species/${r.body.species.id}`)).status).toBe(200);
    });

    it('needs only a title for an opportunity, and lists market contacts by province', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      expect((await a.post('/admin/opportunities', { type: 'market', title: 'Rice buyers wanted', link: 'example.org/buy' })).status).toBe(201);
      const c = await a.post('/admin/market/contacts', { name: 'Takeo Rice Wholesale', kind: 'wholesaler', category: 'crops', provinceCode: 'TKO', phone: '012 345 678', link: '' });
      expect(c.status).toBe(201);
      expect((await f.post('/admin/market/contacts', { name: 'x y' })).status).toBe(403);
      expect((await f.get('/market/contacts')).body.contacts[0]).toMatchObject({ name: 'Takeo Rice Wholesale', provinceCode: 'TKO', link: null });
      expect((await a.del(`/admin/market/contacts/${c.body.contact.id}`)).status).toBe(200);
    });

    it('lets an admin make officer and farmer accounts, edit them and close them', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const body = { uid: 'officer123', username: 'sok.takeo', displayName: 'Sok Dara', role: 'officer', officerProvinces: ['TKO'], officerDistrict: 'Bati', officerCommune: 'Trapeang Sab' };
      expect((await f.post('/admin/accounts', body)).status).toBe(403);
      const r = await a.post('/admin/accounts', body);
      expect(r.status).toBe(201);
      expect((await a.post('/admin/accounts', body)).status).toBe(409);
      const list = (await a.get('/admin/accounts')).body.accounts;
      expect(list[0]).toMatchObject({ username: 'sok.takeo', role: 'officer', officerProvinces: ['TKO'], officerDistrict: 'Bati' });
      expect((await a.patch('/admin/accounts/officer123', { displayName: 'Sok Dara', role: 'officer', officerProvinces: ['KEP'] })).body.account.officerProvinces).toEqual(['KEP']);
      expect((await a.del('/admin/accounts/officer123')).status).toBe(200);
      expect((await a.get('/admin/accounts')).body.accounts).toHaveLength(0);
    });

    it('finds the farmer\'s rubber PDFs for a Khmer question even before they are read for the AI', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      for (const [title, id] of [['សៀវភៅណែនាំបច្ចេកទេសកែច្នៃកៅស៊ូ', 'x1'], ['បច្ចេកទេសដាំកៅស៊ូ', 'x2'], ['ការចិញ្ចឹមមាន់', 'x3']]) {
        expect((await a.post('/admin/knowledge/entries', { sector: 'rubber', item: 'technique', topic: 'technique', kind: 'pdf', title, publishedOn: '2026-12-01', pdfUrl: `https://drive.google.com/file/d/${id}/view` })).status).toBeLessThan(300);
      }
      const r = (await f.post('/ai/start', { question: 'ខ្ញុំចង់ដឹងពីបច្ចេកទេសដាំកៅស៊ូ' })).body;
      expect(r.pdf).toMatchObject({ title: 'បច្ចេកទេសដាំកៅស៊ូ' });
    });

    it('counts new things in the market and the community', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      expect((await f.get('/activity')).body).toMatchObject({ market: { seq: 0 }, community: { seq: 0 } });
      await a.post('/admin/market/contacts', { name: 'Rice buyer' });
      await f.post('/community/posts', { topic: 'crops', text: 'ស្រូវខ្ញុំស្លឹកលឿង តើត្រូវធ្វើម៉េច?' });
      expect((await f.get('/activity')).body).toMatchObject({ market: { seq: 1 }, community: { seq: 1 } });
    });

    it('answers a greeting without looking anything up', async () => {
      const f = await farmer('f1');
      expect((await f.post('/ai/start', { question: 'Hi' })).body.references).toEqual([]);
    });

    it('keeps photos for the knowledge cards that admins choose', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const img = 'data:image/jpeg;base64,AAAA';
      expect((await f.put('/admin/knowledge/photos/cultivation/carrot', { image: img })).status).toBe(403);
      expect((await a.put('/admin/knowledge/photos/cultivation/carrot', { image: img })).status).toBe(200);
      expect((await a.put('/admin/knowledge/photos/nowhere/carrot', { image: img })).status).toBe(400);
      expect((await f.get('/knowledge/photos?sector=cultivation')).body.photos).toEqual({ carrot: img });
      await a.del('/admin/knowledge/photos/cultivation/carrot');
      expect((await f.get('/knowledge/photos?sector=cultivation')).body.photos).toEqual({});
    });

    it('lists public services that only admins can add, change and remove', async () => {
      await farmer('a1'); await setRole('a1', 'admin');
      const a = as(person('a1'));
      const f = await farmer('f1');
      const body = { name: 'Land title certificate', category: 'Land', feeRiel: 50000, duration: '30 days', validity: 'Permanent' };
      expect((await f.post('/admin/public-services', body)).status).toBe(403);
      const s = await a.post('/admin/public-services', body);
      expect(s.status).toBe(201);
      await a.post('/admin/public-services', { name: 'Business licence', category: 'Commerce', feeText: 'Free' });
      expect((await a.post('/admin/public-services', { name: 'x', category: '' })).body.error).toBe('validation_error');
      const list = (await f.get('/public-services')).body.services;
      expect(list.map((x: { category: string }) => x.category)).toEqual(['Commerce', 'Land']);
      expect(list[1]).toMatchObject({ name: 'Land title certificate', feeRiel: 50000, validity: 'Permanent' });
      const id = s.body.service.id;
      expect((await f.patch(`/admin/public-services/${id}`, { feeRiel: 1 })).status).toBe(403);
      expect((await a.patch(`/admin/public-services/${id}`, { ...body, feeRiel: 60000 })).body.service.feeRiel).toBe(60000);
      expect((await a.del(`/admin/public-services/${id}`)).status).toBe(200);
      expect((await f.get('/public-services')).body.services).toHaveLength(1);
    });

    it('files library documents under a sub-category', async () => {
      await farmer('a1'); await farmer('a2'); await setRole('a1', 'admin'); await setRole('a2', 'admin');
      const d = (await as(person('a1')).post('/admin/library', { publishedOn: '2026-01-15', titleKm: 'ការដាំម្រេច', category: 'crops', subcategory: 'pepper', bodyKm: 'អត្ថបទវែងគ្រប់គ្រាន់សម្រាប់ការធ្វើតេស្ត។ '.repeat(2), publisher: 'MAFF' })).body.document;
      await as(person('a1')).post(`/admin/library/${d.id}/submit`);
      await as(person('a2')).post(`/admin/library/${d.id}/approve`);
      const f = await farmer('f1');
      expect((await f.get('/library?category=crops&subcategory=pepper')).body.documents).toHaveLength(1);
      expect((await f.get('/library?category=crops&subcategory=rice')).body.documents).toHaveLength(0);
    });
  });

}
