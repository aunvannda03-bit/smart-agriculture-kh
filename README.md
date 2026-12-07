# Smart Agriculture – Cambodia (កសិកម្មឆ្លាតវៃ)

Khmer-first, mobile-first AI agricultural assistant for Cambodian farmers.
**Status: Phase 1 complete** – design system, navigation, Home dashboard, five main tabs, Khmer/English switching, clearly-labelled demo content.

## Quick start
```bash
cd web
npm install
npm run dev          # http://localhost:5173
npm test             # 15 tests (formatting, i18n parity, provinces, core journeys)
npm run build        # production build -> web/dist (static, deploy to any CDN)
npm run build:single # one self-contained HTML file -> web/dist-single (shareable preview)
```
Requires Node 20+.

## What is real vs demo (Phase 1)
| Area | Status |
|---|---|
| Navigation, layouts, language switch, text size, task checklist, add/delete tasks, AI consent toggle, chat UI, photo capture, symptom intake, officers province browser, urgent-report guidance | **Working** (state stored on the device) |
| Farmer profile, crops, livestock, tasks, tips | **Demo data** – labelled "ទិន្នន័យសាកល្បង" in the UI |
| Weather figures | **Demo** – no provider connected; UI says so |
| Market prices | **Sample data** – labelled, with a "do not trade" warning |
| AI answers, image analysis | **Not connected** – UI shows an honest "not connected" state; arrives in Phase 4 via a server-side provider |
| Officer names/phone numbers | **None shown** – only after admin verification (Phase 3) |

No API keys exist in this frontend. All future secrets live on the server (see `.env.example`).

See `docs/ARCHITECTURE.md` for the architecture assessment, screen map and phase plan.
