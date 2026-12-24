import { and, desc, eq, gt, gte, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { farmerProfiles, otpChallenges, sessions, users, type User } from '../../db/schema';
import { AppError, badRequest, generateOtp, hashOtp, newRefreshToken, normalizeCambodianPhone, safeEqualHex, sha256, tooMany } from '../../lib/core';
import { audit, smsMessage } from '../../lib/services';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { REFRESH_COOKIE } from '../../plugins/auth';
import type { AppDeps } from '../../app';
import type { GoogleIdentity } from '../../lib/google';

const OTP_TTL_MS = 5 * 60_000;
const OTP_COOLDOWN_MS = 60_000;
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;

const phoneBody = z.object({ phone: z.string().min(6).max(24), lang: z.enum(['km', 'en']).default('km') });
const verifyBody = z.object({ phone: z.string().min(6).max(24), code: z.string().regex(/^\d{6}$/) });

function parsePhone(raw: string): string {
  const phone = normalizeCambodianPhone(raw);
  if (!phone) throw badRequest('invalid_phone', 'Enter a Cambodian mobile number, e.g. 012 345 678');
  return phone;
}

export async function authRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, config, sms, tokens } = deps;
  const refreshTtlSec = config.REFRESH_TOKEN_TTL_DAYS * 86_400;

  async function startSession(userId: string, userAgent: string | undefined) {
    const refresh = newRefreshToken();
    const [session] = await db.insert(sessions).values({
      userId,
      refreshHash: sha256(refresh),
      userAgent: userAgent?.slice(0, 200) ?? null,
      expiresAt: new Date(Date.now() + refreshTtlSec * 1000),
    }).returning({ id: sessions.id });
    return { sessionId: session.id, refresh };
  }

  /** Shared by every sign-in method: checks status, opens a session, sets the refresh cookie. */
  async function completeLogin(user: User, req: FastifyRequest, reply: FastifyReply, isNewUser: boolean) {
    if (user.status !== 'active') throw new AppError(403, 'account_suspended');
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    const { sessionId, refresh } = await startSession(user.id, req.headers['user-agent']);
    const [profile] = await db.select({ userId: farmerProfiles.userId }).from(farmerProfiles).where(eq(farmerProfiles.userId, user.id)).limit(1);
    reply.setCookie(REFRESH_COOKIE, refresh, tokens.refreshCookieOptions(refreshTtlSec));
    return {
      accessToken: await tokens.signAccess(user.id, sessionId, user.role),
      expiresInSec: config.ACCESS_TOKEN_TTL_SEC,
      isNewUser,
      needsOnboarding: !profile,
    };
  }

  /** Finds the account for a verified Google identity, linking or creating it as needed. */
  async function userFromGoogle(id: GoogleIdentity, method: 'google' | 'firebase_google') {
    let [user] = await db.select().from(users).where(eq(users.googleSub, id.sub)).limit(1);
    let isNewUser = false;
    if (!user && id.emailAuthoritative && id.email) {
      // Link to an existing account with the same Google-authoritative email.
      const [byEmail] = await db.select().from(users).where(eq(users.email, id.email)).limit(1);
      if (byEmail && !byEmail.googleSub) {
        [user] = await db.update(users).set({ googleSub: id.sub, updatedAt: new Date() }).where(eq(users.id, byEmail.id)).returning();
        await audit(db, { actorId: user.id, action: 'user.google_linked', targetType: 'user', targetId: user.id, metadata: { method } });
      }
    }
    if (!user) {
      const [taken] = id.email ? await db.select({ id: users.id }).from(users).where(eq(users.email, id.email)).limit(1) : [];
      [user] = await db.insert(users).values({
        googleSub: id.sub,
        email: id.emailVerified && !taken ? id.email : null, // never store an unverified or conflicting address
        displayName: id.name,
      }).returning();
      isNewUser = true;
      await audit(db, { actorId: user.id, action: 'user.registered', targetType: 'user', targetId: user.id, metadata: { method } });
    }
    return { user, isNewUser };
  }

  /** Finds or creates the account for a phone number that has just been proven (OTP or Firebase). */
  async function userFromPhone(phone: string, method: 'phone' | 'firebase_phone') {
    let [user] = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
    let isNewUser = false;
    if (!user) {
      [user] = await db.insert(users).values({ phone }).returning();
      isNewUser = true;
      await audit(db, { actorId: user.id, action: 'user.registered', targetType: 'user', targetId: user.id, metadata: { method } });
    }
    return { user, isNewUser };
  }

  /* Sign in with Google (ID token from Google Identity Services) */
  app.post('/google', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { credential } = z.object({ credential: z.string().min(20).max(4096) }).parse(req.body);
    if (!deps.google) throw new AppError(503, 'google_not_configured', 'Google sign-in is not configured on the server');
    let id;
    try {
      id = await deps.google(credential);
    } catch {
      throw new AppError(401, 'invalid_google_token');
    }
    const { user, isNewUser } = await userFromGoogle(id, 'google');
    return completeLogin(user, req, reply, isNewUser);
  });

  /* Sign in with Firebase Authentication (Google account or phone number verified by Firebase) */
  app.post('/firebase', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { idToken } = z.object({ idToken: z.string().min(20).max(8192) }).parse(req.body);
    if (!deps.firebase) throw new AppError(503, 'firebase_not_configured', 'Firebase sign-in is not configured on the server');
    let id;
    try {
      id = await deps.firebase(idToken);
    } catch {
      throw new AppError(401, 'invalid_firebase_token');
    }
    const { user, isNewUser } = id.provider === 'google'
      ? await userFromGoogle(id.google, 'firebase_google')
      : await userFromPhone(parsePhone(id.phone), 'firebase_phone');
    return completeLogin(user, req, reply, isNewUser);
  });

  /* Request a one-time code */
  app.post('/otp/request', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const body = phoneBody.parse(req.body);
    const phone = parsePhone(body.phone);
    const now = Date.now();

    const recent = await db.select({ createdAt: otpChallenges.createdAt }).from(otpChallenges)
      .where(and(eq(otpChallenges.phone, phone), gte(otpChallenges.createdAt, new Date(now - 3_600_000))))
      .orderBy(desc(otpChallenges.createdAt));
    if (recent.length >= OTP_MAX_PER_HOUR) throw tooMany('otp_hourly_limit');
    if (recent[0] && now - recent[0].createdAt.getTime() < OTP_COOLDOWN_MS) {
      throw new AppError(429, 'otp_cooldown', `Wait ${Math.ceil((OTP_COOLDOWN_MS - (now - recent[0].createdAt.getTime())) / 1000)}s`);
    }

    const code = generateOtp();
    // Invalidate earlier codes for this number so only the newest one works.
    await db.update(otpChallenges).set({ consumedAt: new Date() }).where(and(eq(otpChallenges.phone, phone), isNull(otpChallenges.consumedAt)));
    await db.insert(otpChallenges).values({ phone, codeHash: hashOtp(config.OTP_PEPPER, phone, code), expiresAt: new Date(now + OTP_TTL_MS) });
    await sms.send(phone, smsMessage(code, body.lang));

    return {
      sent: true,
      phone,
      expiresInSec: OTP_TTL_MS / 1000,
      resendInSec: OTP_COOLDOWN_MS / 1000,
      ...(sms.exposesCodes ? { devCode: code, devNotice: 'Development SMS mode: code returned in response, not sent by SMS.' } : {}),
    };
  });

  /* Verify the code and sign in (creating the account on first sign-in) */
  app.post('/otp/verify', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = verifyBody.parse(req.body);
    const phone = parsePhone(body.phone);

    const [challenge] = await db.select().from(otpChallenges)
      .where(and(eq(otpChallenges.phone, phone), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, new Date())))
      .orderBy(desc(otpChallenges.createdAt)).limit(1);
    if (!challenge) throw badRequest('code_expired', 'Request a new code');
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('too_many_attempts');

    if (!safeEqualHex(challenge.codeHash, hashOtp(config.OTP_PEPPER, phone, body.code))) {
      const attempts = challenge.attempts + 1;
      await db.update(otpChallenges).set({ attempts, ...(attempts >= OTP_MAX_ATTEMPTS ? { consumedAt: new Date() } : {}) }).where(eq(otpChallenges.id, challenge.id));
      throw badRequest('invalid_code', `${OTP_MAX_ATTEMPTS - attempts} attempts left`);
    }
    await db.update(otpChallenges).set({ consumedAt: new Date() }).where(eq(otpChallenges.id, challenge.id));

    const { user, isNewUser } = await userFromPhone(phone, 'phone');
    return completeLogin(user, req, reply, isNewUser);
  });

  /* Rotate the refresh token and issue a new access token */
  app.post('/refresh', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (!token) throw new AppError(401, 'no_session');
    const [session] = await db.select().from(sessions).where(eq(sessions.refreshHash, sha256(token))).limit(1);
    if (!session) throw new AppError(401, 'no_session');
    if (session.revokedAt) {
      // A rotated-out token was replayed: treat as theft and end every session for this user.
      await db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, session.userId), isNull(sessions.revokedAt)));
      await audit(db, { actorId: session.userId, action: 'session.refresh_reuse_detected', targetType: 'session', targetId: session.id });
      reply.clearCookie(REFRESH_COOKIE, tokens.refreshCookieOptions());
      throw new AppError(401, 'session_revoked');
    }
    if (session.expiresAt.getTime() < Date.now()) throw new AppError(401, 'session_expired');
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user || user.status !== 'active') throw new AppError(403, 'account_suspended');

    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, session.id));
    const next = await startSession(user.id, req.headers['user-agent']);
    reply.setCookie(REFRESH_COOKIE, next.refresh, tokens.refreshCookieOptions(refreshTtlSec));
    return { accessToken: await tokens.signAccess(user.id, next.sessionId, user.role), expiresInSec: config.ACCESS_TOKEN_TTL_SEC };
  });

  app.post('/logout', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (token) await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.refreshHash, sha256(token)));
    reply.clearCookie(REFRESH_COOKIE, tokens.refreshCookieOptions());
    return { ok: true };
  });
}
