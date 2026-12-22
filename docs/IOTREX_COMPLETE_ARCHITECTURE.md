# IOTREX Unified Platform — Complete Engineering, AI Models, Stack Rationale & Farmer-Impact Whitepaper

**Unified Entry Point:** `http://localhost:5173/`  
**Platforms Unified:** **IOTREX Web** (Brand & Product Chooser) · **IOGREEN** (Hardware, Edge IoT & Kisan Console) · **IOTREX** (Satellite, GIS & Digital Farm Twin)  
**Document Scope:** End-to-end architecture, technology stack justification, AI/CV/geospatial model internals, Express & FastAPI APIs, dual-schema Supabase database design, hardware topology, voice/offline accessibility, and concrete farmer benefits.

> **December 2026:** the former `IOFARMS` app is now `IOTREX`. The `IOGREEN` hardware dashboard and the original IOTREX website were removed from the repository. Sections about IOGREEN describe that removed product and are kept for reference; the code is in git history. The PDF version of this document was not updated.

---

## 1. Executive Summary & The Real-World Problem We Solve

Agricultural technology frequently fails Indian smallholder and mid-sized farmers because existing solutions suffer from four systemic flaws:

1. **Fragmented Silos:** Farmers are forced to switch between one app for weather, another for mandi prices, paper PDFs for Soil Health Cards, and separate hardware apps for pump control—none of which share farm boundaries or crop context.
2. **Prohibitive Hardware Cost:** Commercial agricultural weather stations cost ₹40,000–₹1,50,000+, making precision sensing financially impossible for farmers cultivating 0.5–5 acres.
3. **Rural Connectivity Fragility:** Cloud-only dashboards freeze or fail completely in low-4G villages, leaving irrigation pumps unprotected and critical alerts undelivered.
4. **Inaccessible AI & GIS:** Standard satellite segmentation models merge neighboring Indian smallholder plots into one blob, while English-only scientific charts (*NDVI, EC, dS/m, VPD*) confuse non-technical users.

### How IOTREX Solves All Four Simultaneously

IOTREX unifies **micro-scale in-field IoT (IOGREEN)** and **macro-scale satellite/GIS intelligence (IOTREX)** behind **one single URL (`http://localhost:5173/`)**:

- **IOGREEN (Inside the Farm, Second-by-Second):** Monitors soil moisture, ambient temperature, humidity, air quality (ppm), smoke/gas (MQ2), irrigation water pH/TDS/turbidity, rain detection, and water pump relays using a **₹750 Main Node + modular STM32 Zone Sub-Nodes** (no Raspberry Pi, no dedicated camera stream). Plant/pest imaging uses the **farmer's phone camera or laptop webcam directly**, paired with the **Kisan Hub** market/profit console.
- **IOTREX (Above the Farm, Spatial & Agronomic):** Builds a **Digital Farm Twin** with one-tap AI boundary extraction (FTW India U-Net + SAM 2.1), zone subdivision, pixel-level vegetation/thermal/moisture heatmaps, ESA Sentinel-2 spectral indices, a 5-rule agronomic risk engine, Soil Health Card OCR, and crop/finance ledgers.

---

## 2. Services

`npm run dev` at the repository root runs `scripts/dev-all.mjs`, which starts three services:

| Service | Directory | Port | Runtime & Framework | Primary Responsibility |
| :--- | :--- | :--- | :--- | :--- |
| **1. IOTREX Web** | `IOTREX/` | `5173` | Vite 6 + React 19 (TS) | Digital Farm Twin app; proxies `/api` and `/ai-workers` so other devices on the network work |
| **2. IOTREX API v1** | `IOTREX/server/` | `4000` | Express 4 + TypeScript | REST API (`/api/v1/*`) with Zod validation, Helmet, CORS, and 5-rule agronomic risk engine |
| **3. AI & Geospatial Workers** | `IOTREX/ai-workers/` | `8000` | FastAPI + Uvicorn (Python) | PyTorch, FTW U-Net, SAM 2.1, MobileNetV2, YOLO11, OpenCV, `pypdf`, and Copernicus CDSE STAC client |

---

## 3. Complete Technology Stack & Engineering Rationale

### 3.1 Frontend Stack Decisions

