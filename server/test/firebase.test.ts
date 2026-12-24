import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { eq } from 'drizzle-orm';
import { auditLogs, users } from '../src/db/schema';
import { createFirebaseVerifier } from '../src/lib/firebase';
import { createTestApp, type TestCtx } from './helpers';

type Key = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
const PROJECT = 'smartagri-test';
let fbKey: Key;
let attackerKey: Key;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  fbKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'fb-test', alg: 'RS256', use: 'sig' };
  jwks = createLocalJWKSet({ keys: [jwk] });
  attackerKey = (await generateKeyPair('RS256')).privateKey;
});

const now = () => Math.floor(Date.now() / 1000);

/** Mints an ID token shaped like Firebase Auth's. */
function fbToken(kind: 'google' | 'phone', opts: { googleSub?: string; email?: string; phone?: string; uid?: string; aud?: string; iss?: string; exp?: number; key?: Key; provider?: string } = {}) {
  const claims = kind === 'google'
    ? { name: 'Chan Sopheap', email: opts.email ?? 'sopheap.chan@gmail.com', email_verified: true, firebase: { sign_in_provider: opts.provider ?? 'google.com', identities: { 'google.com': [opts.googleSub ?? 'g-100'], email: [opts.email ?? 'sopheap.chan@gmail.com'] } } }
    : { phone_number: opts.phone ?? '+85512345678', firebase: { sign_in_provider: opts.provider ?? 'phone', identities: { phone: [opts.phone ?? '+85512345678'] } } };
  return new SignJWT({ ...claims, auth_time: now() - 5 })
    .setProtectedHeader({ alg: 'RS256', kid: 'fb-test' })
    .setIssuer(opts.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setAudience(opts.aud ?? PROJECT)
    .setSubject(opts.uid ?? 'firebase-uid-1')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? fbKey);
}

let ctx: TestCtx;
afterEach(async () => { await ctx?.close(); });
const withFirebase = async () => { ctx = await createTestApp({ firebase: createFirebaseVerifier(PROJECT, jwks) }); return ctx; };
const signIn = (idToken: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/firebase', payload: { idToken } });
const me = (token: string) => ctx.app.inject({ method: 'GET', url: '/api/v1/me', headers: { authorization: `Bearer ${token}` } });

describe('Firebase sign-in', () => {
  it('is off (503) until FIREBASE_PROJECT_ID is set', async () => {
    ctx = await createTestApp();
    const r = await signIn(await fbToken('google'));
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('firebase_not_configured');
  });

  it('creates an account from a Firebase Google sign-in, keyed on the Google account ID', async () => {
    await withFirebase();
    const r = await signIn(await fbToken('google', { googleSub: 'g-100' }));
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ isNewUser: true, needsOnboarding: true });
    expect(r.cookies.find((c) => c.name === 'sa_refresh')?.httpOnly).toBe(true);
    expect((await me(r.json().accessToken)).json().user).toMatchObject({ email: 'sopheap.chan@gmail.com', displayName: 'Chan Sopheap', phone: null });
    const [u] = await ctx.handle.db.select().from(users);
    expect(u.googleSub).toBe('g-100');
    const again = await signIn(await fbToken('google', { googleSub: 'g-100', uid: 'another-firebase-uid' }));
    expect(again.json().isNewUser).toBe(false);
    expect(await ctx.handle.db.select().from(users)).toHaveLength(1);
  });

  it('finds an account first created with Google Identity Services (same Google ID)', async () => {
    await withFirebase();
    const [existing] = await ctx.handle.db.insert(users).values({ googleSub: 'g-legacy', email: 'old@gmail.com' }).returning();
    const r = await signIn(await fbToken('google', { googleSub: 'g-legacy', email: 'old@gmail.com' }));
    expect(r.json().isNewUser).toBe(false);
    expect((await me(r.json().accessToken)).json().user.id).toBe(existing.id);
  });

  it('signs in with a phone number verified by Firebase, reusing the phone account', async () => {
    await withFirebase();
    const [existing] = await ctx.handle.db.insert(users).values({ phone: '+85512345678' }).returning();
    const r = await signIn(await fbToken('phone', { phone: '+85512345678' }));
    expect(r.statusCode).toBe(200);
    expect(r.json().isNewUser).toBe(false);
    expect((await me(r.json().accessToken)).json().user.id).toBe(existing.id);
    const fresh = await signIn(await fbToken('phone', { phone: '+855976543210', uid: 'u2' }));
    expect(fresh.json().isNewUser).toBe(true);
    const logs = await ctx.handle.db.select().from(auditLogs).where(eq(auditLogs.action, 'user.registered'));
    expect(logs.map((l) => (l.metadata as { method: string }).method)).toContain('firebase_phone');
  });

  it('rejects a non-Cambodian phone number', async () => {
    await withFirebase();
    const r = await signIn(await fbToken('phone', { phone: '+14155550100' }));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('invalid_phone');
  });

  it.each([
    ['another Firebase project (audience)', { aud: 'someone-elses-project' }],
    ['wrong issuer', { iss: 'https://securetoken.google.com/someone-elses-project' }],
    ['expired', { exp: now() - 60 }],
    ['an unsupported provider (anonymous)', { provider: 'anonymous' }],
  ])('rejects a token from %s', async (_l, opts) => {
    await withFirebase();
    const r = await signIn(await fbToken('google', opts as never));
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe('invalid_firebase_token');
  });

  it('rejects a token not signed by Firebase', async () => {
    await withFirebase();
    expect((await signIn(await fbToken('google', { key: attackerKey }))).statusCode).toBe(401);
    expect((await signIn('not-a-jwt-xxxxxxxxxxxxxxxxxxxx')).statusCode).toBe(401);
  });

  it('refuses a suspended account', async () => {
    await withFirebase();
    await ctx.handle.db.insert(users).values({ phone: '+85512345678', status: 'suspended' });
    const r = await signIn(await fbToken('phone'));
    expect(r.statusCode).toBe(403);
  });
});
