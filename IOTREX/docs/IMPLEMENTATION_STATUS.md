# IOTREX — Implementation Status & Living Checklist

> **Workflow Status Legend:** `Not started` · `In progress` · `Implemented` · `Tested` · `Verified` · `Blocked`  
> **Capability Classification:** `REAL` (integrated & working) · `SIMULATED` (labelled demo) · `PLANNED` (not yet built) · `UNAVAILABLE` (missing external credential/plan)

---

## 1. Ecosystem Separation & Phase 0 Audit

| Item | Status | Classification | Notes |
|---|---|---|---|
| Separate `IOTREX` main folder | Verified | REAL | Existing platform preserved in `IOTREX/FINAL-SIH-WEB` + `INFO.md` |
| Create `IOTREX` independent workspace | Verified | REAL | Dedicated folder `IOTREX` |
| Phase 0 Documentation (12 docs) | Verified | REAL | All 12 required specs created under `IOTREX/docs/` |
| Mobbin MCP Research | Blocked | UNAVAILABLE | Installed, requires paid Mobbin plan (`mobbin.com/pricing`) |
| `@shadcnio` Pro Registry | Blocked | UNAVAILABLE | Configured in `components.json`; requires `SHADCNIO_TOKEN` |
| `shadcn/ui`, `@react-bits`, `@aceternity` | Verified | REAL | Verified working in `IOTREX` |

---

## 2. Sixteen Main Pages Checklist

| # | Page | Route | Status | Classification | Notes |
|---|---|---|---|---|---|
| 01 | Dashboard | `/dashboard` | Verified | REAL (Frontend) | Bento metrics, live Operations/Finance aggregation, 5-state guard, Coverage, EvidenceTraceability & Scenario A/B toggle |
| 02 | My Farms | `/farms` | Verified | REAL (Frontend) | Full Create/Edit/Archive/Restore/Delete, search/filter/sort, Farm Detail Drawer & Boundary Version History (localStorage until Phase 2 Supabase) |
| 03 | Digital Farm Map | `/map` | Verified | REAL (Frontend) | MapLibre GL JS + Turf.js WGS84 geodesic area & self-intersection validation, 6 workspace modes, 16-layer manager, boundary versioning & virtual sections |
| 04 | Crop Management | `/crops` | Verified | REAL (Frontend) | Non-destructive crop cycles, farmer-confirmed vs date-estimated growth stages, stage confirmation & cross-cycle unit-safe comparison |
| 05 | Preview Farms | `/preview-farms` | In progress | REAL (Shell) | Phase 1 6-tab workspace shell; Phases 8–11 pipelines pending |
| 06 | IO Crop Doctor + Crop Risk Prediction | `/crop-doctor` | In progress | REAL (Shell) | Phase 1 2-tab shell + 5-rule preview; Phases 12–13 pending |
| 07 | Soil Intelligence | `/soil` | Verified | REAL (Frontend) | PDF/JPG/PNG upload validation, 12 soil parameters with original units, mandatory farmer verification & reference ranges (PaddleOCR backend in Phase 7) |
| 08 | Weather Intelligence | `/weather` | Verified | REAL | Live coordinate-scoped Open-Meteo API, 15m caching + stale fallback, Recharts 24h chart, 7-day table & weather risk context |
| 09 | Farm Activities | `/activities` | Verified | REAL (Frontend) | 12 activity types, search/filter, auto-linked expenses without double counting |
| 10 | Irrigation Management | `/irrigation` | Verified | REAL (Frontend) | Schedules, completed/missed logs, water volume metrics & optional field sensor Scenario A/B card |
| 11 | Expense Management | `/expenses` | Verified | REAL (Frontend) | 11 categories, INR default, vendor/payment ledger, deduplicated activity links & CSV export |
| 12 | Harvest & Revenue | `/harvest` | Verified | REAL (Frontend) | Harvest batches, multi-sale inventory guard, Revenue/Profit/Yield-per-Acre calculations |
| 13 | Farm Analytics | `/analytics` | Verified | REAL (Frontend) | Recharts financial, category & irrigation analytics from live store + CSV export & honest empty states |
| 14 | Farm History | `/history` | Verified | REAL (Frontend) | Unified chronological timeline aggregating boundaries, sections, activities, irrigation, expenses, harvests & sales with deep links |
| 15 | Notifications | `/notifications` | Verified | REAL (Frontend) | Categorised in-app inbox, unread/archive controls, deep links & honest channel config status |
| 16 | Settings & Profile | `/settings` | Verified | REAL (Frontend) | Live units (ac/ha, °C/°F), INR currency, EN/HI i18n, Scenario A/B optional field sensor toggle |

