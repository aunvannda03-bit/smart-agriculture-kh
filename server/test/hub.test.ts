import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLogs } from '../src/db/schema';
import { createTestApp, signIn, type Session, type TestCtx } from './helpers';

let ctx: TestCtx;
let farmer: Session;
let farmer2: Session;
let admin: Session;
let admin2: Session;
beforeEach(async () => {
  ctx = await createTestApp();
  farmer = await signIn(ctx, '012345678');
  farmer2 = await signIn(ctx, '097 123 4567');
  admin = await signIn(ctx, '010 222 333', 'admin');
  admin2 = await signIn(ctx, '010 444 555', 'admin');
  for (const s of [farmer, farmer2]) {
    await call(s, 'POST', '/me/onboarding', { displayName: 'Farmer', provinceCode: 'TKO', acceptTerms: true, aiPersonalization: false });
  }
});
afterEach(async () => { await ctx.close(); });

function call(s: Session, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: unknown) {
  return ctx.app.inject({ method, url: `/api/v1${path}`, headers: s.auth, ...(payload !== undefined ? { payload: payload as object } : {}) });
}

const doc = { titleKm: 'សុវត្ថិភាពពេលប្រើថ្នាំ', titleEn: 'Pesticide safety', bodyKm: 'ពាក់ស្រោមដៃ និងម៉ាស់ ហើយអនុវត្តតាមស្លាក។ '.repeat(3), category: 'pesticide_safety', publisher: 'MAFF', publishedOn: '2025-03-01' };

describe('library review workflow', () => {
  it('publishes a document only after a second person approves it', async () => {
    const d = (await call(admin, 'POST', '/admin/library', doc)).json().document;
    expect((await call(farmer, 'GET', '/library')).json().documents).toHaveLength(0);      // draft is hidden
    expect((await call(farmer, 'GET', `/library/${d.id}`)).statusCode).toBe(404);
    await call(admin, 'POST', `/admin/library/${d.id}/submit`);
    expect((await call(admin, 'POST', `/admin/library/${d.id}/approve`)).json().error).toBe('reviewer_must_differ');
    expect((await call(admin2, 'POST', `/admin/library/${d.id}/approve`)).statusCode).toBe(200);
    const list = (await call(farmer, 'GET', '/library?category=pesticide_safety')).json().documents;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ publisher: 'MAFF', status: 'approved' });
  });

  it('sends edited approved text back to review, and keeps an audit trail', async () => {
    const d = (await call(admin, 'POST', '/admin/library', doc)).json().document;
    await call(admin, 'POST', `/admin/library/${d.id}/submit`);
    await call(admin2, 'POST', `/admin/library/${d.id}/approve`);
    // admin2 edits the approved text: back to draft with admin2 as author, so admin2 can't approve it.
    const edited = (await call(admin2, 'PATCH', `/admin/library/${d.id}`, { summaryKm: 'សង្ខេបថ្មី' })).json().document;
    expect(edited).toMatchObject({ status: 'draft', reviewedBy: null });
    expect((await call(farmer, 'GET', '/library')).json().documents).toHaveLength(0);
    await call(admin2, 'POST', `/admin/library/${d.id}/submit`);
    expect((await call(admin2, 'POST', `/admin/library/${d.id}/approve`)).statusCode).toBe(403);
    expect((await call(admin, 'POST', `/admin/library/${d.id}/approve`)).json().document.status).toBe('approved');
    expect((await call(farmer, 'DELETE', `/admin/library/${d.id}`)).statusCode).toBe(403);
    expect((await call(admin, 'DELETE', `/admin/library/${d.id}`)).statusCode).toBe(200);
    expect((await call(farmer, 'GET', `/library/${d.id}`)).statusCode).toBe(404);
    const actions = (await ctx.handle.db.select().from(auditLogs).where(eq(auditLogs.targetId, d.id))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['document.created', 'document.submitted', 'document.approved', 'document.edited', 'document.deleted']));
  });

  it('lets staff edit and delete market prices and officer entries', async () => {
    const p = (await call(admin, 'POST', '/admin/market/prices', { product: 'paddy', productKm: 'ស្រូវ', market: 'Battambang', unit: 'kg', currency: 'KHR', price: 1100, observedOn: '2026-12-01', source: 'MAFF AMIS', sourceKind: 'official' })).json().price;
    expect((await call(admin, 'PATCH', `/admin/market/prices/${p.id}`, { price: 1180 })).json().price.price).toBe(1180);
    expect((await call(admin, 'GET', '/admin/market/prices')).json().prices[0]).toMatchObject({ id: p.id, price: 1180 });
    expect((await call(admin, 'DELETE', `/admin/market/prices/${p.id}`)).statusCode).toBe(200);
    expect((await call(admin, 'GET', '/admin/market/prices')).json().prices).toEqual([]);
    const o = (await call(admin, 'POST', '/admin/officers', { name: 'Kim Sophea', title: 'Chief', organization: 'Bati District Agriculture Office', provinceCode: 'TKO', verificationSource: 'Official staff list, PDAFF Takeo' })).json().officer;
    expect((await call(farmer, 'DELETE', `/admin/officers/${o.id}`)).statusCode).toBe(403);
    expect((await call(admin, 'DELETE', `/admin/officers/${o.id}`)).statusCode).toBe(200);
    expect((await call(admin, 'GET', '/admin/officers')).json().officers).toEqual([]);
  });

  it('lets farmers bookmark approved documents, and blocks them from staff routes', async () => {
    const d = (await call(admin, 'POST', '/admin/library', doc)).json().document;
    await call(admin, 'POST', `/admin/library/${d.id}/submit`);
    await call(admin2, 'POST', `/admin/library/${d.id}/approve`);
    await call(farmer, 'PUT', `/library/${d.id}/bookmark`);
    expect((await call(farmer, 'GET', '/library/bookmarks')).json().documents).toHaveLength(1);
    expect((await call(farmer, 'GET', `/library/${d.id}`)).json().bookmarked).toBe(true);
    expect((await call(farmer, 'POST', '/admin/library', doc)).statusCode).toBe(403);
  });
});

