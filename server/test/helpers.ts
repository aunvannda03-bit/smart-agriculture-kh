import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config';
import { migrateDb, openDb, type DbHandle } from '../src/db/client';
import { users, type Role } from '../src/db/schema';
import { LocalDiskStorage, type SmsProvider } from '../src/lib/services';
import { buildApp } from '../src/app';
import type { GoogleVerifier } from '../src/lib/google';
import type { FirebaseVerifier } from '../src/lib/firebase';
import type { WeatherProvider } from '../src/lib/weather';

/** Captures codes instead of sending SMS, like a real gateway would deliver them to the phone. */
export class CaptureSms implements SmsProvider {
  readonly name = 'capture';
  readonly exposesCodes = false;
  sent: { phone: string; message: string }[] = [];
  async send(phone: string, message: string) { this.sent.push({ phone, message }); }
  lastCode(phone: string): string {
    const m = [...this.sent].reverse().find((s) => s.phone === phone);
    const code = m?.message.match(/\d{6}/)?.[0];
    if (!code) throw new Error(`no code sent to ${phone}`);
    return code;
  }
}

export interface TestCtx { app: FastifyInstance; handle: DbHandle; sms: CaptureSms; uploadDir: string; close: () => Promise<void> }

export async function createTestApp(opts: { google?: GoogleVerifier | null; firebase?: FirebaseVerifier | null; weather?: WeatherProvider | null } = {}): Promise<TestCtx> {
  const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sa-uploads-'));
  const config = loadConfig({
    NODE_ENV: 'test', DB_DRIVER: 'pglite', JWT_SECRET: 'test-secret-test-secret-test-secret!!',
    OTP_PEPPER: 'test-pepper-123456', COOKIE_SECURE: 'false', LOG_LEVEL: 'silent', UPLOAD_DIR: uploadDir, UPLOAD_MAX_MB: '1',
  });
  const handle = await openDb(config);
  await migrateDb(handle, 'pglite');
  const sms = new CaptureSms();
  const app = await buildApp({ config, db: handle.db, sms, storage: new LocalDiskStorage(uploadDir), google: opts.google ?? null, firebase: opts.firebase ?? null, weather: opts.weather ?? null });
  return {
    app, handle, sms, uploadDir,
    close: async () => { await app.close(); await handle.close(); await fs.rm(uploadDir, { recursive: true, force: true }); },
  };
}

export interface Session { token: string; cookie: string; userId: string; phone: string; auth: Record<string, string> }

/** Full OTP sign-in; optionally set a role directly in the DB to arrange permission tests. */
export async function signIn(ctx: TestCtx, phone: string, role?: Role): Promise<Session> {
  const req = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/otp/request', payload: { phone } });
  if (req.statusCode !== 200) throw new Error(`otp request failed: ${req.body}`);
  const e164 = req.json().phone as string;
  const ver = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/otp/verify', payload: { phone, code: ctx.sms.lastCode(e164) } });
  if (ver.statusCode !== 200) throw new Error(`verify failed: ${ver.body}`);
  const cookie = ver.cookies.find((c) => c.name === 'sa_refresh')!;
  const [u] = await ctx.handle.db.select().from(users).where(eq(users.phone, e164));
  if (role) await ctx.handle.db.update(users).set({ role }).where(eq(users.id, u.id));
  const token = ver.json().accessToken as string;
  return { token, cookie: `sa_refresh=${cookie.value}`, userId: u.id, phone: e164, auth: { authorization: `Bearer ${token}` } };
}

/** Build a multipart body by hand (inject has no FormData support). */
export function multipartBody(file: Buffer, filename: string, fields: Record<string, string> = {}) {
  const boundary = '----satest' + Math.random().toString(16).slice(2);
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
  parts.push(file, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
