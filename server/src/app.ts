import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import { ZodError } from 'zod';
import type { Config } from './config';
import type { Db } from './db/client';
import { AppError } from './lib/core';
import type { FileStorage, SmsProvider } from './lib/services';
import type { GoogleVerifier } from './lib/google';
import type { FirebaseVerifier } from './lib/firebase';
import type { WeatherProvider } from './lib/weather';
import { fieldRoutes } from './modules/field/routes';
import { libraryRoutes, notificationRoutes } from './modules/hub/library';
import { officerRoutes } from './modules/hub/officers';
import { marketRoutes } from './modules/hub/market';
import { makeGuard, TokenService, type RequireAuth } from './plugins/auth';
import { authRoutes } from './modules/auth/routes';
import { meRoutes } from './modules/me/routes';
import { adminRoutes } from './modules/admin/routes';
import { farmRoutes } from './modules/farm/routes';

export interface AppDeps {
  config: Config;
  db: Db;
  sms: SmsProvider;
  storage: FileStorage;
  google: GoogleVerifier | null;
  firebase: FirebaseVerifier | null;
  weather: WeatherProvider | null;
  tokens: TokenService;
  requireAuth: RequireAuth;
}

export async function buildApp(opts: { config: Config; db: Db; sms: SmsProvider; storage: FileStorage; google?: GoogleVerifier | null; firebase?: FirebaseVerifier | null; weather?: WeatherProvider | null }): Promise<FastifyInstance> {
  const { config } = opts;
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 256 * 1024,
    logger: config.LOG_LEVEL === 'silent' ? false : {
      level: config.LOG_LEVEL,
      // Never log credentials, cookies or OTP codes.
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
  });

  const tokens = new TokenService(config);
  const deps: AppDeps = { ...opts, google: opts.google ?? null, firebase: opts.firebase ?? null, weather: opts.weather ?? null, tokens, requireAuth: makeGuard(opts.db, tokens) };

  app.decorateRequest('auth', null);
  await app.register(helmet);
  await app.register(cors, { origin: config.corsOrigins, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(cookie);
  await app.register(rateLimit, { max: config.RATE_LIMIT_GLOBAL_PER_MIN, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: config.UPLOAD_MAX_MB * 1024 * 1024, files: 1, fields: 5 } });

  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message });
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'validation_error', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, 'unhandled error');
      return reply.code(500).send({ error: 'internal_error' });
    }
    return reply.code(status).send({ error: (err as FastifyError).code?.toLowerCase() ?? 'request_error', message: err.message });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found' }));

  app.get('/health', { config: { rateLimit: false } }, async () => {
    await opts.db.execute(sql`select 1`);
    return { status: 'ok', sms: opts.sms.name, google: !!opts.google, firebase: !!opts.firebase, weather: opts.weather?.name ?? null };
  });

  await app.register(async (api) => {
    await api.register((r) => authRoutes(r, deps), { prefix: '/auth' });
    await api.register((r) => meRoutes(r, deps), { prefix: '/me' });
    await api.register((r) => farmRoutes(r, deps), { prefix: '/me' });
    await api.register((r) => fieldRoutes(r, deps), { prefix: '/me' });
    await api.register((r) => notificationRoutes(r, deps), { prefix: '/me' });
    await api.register((r) => libraryRoutes(r, deps));
    await api.register((r) => officerRoutes(r, deps));
    await api.register((r) => marketRoutes(r, deps));
    await api.register((r) => adminRoutes(r, deps), { prefix: '/admin' });
  }, { prefix: '/api/v1' });

  return app;
}