const officer = { name: 'Kim Sophea', title: 'Chief, Agriculture Office', organization: 'Bati District Agriculture Office', provinceCode: 'TKO', expertise: ['crops'], phone: '012 000 111', verificationSource: 'Official staff list, PDAFF Takeo, Nov 2026' };

describe('officer directory and cases', () => {
  it('shows an officer only after a different administrator verifies the entry', async () => {
    const o = (await call(admin, 'POST', '/admin/officers', officer)).json().officer;
    expect((await call(farmer, 'GET', '/officers?province=TKO')).json().officers).toHaveLength(0);
    expect((await call(admin, 'POST', `/admin/officers/${o.id}/verify`)).json().error).toBe('verifier_must_differ');
    await call(admin2, 'POST', `/admin/officers/${o.id}/verify`);
    const list = (await call(farmer, 'GET', '/officers?province=TKO')).json().officers;
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('verificationSource'); // internal field stays internal
    // Changing the phone number hides the entry until it is verified again.
    await call(admin2, 'PATCH', `/admin/officers/${o.id}`, { phone: '012 999 888' });
    expect((await call(farmer, 'GET', '/officers?province=TKO')).json().officers).toHaveLength(0);
  });

  it('routes a case to officers of the province, notifies both sides, and keeps it private', async () => {
    const officerUser = await signIn(ctx, '010 777 888', 'officer');
    expect((await call(admin, 'POST', '/admin/officers', { ...officer, accountPhone: '010 999 999' })).json().error).toBe('account_not_found');
    const o = (await call(admin, 'POST', '/admin/officers', { ...officer, accountPhone: '010 777 888' })).json().officer;
    expect(o.userId).toBe(officerUser.userId);
    await call(admin2, 'POST', `/admin/officers/${o.id}/verify`);

    const c = (await call(farmer, 'POST', '/cases', { type: 'mass_deaths', title: 'Chickens dying', description: '12 chickens died since yesterday, coughing first.' })).json().case;
    expect(c).toMatchObject({ provinceCode: 'TKO', urgent: true, status: 'open' });
    expect((await call(officerUser, 'GET', '/me/notifications')).json().unread).toBe(1);

    const inbox = (await call(officerUser, 'GET', '/officer/cases')).json().cases;
    expect(inbox.map((x: { id: string }) => x.id)).toContain(c.id);
    const view = (await call(officerUser, 'GET', `/cases/${c.id}`)).json();
    expect(view.viewerRole).toBe('officer');
    expect(view.farmer.phone).toBe('+85512345678');

    await call(officerUser, 'POST', `/cases/${c.id}/messages`, { body: 'Keep sick birds apart. I will visit tomorrow morning.' });
    const mine = (await call(farmer, 'GET', `/cases/${c.id}`)).json();
    expect(mine.case.status).toBe('in_progress');
    expect(mine.messages[0].authorRole).toBe('officer');
    expect((await call(farmer, 'GET', '/me/notifications')).json().notifications[0].titleKey).toBe('notif.caseReply');

    expect((await call(farmer2, 'GET', `/cases/${c.id}`)).statusCode).toBe(404);              // another farmer
    const otherOfficer = await signIn(ctx, '010 666 777', 'officer');                           // officer with no province
    expect((await call(otherOfficer, 'GET', `/cases/${c.id}`)).statusCode).toBe(404);
    expect((await call(farmer, 'PATCH', `/cases/${c.id}/status`, { status: 'resolved' })).statusCode).toBe(403);
    expect((await call(farmer, 'PATCH', `/cases/${c.id}/status`, { status: 'closed' })).statusCode).toBe(200);
  });

  it('respects notification preferences', async () => {
    const officerUser = await signIn(ctx, '010 777 888', 'officer');
    const o = (await call(admin, 'POST', '/admin/officers', { ...officer, userId: officerUser.userId })).json().officer;
    await call(admin2, 'POST', `/admin/officers/${o.id}/verify`);
    await call(farmer, 'PUT', '/me/notifications/prefs', { cases: false });
    const c = (await call(farmer, 'POST', '/cases', { type: 'crop_problem', title: 'Yellow rice', description: 'Leaves yellowing in two plots since last week.' })).json().case;
    await call(officerUser, 'POST', `/cases/${c.id}/messages`, { body: 'Please send a photo of the leaves.' });
    expect((await call(farmer, 'GET', '/me/notifications')).json().unread).toBe(0);
  });
});

