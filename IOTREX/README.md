# IOTREX — Digital Farm Intelligence & Digital Farm Twin

Farm boundaries, zones, satellite and weather intelligence, crop diagnosis, and farm finances in one app. It works without any hardware; field sensors are optional.

## Run it

From the repository root:

```bash
npm --prefix IOTREX ci
npm --prefix IOTREX/server ci
npm run dev
```

Open http://localhost:5173/. Services that are not installed yet are skipped with a message that says how to install them.

| Service | Folder | Port |
|---|---|---|
| Web app | `IOTREX/` | 5173 |
| API | `IOTREX/server/` | 4000 |
| AI workers | `IOTREX/ai-workers/` | 8000 |

Copy `.env.example` to `.env` in `IOTREX/` and `IOTREX/server/` to connect Supabase. Apply every file in `supabase/migrations/` in order.

The AI workers need Python 3.11 and the model files in `ai-workers/weights/`, which are not in git.

## AI Agents

**Farm Intelligence → AI Agents** runs a farm check. IOTREX Core plans the work, the Weather, Crop Case, Water and Finance agents read the farm data through tools, and Core writes one report. Approving an action adds the watering or field task to the app. The tab also shows input, output and thinking tokens and latency for every agent.

1. Create a key at https://aistudio.google.com/ and set `GEMINI_API_KEY` in `IOTREX/server/.env`. Never put it in a `VITE_` variable.
2. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `IOTREX/server/.env`, and `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `IOTREX/.env`. The agents need a logged-in user.
3. Restart with `npm run dev`.

One check makes about 10 Gemini requests. `AGENT_RUNS_PER_DAY` limits checks for the whole server. The code is in `server/src/modules/agents/`; names, ID details, zone and farm names, and coordinates are never sent to Gemini.

## Languages and voice

The app has English and 30 Indian languages; the list is in `server/src/lib/languages.ts`. Choose one with the globe button or in Settings.

- **Page texts:** Hindi and Marathi menus are written by hand (`src/i18n/hi.ts`, `mr.ts`). All other texts are translated by Gemini the first time someone opens a page in that language, and saved in `server/translations/`. Commit those files to ship them; a wrong translation can be corrected there. Hosts such as Render lose files that are not committed when they restart.
- **After changing English texts:** run `npm run i18n:extract` in `IOTREX/`. Only texts in that list are translated, so names and numbers a farmer typed are never sent.
- **Voice:** the device's own voice is used when it has one for the language, otherwise Gemini speaks. Languages without speech recognition in the browser are recorded and written down by Gemini.
- **Limits:** `VOICE_REQUESTS_PER_DAY` and `TRANSLATION_REQUESTS_PER_DAY` in `server/.env`.

## Test it

```bash
npm test
```

For the AI workers, run `.venv/bin/python -m pytest` in `IOTREX/ai-workers/`.

## Phase 0 Architecture & Planning Documentation
- [PROJECT_OVERVIEW.md](./docs/PROJECT_OVERVIEW.md) — Repository audit, product vision, digital farm twin & 6 domains
- [SYSTEM_ARCHITECTURE.md](./docs/SYSTEM_ARCHITECTURE.md) — 7-layer master data flow & 8 Mermaid pipeline diagrams
- [DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) — Complete 14-domain Supabase PostgreSQL + PostGIS schema
- [API_SPECIFICATION.md](./docs/API_SPECIFICATION.md) — Versioned `/api/v1` REST contracts, AI Inference contract & job state machines
- [AI_MODEL_ARCHITECTURE.md](./docs/AI_MODEL_ARCHITECTURE.md) — 12 specialised AI models, evidence provenance & explanation engine
- [SATELLITE_PIPELINE.md](./docs/SATELLITE_PIPELINE.md) — IO Sentinel (CDSE STAC v1, farm-level cloud masking, NDVI/NDRE)
- [GEOSPATIAL_ARCHITECTURE.md](./docs/GEOSPATIAL_ARCHITECTURE.md) — MapLibre GL JS, PostGIS, 16 layers, 6 modes & 5 area states
- [UI_UX_DESIGN_SYSTEM.md](./docs/UI_UX_DESIGN_SYSTEM.md) — Visual identity, semantic tokens, 16-page routes & 32+ components
- [SECURITY_PLAN.md](./docs/SECURITY_PLAN.md) — Supabase Auth, RBAC, RLS tenant isolation, private storage & audit logs
- [DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) — Controlled Phases 0–16 & First vs Advanced Release matrix
- [TESTING_PLAN.md](./docs/TESTING_PLAN.md) — Unit, geospatial, integration, 22-step E2E & real-farm validation
- [IMPLEMENTATION_STATUS.md](./docs/IMPLEMENTATION_STATUS.md) — Living implementation checklist (`REAL / SIMULATED / PLANNED / UNAVAILABLE`)