| Layer | Choice | Why Chosen Over Alternatives | How It Helps Farmers |
| :--- | :--- | :--- | :--- |
| **UI Runtime** | **React 19** (`19.0.0` / `19.2.8`) | Concurrent rendering + lazy route code-splitting (`React.lazy` + `Suspense`) keeps initial bundle small. | Pages load quickly on budget Android devices over rural 3G/4G. |
| **Build Tool** | **Vite 6 & Vite 8** | Sub-second HMR and explicit `manualChunks` (`vendor-maplibre`, `vendor-charts`, `vendor-motion`, `vendor-supabase`, `vendor-turf`) prevent monolithic JS downloads. | Farmers only download map or chart code when opening those specific screens. |
| **Styling** | **Tailwind CSS v4 + Radix UI** | Zero-runtime utility CSS paired with accessible WAI-ARIA primitives (`radix-ui`). All base resets in `IOGREEN` are scoped inside `@layer base` so utility classes (`p-*`, `gap-*`) are never overridden. | High-contrast cards, consistent alignment, and large touch targets readable in bright sunlight. |
| **Mapping** | **MapLibre GL (`6.21.0`)** | Open-source WebGL map engine—avoids Mapbox per-load commercial licensing fees while supporting high-DPI raster tiles, GeoJSON overlays, and 60 fps pan/zoom. | Keeps the platform financially sustainable for free/low-cost farmer tiers. |
| **Client GIS** | **Turf.js (`7.5.1`)** | Runs computational geometry (`area`, `centroid`, `bbox`, `booleanPointInPolygon`) directly in the browser. | Instant acreage calculation and zone splitting without waiting for server round-trips. |
| **Data Viz** | **Chart.js (`4.5.1`) & Recharts (`3.11.3`)** | Chart.js uses HTML5 Canvas for high-frequency live IoT telemetry streams (IOGREEN); Recharts uses composable SVG for agronomic/financial analytics (IOTREX). | Clear visual trends (soil drying curves, profit/loss bars) instead of raw spreadsheets. |
| **State & Cache** | **TanStack Query (`5.66.0`) + React Context** | Automatic request deduplication, stale-while-revalidate caching, and retry logic in IOTREX; lightweight Contexts (`AuthContext`, `LanguageContext`, `AiScanContext`) in IOGREEN. | Smooth offline/intermittent-network behavior without UI flicker. |
| **Localization** | **EN / HI / MR** | Full tri-lingual support (**English, हिन्दी, मराठी**) across both IOGREEN (`LanguageContext.jsx`) and IOTREX (`i18next` + `react-i18next`). | Farmers use the entire system in their mother tongue. |

### 3.2 Backend, AI & Database Stack Decisions

| Layer | Choice | Why Chosen | How It Helps Farmers & Platform Reliability |
| :--- | :--- | :--- | :--- |
| **Node.js API** | **Express 4.21 + TypeScript + Zod** | Strict runtime request validation (`zod`), security headers (`helmet`), strict origin `cors`, and `requestId` tracing. | Prevents malformed GeoJSON polygons or negative financial/sensor payloads from corrupting records. |
| **Python AI** | **FastAPI + PyTorch + OpenCV + Ultralytics** | Async HTTP endpoints with Pydantic schemas and automatic hardware acceleration (`cuda` -> Apple Silicon `mps` -> `cpu`). | Runs computer vision and satellite math in ~1–2 seconds with clean error handling. |
| **Database** | **Supabase PostgreSQL (Dual Schema)** | Managed Postgres with PostGIS-ready types, **Row-Level Security (RLS)**, and **GoTrue JWT Auth**, split into `public` (IOTREX) and `iogreen` (IOGREEN). | One unified login across both products while keeping high-frequency IoT sensor logs separated from relational GIS parcel records. |

---

## 4. Deep Dive: AI, Computer Vision & Geospatial Models (`IOTREX/ai-workers`)

Every model in `IOTREX/ai-workers/app/` was chosen for **Indian agricultural accuracy, honest uncertainty handling, and zero-jargon usability**.

### 4.1 Field Boundary Auto-Detection — Primary: FTW India U-Net + Watershed (`ftw_rgb_boundary.py`)

