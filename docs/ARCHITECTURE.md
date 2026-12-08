# Architecture assessment & plan

## Repository assessment
No existing Smart Agriculture codebase was found (empty workspace; no matching GitHub repo). The healthcare repo
`khmerdigitalcare` was deliberately **not** reused, per the brief. This is a new, standalone product.

## Chosen stack
| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite, Tailwind CSS, lucide icons | Small bundle (~92 KB gzip JS) for low-end Android and slow networks; installable PWA |
| Fonts | Kantumruy Pro (self-hosted via @fontsource) | Readable Khmer, no Google Fonts dependency, works offline; browser fetches only needed subsets |
| i18n | Typed dictionaries (`km` source of truth, `en` must match – enforced by TypeScript + tests); Khmer numerals and dates | Khmer-first by default |
| Backend | Node.js + Fastify 5 + Drizzle ORM + PostgreSQL (pgvector for RAG later) | Relational schema with SQL migrations, RBAC, audit logs; Drizzle is pure TypeScript (no native engine), and the same schema runs on PGlite for tests |
| Files | `FileStorage` interface; local-disk driver now, S3-compatible driver when scaling out | Photos are sniffed by magic bytes, size-limited, owner-only |
| AI (Phase 4) | Server-side provider abstraction (`AiProvider` interface), RAG over approved documents | Keys never reach the browser; sources cited |
| Offline (Phase 3) | Service worker + IndexedDB for guides and farmer records, queued sync | Rural connectivity |

## Frontend structure (`web/src`)
```
components/ui/        Button, Card, Badge, DemoBadge, IconTile, SectionHeader, ProgressBar, Toggle,
                      Segmented, Chip, Skeleton, ListRow, EmptyState, ErrorState, Notice, ConfirmDialog, farm icons
components/layout/    AppShell (bottom nav <768px, icon rail 768–1023px, sidebar ≥1024px), PageHeader, LanguageSwitch
components/illustrations/ FarmScene (SVG rice paddies + sugar palms)
features/home|assistant|scanner|farm|more/   screens
data/                 demo.ts (all demo, flagged), provinces.ts (25 areas), modules.ts (status registry)
i18n/                 km.ts, en.ts, I18nProvider
lib/                  format (Khmer numerals/dates), storage (safe localStorage), speech (voice in/TTS), AppState
```

## Screen map
- **Home** `/` – greeting, demo notice, AI ask bar (+voice), 8 quick actions, today's tasks, crop/livestock status, weather, officers, urgent report, tips
- **AI Consultant** `/assistant` – chat, suggested questions, photo attach, voice input, safety banner, clear-conversation confirm
- **Scanner** `/scan?mode=crop|animal|identify` – mode picker, camera/upload, crop/species, stage, symptoms, duration, urgent escalation, result + next steps
- **My Farm** `/farm?tab=overview|crops|livestock|tasks` – profile, AI-consent toggle, farm facts, crops, livestock, task manager
- **More** `/more` – all 15 modules with honest status badges
  - `/weather` (demo), `/market` (sample), `/officers` (25 provinces, verified-only), `/report`, `/settings`, `/planned/:id`

## Phase plan
1. ✅ Design system, navigation, Home, 5 tabs, km/en, demo content
2. Backend API, PostgreSQL schema & migrations, auth (phone OTP), RBAC, farmer profile & consent, data export/delete
3. Core modules: calendar, water, soil, calculators, livestock/aquaculture, finance, library (offline), officers directory + verification workflow, market listings + moderation, notifications, weather provider
4. AI integration: provider abstraction, RAG with cited sources, crop/livestock/identification image analysis, escalation rules
5. Admin dashboard, community & moderation, analytics, audit logs, hardening, deployment & backups

## Phase 2: API, accounts and privacy

