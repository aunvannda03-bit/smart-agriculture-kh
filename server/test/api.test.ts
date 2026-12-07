import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLogs, farmTasks, otpChallenges, users } from '../src/db/schema';
import { createTestApp, multipartBody, PNG_1PX, signIn, type TestCtx } from './helpers';

let ctx: TestCtx;
beforeEach(async () => { ctx = await createTestApp(); });
afterEach(async () => { await ctx.close(); });

const api = (path: string) => `/api/v1${path}`;
const onboarding = { displayName: 'សុខ ដារ៉ា', provinceCode: 'TKO', district: 'Bati', landAreaHa: 2.6, farmingTypes: ['rice'], acceptTerms: true, aiPersonalization: false };

describe('phone OTP sign-in', () => {
  it('signs in with a valid code, creates the account and needs onboarding', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/request'), payload: { phone: '012 345 678' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).not.toHaveProperty('devCode'); // only the dev provider exposes codes
    const code = ctx.sms.lastCode('+85512345678');
    const v = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/verify'), payload: { phone: '+85512345678', code } });
    expect(v.statusCode).toBe(200);
    expect(v.json()).toMatchObject({ isNewUser: true, needsOnboarding: true });
    const cookie = v.cookies.find((c) => c.name === 'sa_refresh')!;
    expect(cookie.httpOnly).toBe(true);
    // The code itself is never stored
    const [row] = await ctx.handle.db.select().from(otpChallenges);
    expect(row.codeHash).not.toContain(code);
  });

  it('rejects non-Cambodian numbers', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/request'), payload: { phone: '+66 81 234 5678' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('invalid_phone');
  });

  it('locks a code after 5 wrong attempts', async () => {
    await ctx.app.inject({ method: 'POST', url: api('/auth/otp/request'), payload: { phone: '012345678' } });
    const good = ctx.sms.lastCode('+85512345678');
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/verify'), payload: { phone: '012345678', code: bad } });
      expect(r.statusCode).toBe(400);
    }
    const r = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/verify'), payload: { phone: '012345678', code: good } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('code_expired');
  });

  it('enforces a resend cooldown per phone number', async () => {
    await ctx.app.inject({ method: 'POST', url: api('/auth/otp/request'), payload: { phone: '012345678' } });
    const r = await ctx.app.inject({ method: 'POST', url: api('/auth/otp/request'), payload: { phone: '012345678' } });
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toBe('otp_cooldown');
  });

  it('rotates refresh tokens and revokes everything when an old one is replayed', async () => {
    const s = await signIn(ctx, '012345678');
    const r1 = await ctx.app.inject({ method: 'POST', url: api('/auth/refresh'), headers: { cookie: s.cookie } });
    expect(r1.statusCode).toBe(200);
    const newCookie = `sa_refresh=${r1.cookies.find((c) => c.name === 'sa_refresh')!.value}`;
    const replay = await ctx.app.inject({ method: 'POST', url: api('/auth/refresh'), headers: { cookie: s.cookie } });
    expect(replay.statusCode).toBe(401);
    const afterTheft = await ctx.app.inject({ method: 'POST', url: api('/auth/refresh'), headers: { cookie: newCookie } });
    expect(afterTheft.statusCode).toBe(401);
  });

  it('logout ends the session immediately, even before the access token expires', async () => {
    const s = await signIn(ctx, '012345678');
    expect((await ctx.app.inject({ method: 'GET', url: api('/me'), headers: s.auth })).statusCode).toBe(200);
    await ctx.app.inject({ method: 'POST', url: api('/auth/logout'), headers: { cookie: s.cookie } });
    const r = await ctx.app.inject({ method: 'GET', url: api('/me'), headers: s.auth });
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe('session_ended');
  });
});