- **Model & Weights:** `segmentation_models_pytorch` (`smp.Unet` with `resnet34` encoder, `in_channels=3`, `classes=3`, weights `weights/ftw_india_rgb_effb3.pt`), fine-tuned on **Fields of The World (FTW) India** 3-class parcel masks paired with Zoom-17 RGB satellite tiles.
- **Step-by-Step Inference Logic:**
  1. Fetches a `768×768` stitched satellite RGB patch centered on the farmer's tap `(lng, lat)`.
  2. Runs **overlap-blended sliding-window inference** (`256×256` tiles, `stride = 192`, ImageNet normalization `mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`).
  3. Predicts **3 explicit semantic classes** per pixel:
     - `Class 0`: Background (roads, buildings, non-agricultural land)
     - `Class 1`: **Field Interior** (crop/soil area inside a plot)
     - `Class 2`: **Field Boundary** (narrow dirt bunds / *medh*, irrigation channels, plot edges)
  4. Computes **interior-minus-boundary seed masks** and runs **OpenCV Watershed** to extract the closed polygon ring.
- **WHY This Exact Model?** Generic satellite segmentation models fail catastrophically on Indian farms because smallholder plots are tiny (0.5–3 acres) and packed edge-to-edge, separated only by 0.5–1m dirt bunds. Binary ("field vs background") models merge 10 neighboring farms into one giant blob. Explicitly predicting **Class 2 (Field Boundary)** and separating plots with **Watershed** keeps neighboring farms cleanly distinct.
- **How It Helps Farmers:** A farmer taps once on their plot on a phone screen and gets an accurate, area-measured polygon in ~1–2 seconds instead of manually dragging 20+ boundary pins.

### 4.2 Field Boundary Auto-Detection — Fallback & Multi-Point: SAM 2.1 Base (`sam_boundary.py`)

- **Model & Weights:** Ultralytics **SAM 2.1 Base (`sam2.1_b.pt`)** operating on **Zoom-17** Esri World Imagery (`DETECT_ZOOM = 17`, chosen specifically because Zoom-17 has 100% real coverage across rural India without hitting grey `"Map data not yet available"` Zoom-18 placeholders).
- **Pre-Processing & 2-Stage Refinement:**
  1. Enhances faint rural bunds using **2× edge-preserving bilateral filtering** + **LAB CLAHE contrast enhancement**.
  2. **Stage 1:** Generates a coarse mask from the farmer's prompt (`positive_points` / `negative_points`).
  3. **Stage 2:** Erodes the Stage-1 mask to sample interior positive anchor points + a tight bounding box, then **re-prompts SAM 2.1** so the polygon snaps tightly to the true field edges.
  4. **6×6 Multi-Field Scanner (`/boundary/detect-all`):** Scans the visible viewport, filters out roads and canals by aspect ratio, rejects noisy blobs by solidity, and deduplicates overlapping detections by IoU.

### 4.3 Copernicus Sentinel-2 L2A STAC & Spectral Indices (`sentinel_stac.py`)

- **Data Source:** Official ESA **Copernicus Data Space Ecosystem (CDSE) STAC v1 API** (`https://catalogue.dataspace.copernicus.eu/stac/search`, collection `sentinel-2-l2a`), querying scenes intersecting the farm polygon with `eo:cloud_cover <= 35%`.
- **Spectral Index Mathematics:**
  - **NDVI (Normalized Difference Vegetation Index):**
    `NDVI = (B08 - B04) / (B08 + B04)` (Near-Infrared minus Red over sum, clipped to `[-1.0, 1.0]`). Measures overall canopy greenness and biomass.
  - **NDRE (Normalized Difference Red Edge):**
    `NDRE = (B08 - B05) / (B08 + B05)` (NIR minus Red-Edge). Crucial for dense, mature crops (like sugarcane, cotton, or mid-season maize) where NDVI saturates, revealing early chlorophyll and nitrogen stress.
- **ESA SCL Cloud Masking & Honesty Guardrail:**
  - Masks out Sentinel-2 L2A **Scene Classification Layer (SCL)** invalid classes `{0, 1, 2, 3, 8, 9, 10, 11}` (no data, saturated pixels, dark shadows, cloud shadows, medium/high clouds, cirrus, snow/ice).
  - Computes `valid_coverage_pct`. If `valid_pixels == 0` (`CLOUD_OCCLUSION`) or `valid_coverage_pct < 30.0%` (`INSUFFICIENT_OBSERVATION_COVERAGE`), the pipeline **forces the zone state to `GREY`** instead of guessing crop health from cloudy pixels.

### 4.4 Deterministic 5-State Anomaly Engine (`anomaly_engine.py`)

Compares `ndvi_current` against `ndvi_baseline` (default `0.65`) to compute `drop = max(0, baseline - ndvi_current)` and `anomaly_score = min(1.0, drop / 0.45)`:

