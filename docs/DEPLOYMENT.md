# Deployment, configuration and backups

## Overview
- **Web app** (`web/`): static files after `npm run build` → `web/dist`. Host on any CDN or static host (Cloudflare Pages, Netlify, S3+CloudFront, Nginx). Configure SPA fallback: unknown paths serve `index.html`.
- **API** (`server/`): one Node.js 20+ process. `npm ci && npm run build` → `node dist/index.js`. Runs behind HTTPS (reverse proxy or platform TLS).
- **Database**: PostgreSQL 14+ (16 tested). Managed PostgreSQL recommended (automated backups, point-in-time recovery).
- **Photos**: `UPLOAD_DIR` on a persistent volume. Moving to object storage (S3-compatible) means adding a `FileStorage` driver; the interface is in `server/src/lib/services.ts`.

Recommended layout: `app.example.kh` (web) and `api.example.kh` (API) on the same registrable domain, so the refresh cookie (`SameSite=Lax`) works.

## Production checklist
1. Create the database and a dedicated role:
   ```sql
   CREATE USER smart_agri WITH PASSWORD '…';
   CREATE DATABASE smart_agri OWNER smart_agri;
   ```
2. Set environment variables (below). Generate secrets with `openssl rand -base64 48`.
3. Run migrations before starting a new version: `npm run db:migrate:prod` (after `npm run build`). Migrations are plain SQL in `server/drizzle/`; review them in code review.
4. Start: `NODE_ENV=production node dist/index.js`. Health check: `GET /health` (also checks the database).
5. Build the web app with `VITE_API_URL=https://api.example.kh npm run build` and deploy `web/dist`.
6. **Do not run `db:seed` in production** (it refuses). Create the first super admin by signing in once, then:
   ```sql
   UPDATE users SET role = 'super_admin' WHERE phone = '+855XXXXXXXX';
   ```
   Every later role change goes through the app and is audited.

## Environment variables (API)
| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` enables safety checks |
| `DATABASE_URL` | yes | `postgresql://user:pass@host:5432/db?sslmode=require` |
| `DB_DRIVER` | – | `pg` (production). `pglite` = embedded Postgres for local dev/tests only |
| `JWT_SECRET` | yes | ≥ 32 chars. Rotating it invalidates access tokens (refresh still works) |
| `OTP_PEPPER` | yes | ≥ 16 chars. Rotating it invalidates codes in flight only |
| `SMS_PROVIDER` | yes | `none` until a gateway adapter exists. `dev` is refused in production |
| `CORS_ORIGINS` | yes | Exact web origin(s), comma-separated |
| `COOKIE_SECURE` | – | Must be `true` in production (enforced) |
| `TRUST_PROXY` | – | `true` behind a proxy so rate limits see real client IPs |
| `UPLOAD_DIR`, `UPLOAD_MAX_MB` | – | Persistent volume; default 5 MB per photo |
| `ACCESS_TOKEN_TTL_SEC`, `REFRESH_TOKEN_TTL_DAYS` | – | Defaults 900 s / 30 days |
| `RATE_LIMIT_GLOBAL_PER_MIN`, `LOG_LEVEL` | – | Defaults 300 / `info` |

The web app has one variable: `VITE_API_URL` (public). No secret ever goes into the web build.

## Google sign-in (the main way farmers sign in)
Most Android phones already have a Google (Gmail) account, so this is the primary sign-in; phone OTP is the fallback.
1. In [Google Cloud Console](https://console.cloud.google.com/) create a project → **APIs & Services → OAuth consent screen**: app name "Smart Agriculture", support email, privacy-policy URL; scopes `openid`, `email`, `profile` only. Publish the app (no Google review is needed for these basic scopes).
2. **Credentials → Create credentials → OAuth client ID → Web application.** Under *Authorized JavaScript origins* add every web origin, e.g. `https://app.example.kh` and `http://localhost:5173` for development. No redirect URI is needed (popup flow).
3. Put the client ID in **both** places: `GOOGLE_CLIENT_IDS` (server) and `VITE_GOOGLE_CLIENT_ID` (web build). It is public; there is no client secret in this flow.
4. Check `GET /health` reports `"google": true`.

How it works: Google's button returns an ID token; the server verifies its signature against Google's published keys, the issuer, the audience (your client ID) and expiry. Accounts are keyed on Google's stable `sub`. An existing account is linked by email only when Google is authoritative for that address (`@gmail.com` or a verified Workspace domain).

## Weather (Open-Meteo)
1. Decide the licence: Open-Meteo's public API is free for **non-commercial** use. For a commercial service, buy an API key (`WEATHER_API_KEY`; requests then go to `customer-api.open-meteo.com`) or self-host Open-Meteo and set `WEATHER_BASE_URL`.
2. Set `WEATHER_PROVIDER=open-meteo`. Check `GET /health` shows `"weather": "Open-Meteo"`.
3. Location used: the farm's GPS point only when the farmer granted location consent, otherwise the provincial town of their province. The app shows which, plus the source and fetch time.
4. Results are cached for 30 minutes per ~1 km cell in the API process; run Redis if you scale to several API instances.
5. **Official alerts** (floods, storms) are not provided by Open-Meteo. Field guidance in the app is labelled general guidance; connect an official national source before presenting warnings.

Note: the adapter is tested against Open-Meteo's documented response format. The development sandbox used to build it could not reach the internet, so verify one live call after deployment.

## SMS gateway (fallback sign-in)
Codes are generated, hashed and rate-limited server-side; only delivery is missing. To connect a provider:
1. Choose a gateway with reliable delivery to Cambodian networks (Cellcard, Smart, Metfone) and Khmer Unicode SMS support.
2. Implement `SmsProvider.send(phone, message)` in `server/src/lib/services.ts` (a small HTTPS call), add its credentials as env vars, and add a value to `SMS_PROVIDER` in `server/src/config.ts`.
3. Khmer SMS uses UCS-2 encoding (70 characters per segment); the Khmer message is ~2 segments. Budget accordingly or send the shorter English text.

## Backups and recovery
- **Database**: enable daily automated backups with ≥ 14 days retention and point-in-time recovery on the managed service. For self-hosted PostgreSQL:
  ```bash
  pg_dump --format=custom --no-owner "$DATABASE_URL" > smart_agri_$(date +%F).dump   # nightly, keep 14+ copies off-site, encrypted
  pg_restore --clean --no-owner -d "$DATABASE_URL" smart_agri_YYYY-MM-DD.dump         # restore
  ```
- **Photos**: back up `UPLOAD_DIR` (or enable versioning on the object-storage bucket) on the same schedule.
- **Test restores** quarterly into a staging database and run `GET /health` plus a sign-in.
- **Deleted accounts**: deletion is immediate in the live database; backups expire it within the retention window. State this in the privacy policy.

## Logging and privacy
- Logs are JSON (pino). Authorization headers, cookies and Set-Cookie are redacted; OTP codes are never logged; admin lists mask phone numbers.
- Audit log (`audit_logs`) records registrations, exports, role changes, suspensions, refresh-token reuse and self-deletions.

## Security notes
- Helmet security headers, strict CORS, request size limit (256 KB JSON), per-route rate limits, zod validation on every input.
- Photos: magic-byte check (JPEG/PNG/WebP only), size limit, random server-generated file names, served only to their owner with `nosniff`.
- Refresh-token rotation with reuse detection; sessions checked on every request.