describe('permissions', () => {
  it('requires authentication', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: api('/me') })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: api('/me'), headers: { authorization: 'Bearer forged' } })).statusCode).toBe(401);
  });

  it('blocks farmers from admin endpoints', async () => {
    const farmer = await signIn(ctx, '012345678');
    const r = await ctx.app.inject({ method: 'GET', url: api('/admin/users'), headers: farmer.auth });
    expect(r.statusCode).toBe(403);
  });

  it('lets an admin promote a farmer to officer, with an audit entry and masked phones', async () => {
    const farmer = await signIn(ctx, '012345678');
    const admin = await signIn(ctx, '097 123 4567', 'admin');
    const list = await ctx.app.inject({ method: 'GET', url: api('/admin/users'), headers: admin.auth });
    expect(list.statusCode).toBe(200);
    expect(list.json().users.every((u: { phone: string }) => u.phone.includes('***'))).toBe(true);

    const r = await ctx.app.inject({ method: 'PATCH', url: api(`/admin/users/${farmer.userId}/role`), headers: admin.auth, payload: { role: 'officer' } });
    expect(r.statusCode).toBe(200);
    // Role is read from the DB per request: the farmer's existing token now carries officer rights.
    const me = await ctx.app.inject({ method: 'GET', url: api('/me'), headers: farmer.auth });
    expect(me.json().user.role).toBe('officer');
    const logs = await ctx.handle.db.select().from(auditLogs).where(eq(auditLogs.action, 'user.role_changed'));
    expect(logs[0]).toMatchObject({ actorId: admin.userId, targetId: farmer.userId, metadata: { from: 'farmer', to: 'officer' } });
  });

  it('stops admins from creating admins or changing their own role', async () => {
    const farmer = await signIn(ctx, '012345678');
    const admin = await signIn(ctx, '097 123 4567', 'admin');
    expect((await ctx.app.inject({ method: 'PATCH', url: api(`/admin/users/${farmer.userId}/role`), headers: admin.auth, payload: { role: 'admin' } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: 'PATCH', url: api(`/admin/users/${admin.userId}/role`), headers: admin.auth, payload: { role: 'super_admin' } })).statusCode).toBe(403);
  });

  it('suspending a user ends their sessions', async () => {
    const farmer = await signIn(ctx, '012345678');
    const admin = await signIn(ctx, '097 123 4567', 'admin');
    const r = await ctx.app.inject({ method: 'PATCH', url: api(`/admin/users/${farmer.userId}/status`), headers: admin.auth, payload: { status: 'suspended', reason: 'Spam listings' } });
    expect(r.statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: api('/me'), headers: farmer.auth })).statusCode).toBe(401);
  });
});

