import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';

type CryptoKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
import { eq } from 'drizzle-orm';
import { users } from '../src/db/schema';
import { createGoogleVerifier } from '../src/lib/google';
import { createTestApp, type TestCtx } from './helpers';

const CLIENT_ID = '1234567890-test.apps.googleusercontent.com';
let googleKey: CryptoKey;
let attackerKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  googleKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'google-test', alg: 'RS256', use: 'sig' };
  jwks = createLocalJWKSet({ keys: [jwk] });
  attackerKey = (await generateKeyPair('RS256')).privateKey;
});

/** Mints an ID token shaped like Google's. */
function idToken(claims: Record<string, unknown>, opts: { key?: CryptoKey; aud?: string; iss?: string; exp?: string | number } = {}) {
  return new SignJWT({ email: 'sopheap.chan@gmail.com', email_verified: true, name: 'Chan Sopheap', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'google-test' })
    .setIssuer(opts.iss ?? 'https://accounts.google.com')
    .setAudience(opts.aud ?? CLIENT_ID)
    .setSubject((claims.sub as string) ?? '109876543210987654321')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? googleKey);
}

let ctx: TestCtx;
afterEach(async () => { await ctx?.close(); });
const withGoogle = async () => { ctx = await createTestApp({ google: createGoogleVerifier([CLIENT_ID], jwks) }); return ctx; };
const google = (credential: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/google', payload: { credential } });

describe('Google sign-in', () => {
  it('creates an account from a valid Google ID token and signs in', async () => {
    await withGoogle();
    const r = await google(await idToken({ sub: 'g-1' }));
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ isNewUser: true, needsOnboarding: true });
    expect(r.cookies.find((c) => c.name === 'sa_refresh')?.httpOnly).toBe(true);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/me', headers: { authorization: `Bearer ${r.json().accessToken}` } });
    expect(me.json().user).toMatchObject({ email: 'sopheap.chan@gmail.com', phone: null, displayName: 'Chan Sopheap', role: 'farmer' });
  });

  it('returns the same account on the next sign-in (keyed on sub, not email)', async () => {
    await withGoogle();
    const first = await google(await idToken({ sub: 'g-1' }));
    const again = await google(await idToken({ sub: 'g-1', email: 'new.address@gmail.com' }));
    expect(again.json().isNewUser).toBe(false);
    expect(await ctx.handle.db.select().from(users)).toHaveLength(1);
    expect(first.statusCode).toBe(200);
  });

  it.each([
    ['wrong audience (token minted for another app)', { aud: 'someone-else.apps.googleusercontent.com' }],
    ['wrong issuer', { iss: 'https://evil.example.com' }],
    ['expired', { exp: Math.floor(Date.now() / 1000) - 60 }],
  ])('rejects a token with %s', async (_label, opts) => {
    await withGoogle();
    const r = await google(await idToken({ sub: 'g-1' }, opts as never));
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe('invalid_google_token');
  });

  it('rejects a token not signed by Google', async () => {
    await withGoogle();
    expect((await google(await idToken({ sub: 'g-1' }, { key: attackerKey }))).statusCode).toBe(401);
    expect((await google('not-a-jwt-at-all-xxxxxxxxxxxx')).statusCode).toBe(401);
  });

  it('links an existing account only when Google is authoritative for the email', async () => {
    await withGoogle();
    const [existing] = await ctx.handle.db.insert(users).values({ phone: '+85512345678', email: 'sopheap.chan@gmail.com' }).returning();
    const r = await google(await idToken({ sub: 'g-link' }));
    expect(r.json().isNewUser).toBe(false);
    const [linked] = await ctx.handle.db.select().from(users).where(eq(users.id, existing.id));
    expect(linked.googleSub).toBe('g-link');
  });

  it('never links or stores an unverified email', async () => {
    await withGoogle();
    await ctx.handle.db.insert(users).values({ phone: '+85512345678', email: 'farmer@example.com' });
    const r = await google(await idToken({ sub: 'g-x', email: 'farmer@example.com', email_verified: false }));
    expect(r.json().isNewUser).toBe(true);
    const [created] = await ctx.handle.db.select().from(users).where(eq(users.googleSub, 'g-x'));
    expect(created.email).toBeNull();
  });

  it('says clearly when Google sign-in is not configured', async () => {
    ctx = await createTestApp();
    const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/google', payload: { credential: 'x'.repeat(40) } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('google_not_configured');
  });

  it('lets a Google account delete itself by confirming its email', async () => {
    await withGoogle();
    const r = await google(await idToken({ sub: 'g-del' }));
    const auth = { authorization: `Bearer ${r.json().accessToken}` };
    expect((await ctx.app.inject({ method: 'DELETE', url: '/api/v1/me', headers: auth, payload: { confirm: 'wrong@gmail.com' } })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'DELETE', url: '/api/v1/me', headers: auth, payload: { confirm: 'Sopheap.Chan@gmail.com' } })).statusCode).toBe(200);
    expect(await ctx.handle.db.select().from(users)).toHaveLength(0);
  });
});
