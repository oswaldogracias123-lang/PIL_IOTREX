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

**Farm Intelligence → AI Agents** runs a farm check. The Weather, Crop Case, Water and Finance agents each get their own farm data, and IOTREX Core settles conflicts and writes one report. For a question, Core first picks only the agents it needs. Code works out the watering decisions from the log and the forecast; the agents explain them. Approving an action adds the watering or field task to the app. The tab also shows input, output and thinking tokens and latency for every agent.

1. Create a key at https://aistudio.google.com/ and set `GEMINI_API_KEY` in `IOTREX/server/.env`. Never put it in a `VITE_` variable.
2. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `IOTREX/server/.env`, and `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `IOTREX/.env`. The agents need a logged-in user.
3. Restart with `npm run dev`.

A full check makes 5 Gemini requests and uses about 6,000 tokens; a single question about 3 requests and 3,000 tokens. `AGENT_RUNS_PER_DAY` limits checks for the whole server. The code is in `server/src/modules/agents/`; names, ID details, zone and farm names, and coordinates are never sent to Gemini.

## Languages and voice

The app has English, Hindi and Marathi; the list is in `server/src/lib/languages.ts`. Choose one with the globe button or in Settings.

- **Page texts:** menus are in `src/i18n/hi.ts` and `mr.ts`, all other texts in `src/i18n/pages/hi.json` and `mr.json`. They are part of the app, so no AI or server is needed. A text without a translation stays in English.
- **After changing English texts:** run `npm run i18n:extract` in `IOTREX/`, then add the new texts to both JSON files. `npm test` names the ones that are missing. Texts that stay in English on purpose are in `src/i18n/pages/keptInEnglish.json`.
- **Voice:** Gemini speaks in every language, starting after about two seconds. When Gemini cannot answer, the device's own voice takes over.
- **Limit:** `VOICE_REQUESTS_PER_DAY` in `server/.env`.

## WhatsApp

Farmers can ask the assistant in a WhatsApp chat, in English, Hindi or Marathi. It uses Meta's official WhatsApp Cloud API and answers text messages. The code is in `server/src/modules/whatsapp/`.

1. At https://developers.facebook.com/apps create an app with the WhatsApp use case. **API Setup** shows a test number, its phone number ID and an access token. The test number only writes to phones you add there, and the token shown there expires after a day; create a system user token for longer use.
2. Fill in the five `WHATSAPP_` values in `server/.env` and restart. The app secret is under **App settings > Basic**; the verify token is any long random text you choose.
3. Meta must reach the server over public HTTPS. Use the deployed API, or a tunnel to port 4000.
4. In the WhatsApp **Configuration** page set the callback URL to `https://YOUR-SERVER/api/v1/whatsapp/webhook`, enter the same verify token, and subscribe to the `messages` field.
5. In the app open **Alerts & Notifications**, tap **Connect WhatsApp** and send the message that is already typed.

The app sends new farm figures to the server while it is open. The server keeps them with the phone number in `server/.data/`, which is not in git; on a host without a permanent disk, farmers have to connect again after a new deployment. STOP in the chat, or **Disconnect WhatsApp** in the app, deletes them. WhatsApp questions have their own daily limit of `ASSISTANT_QUESTIONS_PER_DAY`.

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