const listing = { title: 'Phka Rumduol paddy', quantity: 2000, unit: 'kg', price: 1150, currency: 'KHR', showPhone: true };

describe('market', () => {
  it('holds new listings for moderation, then shows them with the phone only if allowed', async () => {
    const l = (await call(farmer, 'POST', '/market/listings', listing)).json().listing;
    expect(l).toMatchObject({ status: 'pending', provinceCode: 'TKO', price: 1150 });
    expect((await call(farmer2, 'GET', '/market/listings')).json().listings).toHaveLength(0);
    expect((await call(admin, 'POST', `/admin/market/listings/${l.id}/moderate`, { decision: 'reject' })).json().error).toBe('note_required');
    await call(admin, 'POST', `/admin/market/listings/${l.id}/moderate`, { decision: 'approve' });
    const seen = (await call(farmer2, 'GET', '/market/listings')).json().listings;
    expect(seen[0]).toMatchObject({ title: 'Phka Rumduol paddy', sellerPhone: '+85512345678', mine: false });
    expect((await call(farmer, 'GET', '/me/notifications')).json().notifications[0].titleKey).toBe('notif.listingApproved');
  });

  it('hides a listing after three independent reports', async () => {
    const l = (await call(farmer, 'POST', '/market/listings', { ...listing, showPhone: false })).json().listing;
    await call(admin, 'POST', `/admin/market/listings/${l.id}/moderate`, { decision: 'approve' });
    expect((await call(farmer, 'POST', `/market/listings/${l.id}/report`, { reason: 'fraud' })).json().error).toBe('cannot_report_own');
    const reporters = [farmer2, await signIn(ctx, '011 111 111'), await signIn(ctx, '011 222 222')];
    const results = [];
    for (const r of reporters) results.push((await call(r, 'POST', `/market/listings/${l.id}/report`, { reason: 'fraud' })).json());
    expect((await call(farmer2, 'POST', `/market/listings/${l.id}/report`, { reason: 'fraud' })).statusCode).toBe(404); // already hidden
    expect(results[2].hidden).toBe(true);
    expect((await call(farmer2, 'GET', '/market/listings')).json().listings).toHaveLength(0);
    const queue = (await call(admin, 'GET', '/admin/market/listings?status=pending')).json().listings;
    expect(queue[0].reports).toHaveLength(3);
  });

  it('limits listings per day and requires moderator rights to moderate', async () => {
    for (let i = 0; i < 5; i++) expect((await call(farmer, 'POST', '/market/listings', { ...listing, title: `Lot ${i}` })).statusCode).toBe(201);
    expect((await call(farmer, 'POST', '/market/listings', listing)).json().error).toBe('listing_daily_limit');
    const l = (await call(farmer2, 'POST', '/market/listings', listing)).json().listing;
    expect((await call(farmer, 'POST', `/admin/market/listings/${l.id}/moderate`, { decision: 'approve' })).statusCode).toBe(403);
  });

  it('records prices only with a named source, and returns the latest per market', async () => {
    expect((await call(admin, 'POST', '/admin/market/prices', { product: 'paddy', productKm: 'ស្រូវ', market: 'Takeo', unit: 'kg', price: 1100, observedOn: '2026-12-01', sourceKind: 'other' })).statusCode).toBe(400);
    const base = { product: 'paddy', productKm: 'ស្រូវ', market: 'Takeo', provinceCode: 'TKO', unit: 'kg', source: 'Market survey by Bati office', sourceKind: 'market_survey' };
    await call(admin, 'POST', '/admin/market/prices', { ...base, price: 1100, observedOn: '2026-12-01' });
    await call(admin, 'POST', '/admin/market/prices', { ...base, price: 1180, observedOn: '2026-12-07' });
    const prices = (await call(farmer, 'GET', '/market/prices?province=TKO')).json().prices;
    expect(prices).toHaveLength(1);
    expect(prices[0]).toMatchObject({ price: 1180, observedOn: '2026-12-07', source: 'Market survey by Bati office' });
    expect((await call(farmer, 'POST', '/admin/market/prices', { ...base, price: 1, observedOn: '2026-12-07' })).statusCode).toBe(403);
  });
});
