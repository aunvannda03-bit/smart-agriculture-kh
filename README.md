# Smart Agriculture – Cambodia (កសិកម្មឆ្លាតវៃ)

Khmer-first, mobile-first AI agricultural assistant for Cambodian farmers.

| Phase | Status |
|---|---|
| 1. Design system, navigation, Home, 5 tabs, km/en | ✅ |
| 2. API, PostgreSQL, Google + phone sign-in, roles, farmer profile & consent, privacy controls | ✅ |
| 3A. Crop & livestock records, farm finance, calculators | ✅ |
| 3B. Live weather, farm calendar with repeating tasks & reminders, water management, soil tests | ✅ |
| 3C. Agriculture library (offline), officer directory + verification, market listings + moderation, notifications | next |
| 4. AI integration | planned |
| 5. Admin dashboard, community | planned |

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

**Google sign-in** is the main option once you set a Google OAuth client ID (`GOOGLE_CLIENT_IDS` on the server, `VITE_GOOGLE_CLIENT_ID` in the web app; see `docs/DEPLOYMENT.md`).
Phone sign-in works with any Cambodian mobile number; in `SMS_PROVIDER=dev` the code is shown on screen, labelled "test mode".
Seeded demo accounts (development only): `010 000 001` super admin, `010 000 002` admin, `010 000 003` officer, `010 000 010` demo farmer.

Leave `VITE_API_URL` empty to run the web app alone in demo mode.

## Tests

```bash
cd server && npm test   # 81 tests (incl. Google tokens, farm records, finance, weather adapter, soil classes): auth, OTP limits, sessions, RBAC, ownership, uploads, export/delete, config guards
cd web && npm test      # 45 tests (incl. calculator formulas, weather states, calendar): formatting, i18n parity, journeys incl. sign-in and onboarding
```

## What is real, demo, or waiting on credentials

| Area | Status |
|---|---|
| Accounts, phone sign-in, sessions, roles, farmer profile, consents, tasks, photo uploads, data export, account deletion | **Working** (PostgreSQL) |
| SMS delivery of codes | **Needs an SMS gateway** – dev mode shows the code on screen; production refuses dev mode |
| Google sign-in | **Working; needs your Google OAuth client ID** (free, ~10 minutes in Google Cloud Console) |
| Crop cycles, animal groups & health events, farm finance (CSV export), calculators | **Working** (Phase 3A) |
| Weather | **Working with Open-Meteo** when `WEATHER_PROVIDER=open-meteo`; otherwise shows "not connected" (never invented). Demo mode shows labelled example figures |
| Farm calendar, repeating tasks, overdue reminders, water sources/pumps/irrigation log, soil tests | **Working** (Phase 3B) |
| Market prices, tips | Sample/demo data, labelled in the UI (Phase 3C) |
| AI answers, image analysis | Not connected – honest "not connected" state (Phase 4) |
| Officer directory entries | None shown until verified by an admin (Phase 3) |

See `docs/DEPLOYMENT.md` for production setup, environment variables and backups.