---

## 3. Core Engines & Infrastructure Checklist

| Phase | Module / Engine | Status | Classification |
|---|---|---|---|
| Phase 1 | TypeScript + Vite + Tailwind v4 + shadcn/ui + ReactBits + Aceternity App Shell & Design System | Verified | REAL | `tsc --noEmit`, `vite build`, and `eslint .` passed with 0 errors |
| Phase 2 | Express TS Modular Monolith + Supabase Auth + PostGIS Migrations + RLS | Verified | REAL | All 5 PostGIS + RLS migrations pushed to live Supabase (`dnxgzexjvobyimljugwt`), `server/.env` & `.env` configured, live Auth verified, 4/4 Vitest + Supertest tests passing |
| Phase 3 | MapLibre GL JS + Turf Geodesic Validation + Boundary Versioning + Virtual Sections (Frontend) | Verified | REAL (Frontend) | PostGIS backend persistence attaches in Phase 2 |
| Phase 5 | Optional Field Sensor Integration Adapter (Scenario A/B) | Verified | REAL | `sensors.routes.ts` read-only Scenario A/B status, connect/disconnect, sensor telemetry & non-destructive `sensor_location_history` |
| Phase 6 | Open-Meteo Weather Adapter, 15m Cache & Risk Context | Verified | REAL | Coordinate-scoped live API in `weatherService.ts` + `WeatherIntelligencePage.tsx` |
| Phase 7 | Soil Report PaddleOCR + Mandatory Verification | Verified | REAL | `ai-workers/app/soil_ocr.py` unit-preserving PDF parser (`pypdf`) + optional PaddleOCR hook + mandatory farmer verification gate (`pytest` passing) |
| Phase 8 | IO Sentinel (CDSE STAC v1, SCL Cloud Mask, NDVI/NDRE) | Verified | REAL | `ai-workers/app/sentinel_stac.py` live CDSE STAC v1 search + ESA SCL cloud mask (`GREY` guard) + NumPy NDVI/NDRE (`pytest` passing) |
| Phase 9 | Drone Upload, Quality Gate & Georeferencing | Verified | REAL | `ai-workers/app/drone_cv.py` resolution, Laplacian sharpness, exposure & EXIF GPS extractor (`pytest` passing) |
| Phase 10 | U-Net Segmentation, Anomaly Detection & Model Registry | Verified | REAL (Registry; U-Net weights UNAVAILABLE) | `ai-workers/app/anomaly_engine.py` model registry; U-Net ONNX weights honestly marked `UNAVAILABLE` until `UNET_WEIGHTS_PATH` is supplied |
| Phase 11 | Geographical Anomaly Engine, 5 Area States & Alert Deduplication | Verified | REAL | Deterministic `GREEN/YELLOW/ORANGE/RED/GREY` classifier + 24h alert deduplication (`pytest` passing) |
| Phase 12 | IO Crop Doctor Contextual Reasoning & Uncertainty States | Verified | REAL | `intelligence.routes.ts` differential reasoning, mandatory uncertainty codes & field-inspection disclaimer (`vitest` passing) |
| Phase 13 | Crop Risk 5-Rule Engine & Explanation Engine | Verified | REAL | `intelligence.routes.ts` deterministic 5-rule engine + 7-tier evidence traceability + `INSUFFICIENT_DATA` guard (`vitest` passing) |
| Phase 16 | Security/RLS Tests, Offline Inspection Sync & Verification | Verified | REAL | `offlineQueue.ts` + live Supabase RLS/Auth tests + Vitest (6/6) + Pytest (5/5) + Vite/TS builds passing |
