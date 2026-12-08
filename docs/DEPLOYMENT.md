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

## Firebase mode — no server to host (like the Digital Care app)

When `VITE_API_URL` is empty and Firebase is configured, the app needs **no server**: people sign in with
Google through Firebase Authentication and their data lives in **Cloud Firestore**. Every screen still calls
the same API; `web/src/lib/cloud/backend.ts` answers it from Firestore on the phone. Weather comes straight
from Open-Meteo. The **security rules** (`firebase/firestore.rules`) are the access control — roles, privacy
between farmers, officers' provinces, four-eyes approval — and CI tests them on the Firestore emulator.

One-time setup in the Firebase console (project `smart-agriculture-463bb`):
1. **Firestore:** Build → Firestore Database → *Create database*, location `asia-southeast1` (Singapore),
   production mode.
2. **Rules:** Firestore → *Rules* → paste the whole of `firebase/firestore.rules` → *Publish*.
   (Or `npx firebase-tools deploy --only firestore:rules` from the repo root.) Publish again whenever the file changes.
3. **Sign-in methods:** Authentication → Sign-in method → enable **Google** and **Anonymous** (guests: "Use
   without an account" gives a real account so every feature works; the guest can link Gmail later and keep
   their data). **Then download `google-services.json` again** — it only contains the Web OAuth client that
   Google sign-in needs after Google is enabled and the SHA-1 is added — and update the secret.
4. **Android app** `kh.smartagri.app` with the SHA-1 below, and the `GOOGLE_SERVICES_JSON` secret (next section).
5. *Optional but recommended:* add a **Web app** in Project settings and set repository variables
   `FIREBASE_WEB_API_KEY` and `FIREBASE_WEB_APP_ID` from its config (public values). Without them the APK uses
   the Android app's key.

6. **AI consultant (Phase 4):** Build → **AI Logic** → *Get started* → choose the **Gemini Developer API**
   (it has a free tier and works on the Spark plan). No API key goes into the app: requests go through the
   Firebase project, as in Digital Care. The model (default `gemini-3.5-flash`, with fallbacks) and the
   questions per farmer per day (default 20) are set by the super admin in the app (Admin → AI settings) and
   stored in `app_config/ai`.
7. **App Check:** register the apps, but keep **enforcement off** while testing sideloaded APKs — enforced App
   Check refuses sign-in, Firestore and Gemini for any build without a valid token. To test with enforcement
   on, create a debug token (App Check → Apps → ⋮ → *Manage debug tokens* → *Add*, any UUID) and save the same
   value as the repository secret `APPCHECK_DEBUG_TOKEN`; test APKs then send it. For the Play Store release,
   switch the app to Play Integrity (and the website to reCAPTCHA Enterprise, `VITE_RECAPTCHA_ENTERPRISE_KEY`).

**PDF upload to Google Drive (admins):** enable the Google Drive API once for the project:
https://console.cloud.google.com/apis/library/drive.googleapis.com?project=smart-agriculture-463bb → *Enable*.
The app asks the admin's Google account for the `drive.file` permission (only files the app creates), uploads
the PDF to a "Smart Agriculture (app files)" folder in the admin's Drive, shares it "anyone with the link can
view" and stores the link. Pasting a link still works.

**Photos and PDFs on the free plan:** cooperative and officer photos are shrunk on the phone and stored with
the record in Firestore. Library PDFs are linked, not uploaded: put the PDF in Google Drive (share "Anyone with
the link") or use the publisher's URL. Firebase Storage uploads would need the paid Blaze plan.

The owner's Google address (`aunvannda06@gmail.com`, as in Digital Care; set in `firebase/firestore.rules` and
`VITE_OWNER_EMAIL`) becomes **super admin** on first sign-in. Everyone else starts as a farmer; the super admin
gives staff roles in the app (Admin → Users). Phone-number sign-in is not offered in this mode (Firebase SMS
needs the paid Blaze plan). Firestore's free (Spark) quota covers a pilot.

## Firebase sign-in with a server (optional)

Firebase Authentication signs farmers in with the Google account already on their phone, or with a phone
number and a 6-digit SMS code that **Firebase sends** (so no separate SMS gateway contract is needed).
The app only receives a Firebase ID token; the API verifies it against Google's published Firebase keys
(signature, issuer, audience = project ID, expiry) and opens its own session. Data stays in PostgreSQL.

1. **Firebase project.** `smart-agriculture-463bb` (project number 768385249362; Android app ID `1:768385249362:android:3435b33424edce2348af8b`). It is separate from KhmerWrite and Digital Care.
2. **Android app.** Project settings → *Add app* → Android, package name `kh.smartagri.app`.
   Add the signing fingerprints of `web/android/keystore/smartagri-dev.jks` (every test APK is signed with it):
   - SHA-1 `E9:23:9E:35:00:4B:26:45:7E:68:AA:83:BD:21:DB:7F:C5:3C:6F:19`
   - SHA-256 `C4:BB:B9:BA:D5:4F:E5:40:5A:CF:D7:32:98:79:B6:95:5B:32:68:65:77:50:0C:27:C8:06:DE:88:4B:CD:84:B3`
   Download `google-services.json`.
3. **Sign-in methods.** Authentication → Sign-in method → enable **Google** and **Phone**. For phone, Firebase's free
   SMS quota is small; Cambodia (+855) must be allowed under *SMS region policy*. Add test numbers there for QA.
4. **GitHub secret.** Repository → Settings → Secrets and variables → Actions → *New repository secret*
   `GOOGLE_SERVICES_JSON` = the whole file content. CI writes it into the build; it is never committed
   (`web/android/.gitignore`). CI refuses a file without the `kh.smartagri.app` app.
5. **API.** Set `FIREBASE_PROJECT_ID=smart-agriculture-463bb`. For the Android app also set
   `COOKIE_SAMESITE=none`, `COOKIE_SECURE=true` and add `https://localhost` to `CORS_ORIGINS`.
6. **Web (optional).** Project settings → *Add app* → Web, then set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
   `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` and add the site's domain under Authentication → Settings →
   *Authorized domains*. These are public identifiers, not secrets.

Without `GOOGLE_SERVICES_JSON` the APK is built without the native Firebase plugin and falls back to the other
sign-in methods. CI also runs a *firebase-build-check* job that compiles the app with a placeholder config,
so a broken Firebase build is caught even before the secret exists.

The committed keystore is a **development key** (password `smartagri-dev`), as in Digital Care. For a Play Store
release, create a private key and pass it through `SA_KEYSTORE_FILE`, `SA_KEYSTORE_PASSWORD`, `SA_KEY_ALIAS`,
`SA_KEY_PASSWORD`, and register its SHA-1 in Firebase too.

## Google sign-in without Firebase (Google Identity Services)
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

## SMS gateway (only when Firebase phone sign-in is not used)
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