describe('farmer profile, consent and privacy', () => {
  it('onboarding requires accepting the terms and a valid province', async () => {
    const s = await signIn(ctx, '012345678');
    expect((await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: { ...onboarding, acceptTerms: false } })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: { ...onboarding, provinceCode: 'XX' } })).statusCode).toBe(400);
    const ok = await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: onboarding });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ user: { displayName: 'សុខ ដារ៉ា' }, profile: { provinceCode: 'TKO', landAreaHa: 2.6 }, consents: { terms_privacy: { granted: true }, ai_personalization: { granted: false } } });
  });

  it('stores farm coordinates only with location consent, and erases them on withdrawal', async () => {
    const s = await signIn(ctx, '012345678');
    await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: onboarding });
    const coords = { provinceCode: 'TKO', latitude: 11.2, longitude: 104.8 };
    expect((await ctx.app.inject({ method: 'PUT', url: api('/me/profile'), headers: s.auth, payload: coords })).statusCode).toBe(403);
    await ctx.app.inject({ method: 'POST', url: api('/me/consents'), headers: s.auth, payload: { type: 'location', granted: true } });
    expect((await ctx.app.inject({ method: 'PUT', url: api('/me/profile'), headers: s.auth, payload: coords })).json().profile.latitude).toBe(11.2);
    await ctx.app.inject({ method: 'POST', url: api('/me/consents'), headers: s.auth, payload: { type: 'location', granted: false } });
    expect((await ctx.app.inject({ method: 'GET', url: api('/me'), headers: s.auth })).json().profile.latitude).toBeNull();
  });

  it("never exposes or changes another farmer's tasks", async () => {
    const a = await signIn(ctx, '012345678');
    const b = await signIn(ctx, '097 123 4567');
    const created = await ctx.app.inject({ method: 'POST', url: api('/me/tasks'), headers: a.auth, payload: { title: 'Check paddy water', category: 'water', dueTime: '07:00' } });
    expect(created.statusCode).toBe(201);
    const id = created.json().task.id;
    expect((await ctx.app.inject({ method: 'GET', url: api('/me/tasks'), headers: b.auth })).json().tasks).toHaveLength(0);
    expect((await ctx.app.inject({ method: 'PATCH', url: api(`/me/tasks/${id}`), headers: b.auth, payload: { done: true } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'DELETE', url: api(`/me/tasks/${id}`), headers: b.auth })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'PATCH', url: api(`/me/tasks/${id}`), headers: a.auth, payload: { done: true } })).json().task.done).toBe(true);
  });

  it('accepts real images only, and keeps photos private to their owner', async () => {
    const a = await signIn(ctx, '012345678');
    const b = await signIn(ctx, '097 123 4567');
    const fake = multipartBody(Buffer.from('<svg/>'), 'leaf.png', { purpose: 'scan' });
    expect((await ctx.app.inject({ method: 'POST', url: api('/me/uploads'), headers: { ...a.auth, ...fake.headers }, payload: fake.payload })).statusCode).toBe(400);
    const png = multipartBody(PNG_1PX, 'leaf.png', { purpose: 'scan' });
    const up = await ctx.app.inject({ method: 'POST', url: api('/me/uploads'), headers: { ...a.auth, ...png.headers }, payload: png.payload });
    expect(up.statusCode).toBe(201);
    const id = up.json().upload.id;
    const own = await ctx.app.inject({ method: 'GET', url: api(`/me/uploads/${id}`), headers: a.auth });
    expect(own.statusCode).toBe(200);
    expect(own.headers['content-type']).toBe('image/png');
    expect((await ctx.app.inject({ method: 'GET', url: api(`/me/uploads/${id}`), headers: b.auth })).statusCode).toBe(404);
  });

  it('rejects uploads over the size limit', async () => {
    const a = await signIn(ctx, '012345678');
    const big = multipartBody(Buffer.concat([PNG_1PX, Buffer.alloc(1.2 * 1024 * 1024)]), 'big.png');
    const r = await ctx.app.inject({ method: 'POST', url: api('/me/uploads'), headers: { ...a.auth, ...big.headers }, payload: big.payload });
    expect(r.statusCode).toBe(413);
  });

  it('exports all personal data without secrets', async () => {
    const s = await signIn(ctx, '012345678');
    await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: onboarding });
    await ctx.app.inject({ method: 'POST', url: api('/me/tasks'), headers: s.auth, payload: { title: 'Feed chickens' } });
    const r = await ctx.app.inject({ method: 'GET', url: api('/me/export'), headers: s.auth });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toContain('attachment');
    const data = r.json();
    expect(data.profile.provinceCode).toBe('TKO');
    expect(data.tasks).toHaveLength(1);
    expect(data.consentHistory.length).toBeGreaterThanOrEqual(2);
    expect(r.body).not.toMatch(/refresh_?hash|code_?hash/i);
  });

  it('deletes the account and all its data only after phone confirmation', async () => {
    const s = await signIn(ctx, '012345678');
    await ctx.app.inject({ method: 'POST', url: api('/me/onboarding'), headers: s.auth, payload: onboarding });
    await ctx.app.inject({ method: 'POST', url: api('/me/tasks'), headers: s.auth, payload: { title: 'Feed chickens' } });
    expect((await ctx.app.inject({ method: 'DELETE', url: api('/me'), headers: s.auth, payload: { confirmPhone: '099 999 999' } })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'DELETE', url: api('/me'), headers: s.auth, payload: { confirmPhone: '012 345 678' } })).statusCode).toBe(200);
    expect(await ctx.handle.db.select().from(users).where(eq(users.id, s.userId))).toHaveLength(0);
    expect(await ctx.handle.db.select().from(farmTasks).where(eq(farmTasks.userId, s.userId))).toHaveLength(0);
    expect((await ctx.app.inject({ method: 'GET', url: api('/me'), headers: s.auth })).statusCode).toBe(401);
  });
});

describe('platform', () => {
  it('reports health and sets security headers', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeDefined();
  });
});