| State | Exact Trigger Condition | Uncertainty / Meaning | Actionable Guidance for Farmer |
| :--- | :--- | :--- | :--- |
| **`GREY`** | `ndvi_current is None` or `valid_coverage_pct < 30.0%` | `INSUFFICIENT_OBSERVATION_COVERAGE` | Await clear satellite pass or upload georeferenced drone/field photo |
| **`RED`** | `ndvi_current < 0.25` or `drop >= 0.22` | Priority inspection | Physically inspect section within **24 hours**; check water stress, pests, root zone |
| **`ORANGE`** | `ndvi_current < 0.40` or `drop >= 0.14` | Inspection needed | Schedule field scouting and capture close-up leaf/soil photos for Crop Doctor |
| **`YELLOW`** | `ndvi_current < 0.55` or `drop >= 0.07` | Monitor | Monitor next observation cycle and verify irrigation uniformity |
| **`GREEN`** | Otherwise | Healthy-looking | No immediate physical anomaly detected; continue routine monitoring |

- **Alert Deduplication (`deduplicate_alerts`):** Checks existing unresolved alerts for the same `(section_id, alert_type)` within a configurable `cooldown_hours` window (default `24h`, range `1–168h`). **Why?** Prevents alert fatigue—a farmer gets one clear, actionable alert rather than 50 identical notifications.

### 4.5 Autonomous Crop Doctor CV (`crop_doctor_cv.py`)

- **Dual-Path Vision Pipeline:**
  1. If custom **YOLO11** weights (`weights/plant.pt`) are present, runs YOLO11 object/disease detection directly.
  2. Otherwise loads **`linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification`** (a 38-class PlantVillage-trained MobileNetV2 classifier) on `cuda` / `mps` / `cpu`, returning top-3 predictions.
  3. Automatically extracts `(plant_name, condition_name, is_healthy)` across 15+ crops (Tomato, Potato, Corn, Apple, Grape, Pepper/Bell Pepper, Peach, Cherry, Strawberry, Orange, Squash, Soybean, Blueberry, Raspberry) with **zero manual crop selection**.
  4. Combines classification with **OpenCV foliage + lesion/chlorosis segmentation** to draw normalized bounding boxes around stressed leaf areas.
- **WHY MobileNetV2 + OpenCV?** MobileNetV2 runs in milliseconds on CPU/MPS without expensive GPU servers, and OpenCV bounding boxes visually highlight *where* on the leaf the infection was detected—building farmer trust and catching blight/rust before it ruins the harvest.

### 4.6 Drone & Field Photo Quality Gate (`drone_cv.py`)

- Computes **2D Laplacian variance** (`sharpness_variance >= 25.0`), checks minimum resolution (`640×480`), checks mean brightness (`30.0 <= brightness <= 235.0`), and parses **EXIF GPS IFD (`0x8825`)** DMS coordinates into decimal latitude/longitude.
- **Why?** Rejects blurry motion-shake or dark photos *before* they waste AI cycles or produce false diagnoses, and auto-pins valid photos to the exact farm zone.

### 4.7 Soil Health Card OCR & Unit-Preserving Parser (`soil_ocr.py`)

- Extracts text from uploaded soil lab PDFs via `pypdf` (`PdfReader`) or pasted text, matching unit-preserving regexes for **Soil pH, EC (`dS/m`, `mS/cm`, `µS/cm`), Organic Carbon (`%`, `g/kg`), Nitrogen (`N`), Phosphorus (`P`), Potassium (`K`), Sulphur (`S`), Zinc (`Zn`), Iron (`Fe`), and Manganese (`Mn`)**.
- **Safety Rule:** Never fabricates missing parameters and always returns `verification_required: True` so the farmer confirms extracted numbers before updating their Digital Farm Twin.

---

## 5. Deep Dive: IOTREX Backend & Client-Side GIS (`IOTREX/server` & `IOTREX/src`)

### 5.1 Express API v1 & 5-Rule Agronomic Risk Engine (`intelligence.routes.ts`)

