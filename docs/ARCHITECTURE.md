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
| Backend (Phase 2) | Node.js + Fastify + Prisma + PostgreSQL (pgvector for RAG) | Relational schema with migrations, RBAC, audit logs, vector search in one DB |
| Files (Phase 2) | S3-compatible object storage, signed uploads, server-side image resizing | Scalable photo uploads |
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