### Data model (`server/src/db/schema.ts`, migration `server/drizzle/0000_init.sql`)
| Table | Purpose |
|---|---|
| `users` | phone (E.164, unique), name, language, role, status, `is_demo` flag |
| `otp_challenges` | HMAC of the code (never the code), expiry, attempt counter |
| `sessions` | SHA-256 of the refresh token, expiry, revocation |
| `farmer_profiles` | **farmer-provided facts only**: province, district, commune, land area, farming types, water sources, GPS (only with consent) |
| `consents` | append-only history per consent type and policy version |
| `farm_tasks`, `uploads` | owned by a user; every query filters by owner |
| `audit_logs` | admin and security actions; actor set to NULL on account deletion so history survives without personal data |

AI suggestions and expert-verified information will live in separate tables (Phase 3/4), never mixed into `farmer_profiles`.

### Authentication
0. **Google (primary)** – `POST /api/v1/auth/google` with the ID token from Google Identity Services; verified server-side (signature via Google JWKS, issuer, audience, expiry). Accounts keyed on `sub`; linked by email only where Google is authoritative.
1. `POST /api/v1/auth/otp/request` – Cambodian numbers only (`012 345 678`, `+855…`); 60 s resend cooldown, 5 codes/hour per number, IP rate limits.
2. `POST /api/v1/auth/otp/verify` – 6-digit code, 5 minutes, 5 attempts; creates the account on first sign-in.
3. Access token: 15-minute JWT (HS256) held in memory by the app. Refresh token: opaque, httpOnly cookie scoped to `/api/v1/auth`, rotated on every use; replaying an old one revokes all of that user's sessions.
4. Every authenticated request re-reads role, status and session from the database, so suspension, role changes and sign-out apply immediately.

### Roles and permissions (`server/src/lib/rbac.ts`)
| Role | Permissions |
|---|---|
| farmer | `self:read`, `self:write` |
| officer | + `cases:respond` |
| moderator | + `content:moderate` |
| admin | + `users:read`, `users:manage`, `audit:read`, `directory:verify`, `knowledge:manage` |
| super_admin | all |

Admins can only manage users and assign roles strictly below their own; nobody can change their own role. Every change is audited.

### API surface (`/api/v1`)
`auth/otp/request`, `auth/otp/verify`, `auth/refresh`, `auth/logout` ·
`GET/PATCH/DELETE me`, `POST me/onboarding`, `PUT me/profile`, `POST me/consents`, `GET me/export`, `me/tasks` (CRUD), `me/uploads` (POST/GET/DELETE) ·
`GET admin/users`, `PATCH admin/users/:id/role`, `PATCH admin/users/:id/status`, `GET admin/audit-logs` · `GET /health`

### Web app
`AuthProvider` decides between **demo** (no account, device-only data, always used when `VITE_API_URL` is empty) and **signed in** (API data). Routes: `/welcome` → `/onboarding` (farmers without a profile; everyone must accept terms) → app. Data & Privacy (`/privacy`): consents, download my data, delete account (type phone to confirm), sign out. Users & roles (`/admin/users`) appears only with `users:read`.

## Phase 3A: farm records, finance and calculators