Beyond CRUD endpoints (`farms.routes.ts`, `operations.routes.ts`, `corrections.routes.ts`, `sensors.routes.ts`, `me.routes.ts`), `intelligence.routes.ts` implements **`evaluateFiveRuleRisk`**, which fuses multiple data streams into an explainable risk score:
1. **`R1_WEATHER_STRESS`:** Flags extreme heat (`max_temp_c >= 38°C`), fungal-favorable humidity + rain (`humidity_pct >= 80%` AND `rainfall_7d_mm >= 15mm`), or dry heatwaves (`rainfall_7d_mm < 2mm` AND `max_temp_c >= 34°C`). Emits `WEATHER_DATA_STALE` if missing.
2. **`R2_SOIL_VERIFICATION`:** Checks farmer-verified Soil Health Card pH & nutrient status.
3. **`R3_SATELLITE_ANOMALY`:** Evaluates Sentinel-2 `ndvi_current` vs `ndvi_baseline` and `valid_coverage_pct`.
4. **`R4_IRRIGATION_MOISTURE`:** Fuses `days_since_irrigation` with live **`sensor_soil_moisture_pct`** from the field hardware!
5. **`R5_CROP_STAGE_SENSITIVITY`:** Weighs risk higher during sensitive flowering/fruiting stages (`farmer_confirmed` vs `date_estimated`).

### 5.2 Client-Side Clipped Heatmap Engine (`farmHeatmapGenerator.ts`)

- Downloads Zoom-17 satellite tiles for the farm bounding box, clips pixel-by-pixel strictly inside the farm polygon, and renders three agronomic color ramps:
  - **Vegetation:** Red (stress/bare) → Orange → Yellow → Lime → Deep Forest Green (`[21, 128, 61]`)
  - **Thermal:** Cool Blue (`[14, 165, 233]`) → Green → Yellow → Orange → Fiery Red (`[220, 38, 38]`)
  - **Moisture:** Dry Amber (`[217, 119, 6]`) → Light Teal → Deep Sky Blue (`[3, 105, 161]`)
- Outputs a georeferenced PNG `dataUrl` layered at `raster-opacity: 0.58` beneath crisp zone outlines on **Google Satellite HD (`mt0..mt3.google.com/vt/lyrs=s`, `maxzoom: 20`)** so crop rows stay razor-sharp, plus exact pixel-level statistics (`avgScore`, `highPct`, `moderatePct`, `lowPct`, `stressPct`) for the Donut Gauge.
- **Transparency:** Base satellite tiles are periodic aerial imagery (not live video); live updates come from Open-Meteo weather, Sentinel-2 STAC, and IOGREEN telemetry.

### 5.3 Hyperlocal Weather Service (`weatherService.ts`)

- Calls **Open-Meteo (`https://api.open-meteo.com/v1/forecast`)** (zero API key required), caches results in `localStorage` for **15 minutes** (`iofarms_weather_cache_v1:`) with stale fallback for offline resilience, maps WMO weather codes, and computes **Water Stress**, **Fungal Humidity (`>= 82%`)**, and **Spray Wind** risk signals.

---

## 6. Deep Dive: IOGREEN Hardware, Dashboards & Farmer Ecosystem

### 6.1 Modular, Low-Cost Hardware Architecture

| Tier | Hardware & Sensors | Cost / Role | How It Directly Helps Farmers |
| :--- | :--- | :--- | :--- |
| **Main Node** | Rain Sensor (`Dry · Monitoring`), Water Pump relay (`Pump Standby`), optional Turbidity / TDS / pH probes | **₹750** central water & weather controller | Prevents costly pump dry-run burnout, halts irrigation automatically when rain starts, and checks water salinity/pH before fertigation. |
| **Sub-Main Nodes (Zones 1–3+)** | **STM32** + Capacitive Soil Moisture sensor (v0.2) + **DHT11** (Temp/Humidity) + **MQ135** (Air Quality ppm) + **MQ2** (Smoke / Gas) | Per-zone micro-climate & safety sensing | Different zones dry at different rates; farmers irrigate only the dry zone instead of wasting water and electricity on the whole farm. |
| **Camera Input** | Phone Camera or Laptop Webcam (direct capture — no Raspberry Pi, no dedicated camera stream) | On-device photo/video input for Crop Doctor & inspection | Zero extra camera hardware cost; farmers capture leaf or field photos directly from their own phone or laptop. |

### 6.2 IOGREEN Software Modules, Voice & Market Power

