# IOTREX — Project Overview & Phase 0 Repository Audit

> **Parent Ecosystem:** IOTREX  
> **Product:** IOTREX — Digital Farm Intelligence & Digital Farm Twin SaaS  
> **Current Phase:** Phase 0 — Repository Audit & Technical Planning  

---

## 1. Phase 0 Repository Audit

### 1.1 Workspace Structure
The repository now has one product folder, `IOTREX/` (called `IOFARMS/` until December 2026). The separate hardware dashboard `IOGREEN/` and the original `IOTREX/` web platform were removed; both remain in git history.

### 1.2 Reusable Assets & Capabilities Identified in the Removed Projects
- **UI Registry Setup:** Tailwind CSS v4 (`@tailwindcss/vite`), `shadcn/ui`, `@react-bits` (`https://reactbits.dev/r/{name}.json`), `@aceternity` (`https://ui.aceternity.com/registry/{name}.json`), `@shadcnio` (`https://www.shadcn.io/r/{name}.json`, requires `SHADCNIO_TOKEN`).
- **Mobbin MCP:** Installed (`mobbin_mobbin`), requires paid Mobbin plan (`UNAVAILABLE` until upgraded).
- **External API & Hardware Reference (`INFO.md`):** Preserves MongoDB Atlas, legacy Supabase (`cuszmxwcvujmlsskiqby.supabase.co`), Open-Meteo, AGMARKNET, and optional field-sensor contracts for the **Main Node** (Rain Sensor, Water Pump relay, optional Turbidity / TDS / pH probes) and **STM32 Sub-Main Nodes** (Capacitive Soil Moisture v0.2, DHT11, MQ135, MQ2). No Raspberry Pi or dedicated camera feed is used — camera input is captured directly via phone camera or laptop webcam.
- **No Existing IOTREX Backend/Database:** Backend was previously removed; IOTREX will be built cleanly on **Node.js + Express + TypeScript** (modular monolith) + **Supabase PostgreSQL + PostGIS + Auth + Storage** + **Python FastAPI AI Workers**.

### 1.3 Target Dependencies for IOTREX (Phase 1+)
- **Frontend:** `react`, `react-dom`, `typescript`, `vite`, `tailwindcss`, `@tailwindcss/vite`, `react-router-dom`, `@tanstack/react-query`, `zod`, `react-hook-form`, `maplibre-gl`, `@mapbox/mapbox-gl-draw` (or MapLibre Draw / Terra Draw), `@turf/turf`, `recharts`, `lucide-react`, `motion`, `clsx`, `tailwind-merge`, `class-variance-authority`, `i18next`, `react-i18next`.
- **Main Backend (Phase 2+):** `express`, `typescript`, `@supabase/supabase-js`, `pg`, `zod`, `bullmq`, `ioredis`, `pino`, `helmet`, `cors`.
- **AI Workers (Phase 7–13):** `fastapi`, `uvicorn`, `pydantic`, `rasterio`, `shapely`, `pyproj`, `pystac-client`, `opencv-python-headless`, `torch`, `ultralytics`, `scikit-learn`, `paddleocr`, `celery` / `redis`.

---

## 2. Product Identity & Philosophy

**Core Loop:**
`OBSERVE → ANALYSE → LOCATE → ASSESS → NOTIFY → INSPECT → INVESTIGATE → LEARN`

**Three Core Engines:**
1. **Farm Observation Engine:** Satellite (Sentinel-2), Drone uploads, Weather (Open-Meteo), Soil reports (OCR + verification), optional field-sensor telemetry, farmer inspections.
2. **Agricultural Intelligence Engine:** Vegetation segmentation (U-Net), crop/disease/pest vision, anomaly detection, historical comparison, Crop Doctor contextual reasoning, Crop Risk Prediction, evidence fusion.
3. **Farmer Action Engine:** Geographical anomaly alerts, mobile-first inspection lifecycle, investigation reports, operational ledgers, analytics, and immutable farm history.

---

## 3. Optional Field Sensors

IOTREX must work fully without hardware (Scenario A). When a farmer connects sensors (Scenario B), readings are read-only.

---

## 4. Digital Farm Twin & Six Logical Domains

1. **Domain A — Spatial:** Farms, versioned boundaries, virtual sections, PostGIS polygons, soil sample points, sensor locations (historical), irrigation assets, anomaly polygons.
2. **Domain B — Agricultural:** Crop catalog, varieties, non-destructive crop cycles, planting dates, farmer-confirmed vs estimated growth stages, harvests.
3. **Domain C — Environmental:** Open-Meteo weather observations/forecasts, soil laboratory reports, optional field-sensor moisture/water readings.
4. **Domain D — Observation:** Sentinel-2 catalogue items, drone flights/uploads, ground/inspection photos, image quality reports, capture timestamps.
5. **Domain E — Intelligence:** NDVI/NDRE rasters, U-Net masks, anomaly candidates, affected areas, evidence records, Crop Doctor investigations, risk assessments.
6. **Domain F — Operational:** Farm activities, irrigation schedules/records, expenses (INR default), harvest & sales records, notifications, chronological farm history.

### Farm Intelligence Snapshot & Coverage
- **Farm Intelligence Snapshot:** Immutable point-in-time record answering *"What did IOTREX know about this farm on date X?"* — explicitly flagging missing/stale sources without silently merging incompatible dates.
- **Farm Intelligence Coverage (%):** Measures data completeness (boundary, crops, satellite, drone, soil, weather, optional sensors, history). **Strictly separated from crop health** — 100% coverage does not imply healthy crops, and low coverage does not imply unhealthy crops.