### Tables (migration `0002_farm_records_finance.sql`)
| Table | Notes |
|---|---|
| `plots` | named fields with area and soil |
| `crop_cycles` | crop (farmer's own words), variety, area, planned/growing/harvested/failed, planting and harvest dates, yield |
| `animal_groups` | species, name, breed, head count (`CHECK >= 0`), pond area for fish/shrimp |
| `animal_events` | vaccination, treatment, illness, death, birth, purchase, sale, weight, feed, water quality, note. Births and purchases add to the head count; deaths and sales subtract. Applied in a transaction and reversed when an event is deleted. The farmer's own words are recorded; the app never suggests medicines or doses. |
| `transactions` | income/expense, 15 categories, **integer** amounts (whole riel or US cents), `KHR`/`USD` never converted, optional link to a crop cycle or animal group |

### API (`/api/v1/me`)
`plots`, `crop-cycles`, `animal-groups`, `animal-groups/:id/events`, `animal-events/:id`, `transactions` (CRUD) · `finance/summary?from&to&cropCycleId` (totals per currency, by category, by crop) · `finance/export.csv` (UTF-8 with BOM for Khmer in Excel; cells starting with `= + - @` are neutralised against formula injection).
Every query filters by the signed-in user; links to plots, crops or groups must belong to the same user (`invalid_reference` otherwise).

### Calculators (`web/src/lib/calculators.ts`, client-side, work offline and in demo mode)
Land area (rectangle, triangle, m² ↔ ha) · seed · fertilizer (`product = target × area ÷ nutrient%`) · irrigation (`1 mm × 1 ha = 10 m³`, pump hours) · feed · profit (revenue, margin, per-hectare, break-even price).
Rates (seed, nutrient target, feed per animal) are always entered by the farmer from a label, soil test or officer, and each calculator shows its formula and a warning.

## Phase 3B: weather, calendar, water, soil

- **Weather** (`server/src/lib/weather.ts`): `WeatherProvider` interface, Open-Meteo adapter (Cambodia time zone, 7 past + 7 forecast days, 24 h hourly), 30-minute cache, and rule-based general guidance (rain → postpone spraying; wind ≥ 15 km/h → no spraying; ≥ 35 °C → heat care; ≥ 50 mm/day → drainage; dry week → check water). `GET /api/v1/me/weather` returns data with source, fetch time and location basis; `503 weather_not_configured` and `502 weather_unavailable` are shown honestly in the app.
- **Calendar & reminders**: tasks have a date, time, type, optional crop link and `daily`/`weekly` repeat. Completing a repeating task creates the next copy. A month view marks tasks, overdue days and crop planting/harvest dates; Home shows today's tasks and an overdue reminder. Push notifications arrive with the Notifications module (3C).
- **Water** (migration `0003`): water sources, pumps/irrigation equipment (flow, power), irrigation log. Volume is either entered or **estimated** as hours × pump flow and flagged as an estimate; 30-day totals; rainfall from the forecast. Sensor (IoT) integration can plug in later.
- **Soil**: lab results stored as reported (N, P, K kept with the lab's units). The app interprets only pH (USDA soil-survey reaction classes, 1:1 water method) and salinity (saturated-paste EC: saline above 4 dS/m, preferably below 2). Other EC methods are not classified. Crop-specific advice waits for the approved knowledge base (Phase 4).

## Phase 3C: library, officers & cases, market, notifications

- **Library** (`documents`, `bookmarks`): staff write drafts → submit → a **different** staff member approves (four-eyes, audited). Editing approved text sends it back to review. Farmers see approved documents only, with publisher, publication and review dates. "Save to read offline" keeps a copy on the phone that opens without a connection.
- **Officer directory** (`officers`): entries created by staff with a recorded verification source, published only after a second administrator verifies them; any edit (e.g. new phone number) needs re-verification. An entry can be linked to the officer's app account (by their sign-in phone).
- **Farmer cases** (`cases`, `case_messages`): farmers send problems to officers of their province (urgent types flagged and show the 119 line). Officers covering that province (verified, linked entries) see an inbox, reply and set status; farmers see the thread. Access is limited to the farmer, covering officers and administrators.
- **Market** (`market_prices`, `listings`, `listing_reports`): prices only as staff-entered records with source, source type and date (latest per product and market). Listings need moderation before they appear, expire after 30 days, are limited to 5 per seller per day, hide the seller's phone unless they opt in, and three independent reports send a listing back to review.
- **Notifications** (`notifications`, `notification_prefs`): in-app notifications for case replies and status, new cases (officers) and moderation results, rendered in the reader's language; per-type preferences and quiet hours. Push delivery (FCM) will reuse the same table.
- **Resilience**: an app-wide error boundary plus per-page and per-widget boundaries, so a failing component never blanks the Android app.
