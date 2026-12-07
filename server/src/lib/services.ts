import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db/client';
import { auditLogs } from '../db/schema';
import { AppError, maskPhone } from './core';

/* ---------------- Audit log ---------------- */
export async function audit(
  db: Db,
  entry: { actorId: string | null; action: string; targetType?: string; targetId?: string; metadata?: Record<string, unknown> },
): Promise<void> {
  await db.insert(auditLogs).values({
    actorId: entry.actorId,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    metadata: entry.metadata ?? {},
  });
}

/* ---------------- SMS ---------------- */
export interface SmsProvider {
  readonly name: string;
  /** True when the code is returned to the client instead of being sent (development only). */
  readonly exposesCodes: boolean;
  send(phone: string, message: string): Promise<void>;
}

/** Development provider: logs a masked notice and lets the API return the code. Refused in production by config. */
export class DevSmsProvider implements SmsProvider {
  readonly name = 'dev';
  readonly exposesCodes = true;
  constructor(private log: (msg: string) => void) {}
  async send(phone: string): Promise<void> {
    this.log(`[dev-sms] OTP generated for ${maskPhone(phone)} (returned in API response, not sent)`);
  }
}

/** Used until a real SMS gateway adapter is configured: sign-in fails loudly instead of pretending. */
export class NotConfiguredSmsProvider implements SmsProvider {
  readonly name = 'none';
  readonly exposesCodes = false;
  async send(): Promise<void> {
    throw new AppError(503, 'sms_not_configured', 'No SMS provider is configured on the server');
  }
}

export function smsMessage(code: string, lang: 'km' | 'en'): string {
  return lang === 'km'
    ? `លេខកូដផ្ទៀងផ្ទាត់ កសិកម្មឆ្លាតវៃ របស់អ្នកគឺ ${code}។ កុំចែករំលែកលេខកូដនេះជាមួយអ្នកណាម្នាក់។`
    : `Your Smart Agriculture verification code is ${code}. Do not share this code with anyone.`;
}

/* ---------------- File storage ---------------- */
export interface FileStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

/** Local-disk storage for development and single-server deployments. Keys are server-generated, never user input. */
export class LocalDiskStorage implements FileStorage {
  constructor(private root: string) {}
  private resolve(key: string): string {
    if (!/^[a-z0-9/-]+\.(jpg|png|webp)$/.test(key)) throw new Error('invalid storage key');
    return path.join(this.root, key);
  }
  async put(key: string, data: Buffer) {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data, { mode: 0o600 });
  }
  async get(key: string) { return fs.readFile(this.resolve(key)); }
  async remove(key: string) { await fs.rm(this.resolve(key), { force: true }); }
}

export function newStorageKey(userId: string, ext: 'jpg' | 'png' | 'webp'): string {
  return `${userId}/${crypto.randomUUID()}.${ext}`;
}

/** Identify an image by its magic bytes; the client-declared MIME type is not trusted. */
export function sniffImage(buf: Buffer): { mime: string; ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}
