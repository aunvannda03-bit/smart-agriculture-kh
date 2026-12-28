import { z } from 'zod';

// All configuration comes from environment variables, validated at startup.
// Secrets never reach the browser: the web app only knows the public API URL.
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().positive().default(8080),
    DB_DRIVER: z.enum(['pg', 'pglite']).default('pg'),
    DATABASE_URL: z.string().optional(),
    PGLITE_DIR: z.string().optional(), // omit for in-memory (tests)
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    OTP_PEPPER: z.string().min(16, 'OTP_PEPPER must be at least 16 characters'),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    SMS_PROVIDER: z.enum(['dev', 'none']).default('none'),
    // OAuth client ID(s) from Google Cloud Console; comma-separated (web, later Android). Empty = Google sign-in off.
    GOOGLE_CLIENT_IDS: z.string().default(''),
    // Firebase project ID (Project settings → General). Set = sign-in with Firebase Auth (Google + phone SMS) is on.
    FIREBASE_PROJECT_ID: z.string().regex(/^[a-z0-9-]{4,40}$/, 'Firebase project IDs are lowercase letters, digits and dashes').optional().or(z.literal('')),
    // Weather: 'none' keeps the "not connected" state; 'open-meteo' calls Open-Meteo (key only for commercial use).
    WEATHER_PROVIDER: z.enum(['none', 'open-meteo']).default('none'),
    WEATHER_API_KEY: z.string().optional(),
    WEATHER_BASE_URL: z.string().url().optional(), // self-hosted Open-Meteo; empty = Open-Meteo's public API
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    COOKIE_SECURE: bool.default('true'),
    // 'none' is needed when the Android app (origin https://localhost) talks to the API on another domain.
    COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
    TRUST_PROXY: bool.default('false'),
    UPLOAD_DIR: z.string().default('./uploads'),
    UPLOAD_MAX_MB: z.coerce.number().positive().max(20).default(5),
    RATE_LIMIT_GLOBAL_PER_MIN: z.coerce.number().int().positive().default(300),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .superRefine((c, ctx) => {
    if (c.DB_DRIVER === 'pg' && !c.DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL is required when DB_DRIVER=pg' });
    }
    if (c.COOKIE_SAMESITE === 'none' && !c.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SAMESITE'], message: 'COOKIE_SAMESITE=none requires COOKIE_SECURE=true' });
    }
    if (c.NODE_ENV === 'production') {
      // The dev SMS provider returns codes in API responses: never allowed in production.
      if (c.SMS_PROVIDER === 'dev') ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'SMS_PROVIDER=dev is not allowed in production' });
      if (c.DB_DRIVER !== 'pg') ctx.addIssue({ code: 'custom', path: ['DB_DRIVER'], message: 'Use DB_DRIVER=pg in production' });
      if (!c.COOKIE_SECURE) ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'COOKIE_SECURE must be true in production' });
    }
  });

export type Config = z.infer<typeof schema> & { corsOrigins: string[]; googleClientIds: string[] };

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${msg}`);
  }
  const list = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);
  return { ...parsed.data, corsOrigins: list(parsed.data.CORS_ORIGINS), googleClientIds: list(parsed.data.GOOGLE_CLIENT_IDS) };
}
