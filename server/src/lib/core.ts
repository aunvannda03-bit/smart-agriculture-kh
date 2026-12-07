import crypto from 'node:crypto';

/* ---------------- Errors ---------------- */
export class AppError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}
export const badRequest = (code: string, msg?: string) => new AppError(400, code, msg);
export const unauthorized = (code = 'unauthorized') => new AppError(401, code);
export const forbidden = (code = 'forbidden') => new AppError(403, code);
export const notFound = (code = 'not_found') => new AppError(404, code);
export const tooMany = (code = 'too_many_requests') => new AppError(429, code);

/* ---------------- Cambodian phone numbers ---------------- */
/**
 * Normalise a Cambodian phone number to E.164 (+855XXXXXXXX).
 * Accepts "012 345 678", "0971234567", "85512345678", "+855 12 345 678".
 * National significant number: 8 or 9 digits, not starting with 0.
 */
export function normalizeCambodianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let nsn: string;
  if (/^\+855\d+$/.test(digits)) nsn = digits.slice(4);
  else if (/^00855\d+$/.test(digits)) nsn = digits.slice(5);
  else if (/^855\d+$/.test(digits)) nsn = digits.slice(3);
  else if (/^0\d+$/.test(digits)) nsn = digits.slice(1);
  else return null;
  if (nsn.startsWith('0')) nsn = nsn.slice(1); // "+855 012..." written with the trunk zero
  if (!/^[1-9]\d{7,8}$/.test(nsn)) return null;
  return `+855${nsn}`;
}

/** "+85512345678" -> "+855 12 *** 678" for logs and admin lists. */
export function maskPhone(e164: string): string {
  const nsn = e164.replace('+855', '');
  return `+855 ${nsn.slice(0, 2)} *** ${nsn.slice(-3)}`;
}

/** "sopheap.chan@gmail.com" -> "so***@gmail.com" */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}***@${domain ?? ''}`;
}

/* ---------------- Crypto helpers ---------------- */
export function generateOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}
export function hashOtp(pepper: string, phone: string, code: string): string {
  return crypto.createHmac('sha256', pepper).update(`${phone}:${code}`).digest('hex');
}
export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
export function newRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}
export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}
