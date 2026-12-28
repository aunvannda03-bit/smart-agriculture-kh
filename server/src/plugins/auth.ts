import { SignJWT, jwtVerify } from 'jose';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { Db } from '../db/client';
import { sessions, users, type Role } from '../db/schema';
import { forbidden, unauthorized } from '../lib/core';
import { can, type Permission } from '../lib/rbac';
import type { Config } from '../config';

export interface AuthContext { userId: string; sessionId: string; role: Role; phone: string | null; email: string | null }

declare module 'fastify' {
  interface FastifyRequest { auth: AuthContext | null }
}

export const REFRESH_COOKIE = 'sa_refresh';
const ISSUER = 'smart-agri-kh';

export class TokenService {
  private key: Uint8Array;
  constructor(private config: Config) {
    this.key = new TextEncoder().encode(config.JWT_SECRET);
  }
  async signAccess(userId: string, sessionId: string, role: Role): Promise<string> {
    return new SignJWT({ sid: sessionId, role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.config.ACCESS_TOKEN_TTL_SEC}s`)
      .sign(this.key);
  }
  async verifyAccess(token: string): Promise<{ userId: string; sessionId: string }> {
    const { payload } = await jwtVerify(token, this.key, { issuer: ISSUER, algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw new Error('bad token');
    return { userId: payload.sub, sessionId: payload.sid };
  }
  refreshCookieOptions(maxAgeSec?: number) {
    return {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: this.config.COOKIE_SAMESITE,
      path: '/api/v1/auth',
      ...(maxAgeSec !== undefined ? { maxAge: maxAgeSec } : {}),
    };
  }
}

/**
 * Builds a preHandler that authenticates the bearer token and, optionally, checks a permission.
 * Role and status are read from the database on every request, so suspensions, role changes and
 * logouts take effect immediately rather than when the token expires.
 */
export function makeGuard(db: Db, tokens: TokenService) {
  return function requireAuth(permission?: Permission): preHandlerAsyncHookHandler {
    return async function (req: FastifyRequest, _reply: FastifyReply) {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) throw unauthorized();
      let claims: { userId: string; sessionId: string };
      try {
        claims = await tokens.verifyAccess(header.slice(7));
      } catch {
        throw unauthorized('invalid_token');
      }
      const [row] = await db
        .select({ id: users.id, role: users.role, status: users.status, phone: users.phone, email: users.email })
        .from(users)
        .innerJoin(sessions, eq(sessions.userId, users.id))
        .where(and(eq(users.id, claims.userId), eq(sessions.id, claims.sessionId), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
        .limit(1);
      if (!row) throw unauthorized('session_ended');
      if (row.status !== 'active') throw forbidden('account_suspended');
      if (permission && !can(row.role, permission)) throw forbidden('missing_permission');
      req.auth = { userId: row.id, sessionId: claims.sessionId, role: row.role, phone: row.phone, email: row.email };
    };
  };
}
export type RequireAuth = ReturnType<typeof makeGuard>;
