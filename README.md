# Smart Agriculture – Cambodia (កសិកម្មឆ្លាតវៃ)

Khmer-first, mobile-first AI agricultural assistant for Cambodian farmers.

| Phase | Status |
|---|---|
| 1. Design system, navigation, Home, 5 tabs, km/en | ✅ |
| 2. API, PostgreSQL, Google + phone sign-in, roles, farmer profile & consent, privacy controls | ✅ |
| 3A. Crop & livestock records, farm finance, calculators | ✅ |
| 3B. Live weather, farm calendar with repeating tasks & reminders, water management, soil tests | ✅ |
| 3C. Library (offline), officer directory + verification, farmer cases, market prices & listings with moderation, notifications | ✅ |
| Android test APK (GitHub Actions → Releases) | ✅ |
| 4. AI consultant + photo check (Gemini via Firebase AI Logic) | ✅ |
| 5. Admin dashboard, audit log, community with moderation, admin edit/delete, guest accounts | ✅ (Firebase mode) |

```
web/      React + TypeScript + Vite + Tailwind (PWA-ready)
server/   Fastify + Drizzle ORM + PostgreSQL API
docs/     ARCHITECTURE.md, DEPLOYMENT.md
```

## Run locally

```bash
# 1. API  (needs Node 20+; PostgreSQL optional – see below)
cd server
cp .env.example .env            # edit secrets; SMS_PROVIDER=dev for local sign-in
npm install
npm run db:migrate && npm run db:seed   # PostgreSQL. Seed = flagged demo accounts only
npm run dev                     # http://localhost:8080/health

# No PostgreSQL? Set DB_DRIVER=pglite and PGLITE_DIR=./.pglite in .env (embedded Postgres, auto-migrates).

# 2. Web app
cd ../web
cp .env.example .env            # VITE_API_URL=http://localhost:8080
npm install
npm run dev                     # http://localhost:5173
```

**Firebase sign-in** (Google account or phone + SMS sent by Firebase, set up like the Digital Care app) is the main option once the `GOOGLE_SERVICES_JSON` secret and `FIREBASE_PROJECT_ID` are set; Google Identity Services (`GOOGLE_CLIENT_IDS` / `VITE_GOOGLE_CLIENT_ID`) remains as a fallback. See `docs/DEPLOYMENT.md` → *Firebase sign-in*.
Phone sign-in works with any Cambodian mobile number; in `SMS_PROVIDER=dev` the code is shown on screen, labelled "test mode".
Seeded demo accounts (development only): `010 000 001` super admin, `010 000 002` admin, `010 000 003` officer, `010 000 010` demo farmer.

Leave `VITE_API_URL` empty to run the web app alone in demo mode.

## Tests

```bash
cd server && npm test   # 91 tests: auth, OTP limits, sessions, RBAC, ownership, uploads, export/delete, config guards
cd web && npm test      # 54 tests: formatting, i18n parity, journeys incl. sign-in and onboarding
```

## What is real, demo, or waiting on credentials

| Area | Status |
|---|---|
| Accounts, phone sign-in, sessions, roles, farmer profile, consents, tasks, photo uploads, data export, account deletion | **Working** (PostgreSQL) |
| SMS delivery of codes | **Needs an SMS gateway** – dev mode shows the code on screen; production refuses dev mode |
| Firebase mode (no server: Google sign-in + Cloud Firestore) | **Working; needs Firestore created and `firebase/firestore.rules` published** (see docs/DEPLOYMENT.md) |
| Google sign-in (without Firebase) | Working; needs a Google OAuth client ID |
| Crop cycles, animal groups & health events, farm finance (CSV export), calculators | **Working** (Phase 3A) |
| Weather | **Working with Open-Meteo** when `WEATHER_PROVIDER=open-meteo`; otherwise shows "not connected" (never invented). Demo mode shows labelled example figures |
| Farm calendar, repeating tasks, overdue reminders, water sources/pumps/irrigation log, soil tests | **Working** (Phase 3B) |
| Library, officer directory, farmer cases, market prices & listings, in-app notifications | **Working** (Phase 3C). Content appears only after staff review; nothing is pre-filled |
| Push notifications to phones | **Needs Firebase Cloud Messaging credentials** (in-app notifications work now) |
| Tips on Home | Demo content, labelled |
| AI answers, image analysis | Not connected – honest "not connected" state (Phase 4) |
| Officer directory entries | None shown until verified by an admin (Phase 3) |

See `docs/DEPLOYMENT.md` for production setup, environment variables and backups.

## Android test APK
Every push to `main`, `android` or a `phase-*` branch runs `.github/workflows/android-apk.yml`: tests → web build → Capacitor sync → debug APK → **GitHub pre-release** with the `.apk` attached (Releases page). Install on Android 8+ after allowing "install unknown apps".
- With no repository variable set, the APK runs in **demo mode** (no server).
- Set repository variables `APK_API_URL` (your hosted API) and optionally `APK_GOOGLE_CLIENT_ID` to make test builds sign in for real. The API's `CORS_ORIGINS` must then include `https://localhost` (Capacitor's origin); set `COOKIE_SAMESITE=none` too. Native Google and phone sign-in in the APK come from Firebase (secret `GOOGLE_SERVICES_JSON`); test APKs are signed with `web/android/keystore/smartagri-dev.jks` so their SHA-1 never changes.
- Debug-signed builds are for testing only; Play Store builds need a release keystore (stored as GitHub secrets).
