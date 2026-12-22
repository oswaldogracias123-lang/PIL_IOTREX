# IOTREX — Development Roadmap (Phases 0–16)

## 1. Phased Execution Plan (Part 34)
Proceed strictly phase by phase. Verify build, lint, browser rendering, and tests after each phase before starting the next.

| Phase | Scope | Primary Deliverable |
|---|---|---|
| **Phase 0** | Repository audit, product separation, 12 architecture docs | Complete technical blueprint & checklist |
| **Phase 1** | IOTREX React + TypeScript + Vite + Tailwind v4 + shadcn/ui + ReactBits + Aceternity shell, semantic tokens, 16-page sidebar/header, responsive drawers, `DataFreshness`, `EvidenceTraceability`, auth/onboarding layouts | Consistent working application shell |
| **Phase 2** | Node/Express/TS modular monolith + Supabase Auth, PostgreSQL + PostGIS migrations, RLS policies, profiles & preferences | Secure authenticated data foundation |
| **Phase 3** | My Farms + Digital Farm Map (MapLibre GL JS), PostGIS boundary drawing/validation/versioning, virtual sections, crop assignment | Working digital farm twin |
| **Phase 4** | Dashboard (Page 01) + Crop Management (Page 04), farm selector, crop cycles, growth stages, activity timeline, Farm Intelligence Snapshot & Coverage | Functional farm overview |
| **Phase 5** | Optional Field Sensor Integration Adapter (Scenario A standalone + Scenario B permissioned read-only sensors & location history) | Optional hardware bridge |
| **Phase 6** | Weather Intelligence (Page 08) via Open-Meteo provider adapter, caching, historical storage, weather-risk rules | Working weather intelligence |
| **Phase 7** | Soil Intelligence (Page 07): upload, PaddleOCR worker, layout/unit extraction, mandatory farmer verification UI, soil history | Working document intelligence |
| **Phase 8** | IO Sentinel (Preview Farms tab): CDSE STAC v1 adapter, farm-level SCL cloud mask, NDVI (10m) & NDRE (20m), historical compare, scheduler | Working satellite pipeline |
| **Phase 9** | Drone Intelligence (Preview Farms tab): single/batch uploads, quality gate, EXIF/GeoTIFF georeferencing, honest unlocated fallback | Drone observation pipeline |
| **Phase 10** | Computer Vision Worker: U-Net vegetation segmentation, colour/texture/gap features, statistical anomaly detection, `ai_model_registry` | Initial image intelligence |
| **Phase 11** | Geographical Anomaly Engine: mask→PostGIS polygons, section intersection, 5 area states, evidence fusion, alert deduplication & inspection lifecycle | Geographical inspection alerts |
| **Phase 12** | IO Crop Doctor (Page 06 Tab 1): quality gate, crop/symptom/disease/pest models, contextual reasoning, structured report & unknown states | Initial Crop Doctor |
| **Phase 13** | Crop Risk Prediction (Page 06 Tab 2): transparent 5-rule engine (water stress, waterlogging, veg change, nutrient, irrigation) + explanation engine | Working decision-support engine |
| **Phase 14** | Farm Operations (Pages 09–12): Farm Activities, Irrigation Management, Expense Management (INR), Harvest & Revenue | Complete farm-management suite |
| **Phase 15** | Reports & History (Pages 13–16): Farm Analytics (Recharts), Farm History timeline, Notifications inbox, Settings & Profile, CSV/Excel/PDF exports | Reporting & account environment |
| **Phase 16** | Security, RLS isolation tests, integration tests, 22-step E2E workflow, offline inspection sync, real-farm validation prep | Release candidate |

---

## 2. First Release vs. Advanced Release Scope (Part 31)
- **First Release:** All 16 pages, Auth + RLS, MapLibre + PostGIS boundaries/sections, Crop cycles, Optional field-sensor read-only adapter, Open-Meteo Weather, Soil OCR + mandatory verification, Sentinel-2 NDVI/NDRE + farm cloud masking, Drone RGB upload + U-Net segmentation, Statistical anomaly detection + 5 area states + rule-based alerts, Initial validated Crop Doctor + transparent 5-rule Risk Engine, Full Operations/Finance/Analytics/History.
- **Advanced Release:** Orthomosaics & calibrated multispectral drone models, crop-specific segmentation & YOLO plant counting, evidence-fusion ML, XGBoost/LightGBM/time-to-event risk models trained on expert-verified outcomes, multi-user RBAC invitation UI, SMS/WhatsApp alert channels.

---

## 3. Environment & Credentials Policy
Every external dependency (`SUPABASE_*`, `REDIS_URL`, `CDSE_CLIENT_*`, `SHADCNIO_TOKEN`, `SENSOR_API_URL`) will be documented in `.env.example` with clean unconfigured UI states — never hardcoded or fabricated.