- **Air (`/dashboard/air`) & Water (`/dashboard/water`):** Real-time **Server-Sent Events (`subscribeLiveTelemetry`)** + cached offline fallback (`isPreviousData`), hardware fault guards (`normalizePh`, `normalizeTds` rejecting disconnected sensor spikes), Chart.js time-series, and prioritized advisories from `agronomicAdvisor.js`.
- **Plant Health (`/dashboard/plant`) & Pest Detection (`/dashboard/pest`):** Captures images directly from the **phone camera or laptop webcam** (no Raspberry Pi or dedicated camera feed) and runs CV diagnostics.
- **Kisan Hub (`/dashboard/kisan-hub`):** Gives farmers real market leverage with **16+ Indian APMC/MSP crop benchmarks** (Tomato, Chilli, Onion, Cotton, Soybean, Maize, Grapes, Potato, etc.), **Govt. MRP input prices** (Urea ₹242/45kg bag, DAP ₹1,350/50kg bag), and a **per-crop expense & net profit ledger**.
- **Voice Assistant (`AskIotrexVoice.jsx`):** Tri-lingual (**EN / HI / MR**) voice & prompt assistant with 6 quick prompts per language (*Full farm health report*, *Should I water crops now?*, *Turn on grow light*, *Today's tomato & onion rates*, *Water pH & TDS check*, *Pest & spray guidance*) that computes a `0–100` Farm Score from live sensors and speaks the answer aloud.
- **Offline-Lite (`OfflineLiteBanner.jsx`), Printable Reports (`reportGenerator.js`) & Free Alerts (`/ip-config`):** Graceful offline UI banner, printable diagnostic reports, and zero-cost push alerts via **Telegram (`@IOTrex_bot`)** and **ntfy.sh**.

---

## 7. Dual-Schema Supabase Database & Security Architecture

### 7.1 Database Separation (`public` vs `iogreen`)

- **`public` Schema (Migrations `001`–`006`, 40+ tables):**
  - *Identity:* `users`, `farmer_profiles`, `user_preferences`
  - *GIS & Crops:* `farms`, `farm_memberships`, `farm_boundary_versions`, `farm_boundaries`, `farm_sections`, `farm_section_versions`, `spatial_assets`, `irrigation_assets`, `crop_catalog`, `crop_varieties`, `crop_cycles`, `crop_assignments`, `crop_stage_definitions`, `crop_stage_events`
  - *Intelligence & AI:* `satellite_providers`, `satellite_observations`, `satellite_quality_reports`, `satellite_indices`, `image_assets`, `drone_flights`, `drone_uploads`, `ai_model_registry`, `ai_jobs`, `affected_areas`, `evidence_records`, `farm_intelligence_snapshots`, `crop_doctor_reports`, `risk_assessments`, `farm_correction_requests`, `thermal_observations`
  - *Soil, Weather & Operations:* `soil_reports`, `soil_samples`, `soil_parameters`, `weather_forecasts`, `connected_services`, `sensor_devices`, `sensor_location_history`, `alerts`, `inspections`, `farm_activities`, `irrigation_records`, `expenses`, `harvest_records`, `sales_records`, `farm_history`, `notifications`, `audit_logs`
- **`iogreen` Schema (Migration `007`, 17 tables, `91,316` rows migrated from MongoDB):**
  - `users`, `devices`, `sensors`, `device_controls`, `air_quality_logs`, `water_quality_logs`, `soil_moisture_logs`, `light_intensity_logs`, `plant_growth_logs`, `disease_detection_logs`, `pest_detection_logs`, `alerts`, `recommendations_intelligence`, `system_events`, `led_state`, `led_commands`, `system_runtime_config`

### 7.2 Authentication & Zero-Dummy-Data Policy

- Both **IOTREX** (`@supabase/supabase-js`) and **IOGREEN** (Supabase Auth REST `/auth/v1/*`) authenticate strictly against **Supabase Auth** with **zero hardcoded or dummy accounts**.
- Signed-out users see a clean **Sign In** button in IOTREX (never a fake `"Farmer"` profile) and are routed to `/login` or `/register` for protected IOGREEN dashboards, with explicit email-confirmation feedback if verification is enabled.

---

## 8. Complete API & External Service Inventory

| API / Service | Consumer | Endpoint / URL | Purpose |
| :--- | :--- | :--- | :--- |
| **Supabase Auth & DB** | IOTREX & IOGREEN | `https://dnxgzexjvobyimljugwt.supabase.co` | JWT Auth, RLS security, `public` & `iogreen` Postgres schemas |
| **IOTREX Express API v1** | IOTREX Web | `http://localhost:4000/api/v1/*` | `health`, `me`, `farms`, `operations`, `iogreen`, `intelligence`, `corrections` |
| **IOTREX FastAPI AI** | IOTREX Web/API | `http://localhost:8000/*` | `/boundary/detect`, `/boundary/detect-all`, `/sentinel/search`, `/crop-doctor/analyze-image`, `/drone/quality-gate`, `/soil/extract`, `/soil/parse-text`, `/anomalies/classify`, `/anomalies/deduplicate-alert` |
| **Google Satellite HD** | IOTREX Maps | `https://mt0..mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}` | Sharp `maxzoom: 20` rural aerial base map tiles |
| **Open-Meteo API** | IOTREX Weather | `https://api.open-meteo.com/v1/forecast` | Keyless 24h hourly & 7-day daily weather + agronomic risk signals |
| **OSM Nominatim** | IOTREX Search | `https://nominatim.openstreetmap.org/search` | Free village/district geocoding for map centering |
| **Copernicus CDSE STAC** | AI Workers | `https://catalogue.dataspace.copernicus.eu/stac/search` | Official ESA Sentinel-2 L2A multispectral satellite scene search |
| **Camera Capture** | Phone / Laptop Browser | Direct device camera / webcam (no Raspberry Pi or stream server) | Leaf disease, pest detection, and field inspection photo capture |
| **Telegram & ntfy.sh** | IOGREEN Alerts | `https://t.me/IOTrex_bot`, `https://ntfy.sh/<topic>` | Free instant mobile push & bot alerts for farmers |

---

## 9. Complete IOTREX 9-Step Digital Farm Lifecycle (Page-by-Page Walkthrough)

| Step | Route | What the Farmer Does | Behind-the-Scenes Engineering & API Flow |
| :--- | :--- | :--- | :--- |
| **1. Account** | `/login`, `/register` | Signs up with email, password, and full name (no dummy accounts). | `@supabase/supabase-js` calls Supabase GoTrue Auth; JWT access token is attached to all `/api/v1/*` requests. |
| **2. Onboarding** | `/onboarding` | Sets preferred units (`acres`/`hectares`, `°C`/`°F`) and language (`EN`/`HI`/`MR`). | Persisted in `public.user_preferences` via `/api/v1/me`. |
| **3. Farm Registration** | `/register-farm` | Searches village via Nominatim, taps plot or draws polygon, splits into Zones. | Calls `/boundary/detect` (FTW U-Net / SAM 2.1), computes exact area with `@turf/turf`, saves `farms`, `farm_boundary_versions`, and `farm_sections` via `POST /api/v1/farms`. |
| **4. Satellite Twin** | `/farms` | Inspects Google Satellite HD (`maxzoom: 20`) + Vegetation/Thermal/Moisture heatmaps. | `farmHeatmapGenerator.ts` clips Zoom-17 tiles inside polygon, computes `avgScore` & stress percentages, renders at `raster-opacity: 0.58`. |
| **5. Intelligence** | `/intelligence` | Runs Crop Doctor photo scan, uploads Soil Health Card PDF, checks 5-rule Risk & Weather. | Calls `/crop-doctor/analyze-image`, `/soil/extract`, `/sentinel/search`, Open-Meteo API, and `POST /api/v1/intelligence/evaluate-risk`. |
| **6. Crop Cycles** | `/crops` | Assigns crops & varieties to each zone, logs sowing dates & growth stages. | Writes to `crop_cycles`, `crop_assignments`, and `crop_stage_events` via `/api/v1/operations`. |
| **7. Finance** | `/finance` | Records input expenses (seeds, fertilizer, labor), harvests, and buyer sales in INR. | Writes to `expenses`, `harvest_records`, and `sales_records`; calculates net profit per farm/crop. |
| **8. Reports & History** | `/reports` | Reviews irrigation logs (`manual` vs `iogreen`), field activities, and audit history. | Queries `irrigation_records`, `farm_activities`, `inspections`, and `farm_history`. |
| **9. Corrections & Alerts** | `/corrections`, `/notifications` | Submits formal boundary dispute/corrections and views deduplicated alerts. | Writes to `farm_correction_requests` and `alerts` / `notifications`. |

---

## 10. Complete Express API v1 Endpoint Reference (`IOTREX/server`)

All protected routes require `Authorization: Bearer <supabase_jwt>` (`requireAuth` middleware) and validate payloads with **Zod** (`validateBody`):

| Module | Endpoint | Method | Purpose & Validation |
| :--- | :--- | :--- | :--- |
| **Health** | `/api/v1/health` | `GET` | Service uptime & environment check |
| **Identity** | `/api/v1/me` | `GET / PATCH` | Farmer profile & unit/language preferences |
| **Farms** | `/api/v1/farms` | `GET / POST` | List/create farms (`name`, `country`, `state`, `district`, `farm_type`, `area_unit`) |
| **Farms** | `/api/v1/farms/:farmId` | `GET / PATCH / DELETE` | Fetch, update, or soft-delete (`deleted_at`) farm |
| **Farms** | `/api/v1/farms/:farmId/boundary` | `PUT` | Validates closed GeoJSON `Polygon` (`>= 4` coords), `area_sqm > 0`, saves versioned boundary |
| **Farms** | `/api/v1/farms/:farmId/sections` | `POST / GET` | Creates colored farm sub-zones (`color_hex`, `geometry`, `area_sqm`) |
| **Operations** | `/api/v1/farms/:farmId/crop-cycles` | `GET / POST` | Sowing date, variety, season, expected harvest |
| **Operations** | `/api/v1/farms/:farmId/activities` | `GET / POST` | Field activity logs with `quantity`, `unit`, `cost_amount` (`INR`) |
| **Operations** | `/api/v1/farms/:farmId/irrigation` | `GET / POST` | Irrigation logs tagged `source_type: 'manual' | 'iogreen'` |
| **Operations** | `/api/v1/farms/:farmId/expenses` | `GET / POST` | Expense tracking (`category`, `amount`, `vendor`, `payment_method`) |
| **Operations** | `/api/v1/farms/:farmId/harvests` | `GET / POST` | Harvest yield & `quality_grade` (`A`, etc.) |
| **Operations** | `/api/v1/farms/:farmId/sales` | `GET / POST` | Buyer sales (`quantity_sold`, `price_per_unit`, `total_revenue`) |
| **Intelligence** | `/api/v1/intelligence/evaluate-risk` | `POST` | Runs the 5-Rule Agronomic Risk Engine (`R1`–`R5`) |
| **Intelligence** | `/api/v1/intelligence/crop-doctor` | `POST` | Structured symptom + weather + soil diagnostic evaluation |
| **Corrections** | `/api/v1/corrections` | `GET / POST` | Formal boundary/parcel correction workflow |
| **Sensors** | `/api/v1/farms/:farmId/sensors/*` | `GET / POST` | Sensor connection status and device relocation |

---

## 11. End-to-End Farmer Impact Scenarios (How Everything Works Together)

### Scenario A: Zero-GIS Farmer Onboarding a 2-Acre Plot in Nashik
1. The farmer opens `http://localhost:5173/`, clicks **Open Live Dashboard → IOTREX**, and registers with email/password.
2. In `/register-farm`, they type `"Nashik"` (geocoded via **OSM Nominatim**), zoom in on razor-sharp **Google Satellite HD** tiles, and tap their plot once.
3. **FTW India U-Net (`ftw_rgb_boundary.py`)** separates their plot's dirt bunds (*medh*) from neighboring farms in ~1.5 seconds, **Turf.js** calculates `2.04 acres`, and the farmer splits it into Zone 1 (Tomato) and Zone 2 (Onion).

### Scenario B: Preventing Monsoon Crop Loss & Pump Burnout
1. **IOGREEN Main Node (₹750)** detects rain via its **Rain Sensor** and keeps the **Water Pump** on standby—saving electricity and preventing waterlogging.
2. **Zone 1 STM32 Sub-Node** reports `72%` humidity and `25°C` while **Open-Meteo** forecasts `>= 82%` humidity for 14 hours.
3. **IOTREX `evaluateFiveRuleRisk`** triggers `R1_WEATHER_STRESS` (fungal-favorable window) and sends a deduplicated alert via **Telegram (`@IOTrex_bot`)** / **ntfy.sh** in **मराठी** or **हिन्दी**.
4. The farmer snaps a leaf photo; **Crop Doctor (`crop_doctor_cv.py`)** identifies *Tomato Early Blight*, highlights the exact leaf lesions with OpenCV bounding boxes, and recommends targeted bio-spray—saving the harvest before blight spreads.

### Scenario C: Maximizing Profit at Harvest with Kisan Hub
1. The farmer opens **Kisan Hub (`/dashboard/kisan-hub`)** and checks live APMC modal rates for Tomato (`₹26/kg`, Pune/Nashik APMC) and Onion (`₹28/kg`, Lasalgaon APMC).
2. They compare their actual logged input costs (hybrid seeds `₹2,800`, Govt MRP DAP `₹1,350`, neem oil `₹380`) against expected yield revenue (`2,500 kg × ₹26 = ₹65,000`), giving complete financial clarity before negotiating with mandi buyers.
