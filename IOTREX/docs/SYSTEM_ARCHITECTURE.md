# IOTREX — System Architecture & Master Data Flows

## 1. Architectural Strategy
- **Frontend:** React + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui + MapLibre GL JS + Recharts + TanStack Query.
- **Main Application Backend:** Node.js + Express + TypeScript **Modular Monolith** (20 clean domain modules under `/api/v1`), avoiding premature microservice overhead.
- **AI & Geospatial Workers:** Independently deployable **Python + FastAPI** workers connected via **Redis + Queue (BullMQ / Celery)** so no heavy CV, OCR, or satellite processing ever blocks an HTTP request.
- **Data & Auth:** **Supabase PostgreSQL + PostGIS** (primary relational + spatial store with RLS), **Supabase Auth**, **Supabase Storage** (private tenant-scoped buckets + signed URLs). Optional **Firebase RTDB / field sensor API adapter** strictly for Scenario B live hardware ingestion.

---

## 2. Seven-Layer Master System Data Flow

```mermaid
flowchart TB
    subgraph L1["Layer 1 — Data Collection"]
        S2["Copernicus Sentinel-2 (STAC)"]
        DR["Drone Imagery Uploads"]
        WX["Weather API (Open-Meteo)"]
        SOIL["Soil Lab Reports (PDF/Img)"]
        IOG["Optional field-sensor Adapter"]
        FRM["Farmer Inputs & Field Photos"]
    end

    subgraph L2["Layer 2 — Data Ingestion (Express /api/v1)"]
        ING["Auth + Tenant Validation + Asset Storage + Event Publisher"]
    end

    subgraph L3["Layer 3 — Async Processing (Redis Queue + Python Workers)"]
        SATW["Satellite Worker (Cloud Mask, NDVI/NDRE)"]
        IMGW["Drone & CV Worker (Quality, Georef, OpenCV)"]
        OCRW["Soil OCR Worker (PaddleOCR)"]
        WXW["Weather Normaliser & Cache"]
    end

    subgraph L4["Layer 4 — AI Intelligence"]
        SEG["U-Net Vegetation Segmentation"]
        ANO["Anomaly Detection & Historical Diff"]
        DOC["Crop Doctor Contextual Reasoning"]
        RSK["Crop Risk Engine (Rules -> ML)"]
    end

    subgraph L5["Layer 5 — Spatial Intelligence (PostGIS)"]
        GEO["Mask -> Polygons -> Clip to Farm -> Match Sections -> Area Calc"]
    end

    subgraph L6["Layer 6 — Decision & Alert Engine"]
        DEC["Evidence Fusion + Quality Check + Deduplication + Alert Lifecycle"]
    end

    subgraph L7["Layer 7 — Farmer Experience (16-Page React App)"]
        UI["Dashboard · Digital Farm Map · Preview Farms · Crop Doctor · Ops · Analytics"]
    end

    L1 --> L2 --> L3 --> L4 --> L5 --> L6 --> L7
    L7 -->|Inspections, Feedback & Ops| L2
```

---

## 3. Satellite Pipeline (IO Sentinel)

```mermaid
flowchart LR
    SCHED["Scheduler / Manual Search"] --> BND["Load Valid Farm Boundary (PostGIS)"]
    BND --> STAC["Provider Adapter (CDSE STAC v1 / GEE)"]
    STAC --> DEDUP{"Already Processed?"}
    DEDUP -- Yes --> SKIP["Reuse Audited Record"]
    DEDUP -- No --> META["Store Observation Metadata"]
    META --> Q["Queue Satellite Job"]
    Q --> BANDS["Fetch B4, B8, B5, B8A + SCL"]
    BANDS --> MASK["Farm-Level Cloud & Shadow Mask"]
    MASK --> QUAL{"Usable Area >= Threshold?"}
    QUAL -- No --> GREY["Mark Insufficient / Cloudy (GREY)"]
    QUAL -- Yes --> IDX["Compute NDVI (10m) & NDRE (20m) + Clip"]
    IDX --> DIFF["Compare Valid Historical Dates"]
    DIFF --> CAND["Generate Anomaly Candidates"]
    CAND --> INT["Update Intelligence Layer & Preview Farms"]
```

---

## 4. Drone Intelligence Pipeline

```mermaid
flowchart LR
    UP["Farmer / Operator Upload"] --> VAL["Validate Type, Size, Corruption"]
    VAL --> STOR["Store Original in Private Bucket"]
    STOR --> Q["Queue Drone CV Job"]
    Q --> QC["Model 05: Image Quality Check"]
    QC -- Poor --> REJ["Request Re-Upload"]
    QC -- Pass --> GEOREF{"GPS / GeoTIFF Valid?"}
    GEOREF -- Yes --> MAP["Georeferenced Mapping Enabled"]
    GEOREF -- No --> UNLOC["Flag: Location Not Verified"]
    MAP & UNLOC --> PRE["OpenCV Preprocess & Normalise"]
    PRE --> UNET["Model 01: U-Net Vegetation Segmentation"]
    UNET --> ANOM["Model 02: Anomaly & Gap Detection"]
    ANOM --> POLY["Convert Georeferenced Masks -> PostGIS Polygons"]
    POLY --> EVAL["Trigger Alert & Evidence Evaluation"]
```

---

## 5. IO Crop Doctor Pipeline

```mermaid
flowchart TB
    IN["Farmer Photo + Farm/Section/Crop/Symptoms"] --> QC["Image Quality Gate (Blur/Exposure/Focus)"]
    QC -- Fail --> RETAKE["Return Photo Guidance & Request Retake"]
    QC -- Pass --> CV["Crop Classifier + Symptom Segmentation + Disease/Pest Models"]
    CV --> CTX["Gather Context: Growth Stage, Weather, Soil, Satellite, Sensors, History"]
    CTX --> EVID["Build Structured Evidence Object"]
    EVID --> REASON["Contextual Reasoning Engine (No Hallucinated Diagnoses)"]
    REASON --> UNC{"Sufficient Evidence?"}
    UNC -- No --> UNK["Explicit Unknown / Conflicting / Retake State"]
    UNC -- Yes --> REP["Structured Report: Ranked Candidates + Evidence + Next Steps"]
    REP --> SAVE["Persist Report, Annotated Mask & Model Version"]
```

---

## 6. Crop Risk Prediction Engine

```mermaid
flowchart LR
    SRC["Weather + Soil + Satellite + Drone + Sensors + Irrigation + Stage"] --> FRESH["Check Source Freshness & Missing Inputs"]
    FRESH --> RULES["Phase 13: Transparent Rule Engine (Water Stress, Waterlogging, Veg Change, Nutrient, Irrigation)"]
    RULES --> ML["Advanced Release: Calibrated XGBoost / LightGBM / Temporal ML"]
    ML --> EXP["AI Decision Explanation Engine (What / Where / When / Evidence / Uncertainty / Action)"]
    EXP --> OUT["Store Risk Assessment + Confidence + Missing Data Flags"]
```

---

## 7. Alert & Farmer Inspection Lifecycle

```mermaid
stateDiagram-v2
    [*] --> AnomalyDetected
    AnomalyDetected --> EvidenceEvaluated
    EvidenceEvaluated --> Dismissed: Low Quality / Noise
    EvidenceEvaluated --> Deduplicated: Unresolved Nearby Alert Exists
    Deduplicated --> AlertUpdated
    EvidenceEvaluated --> AlertCreated: Thresholds Met
    AlertCreated --> FarmerNotified
    FarmerNotified --> MapOpened
    MapOpened --> FieldInspectionStarted
    FieldInspectionStarted --> PhotosUploaded
    PhotosUploaded --> CropDoctorInvestigated
    CropDoctorInvestigated --> OutcomeRecorded: Found / Not Found / Pending Expert / Resolved
    OutcomeRecorded --> OngoingMonitoring
    OngoingMonitoring --> [*]
```

---

## 8. Optional Field Sensor Integration (Scenario A vs B)

```mermaid
flowchart LR
    subgraph FIELD["Field Sensors"]
        HW["STM32 Sub-Nodes & Main Node Relays"] --> IOGDB["Sensor Telemetry Store / RTDB"]
    end

    subgraph ADAPTER["Controlled Integration Service"]
        PERM["Permission & Token Check"] --> NORM["Schema Normaliser + Freshness Tagger"]
    end

    subgraph IOTREX["IOTREX (Digital Twin)"]
        SCENA["Scenario A: No field sensor -> Full Functionality"]
        SCENB["Scenario B: Read-Only Sensor Readings + Historical Locations"]
    end

    IOGDB -->|Optional Permissioned Read| PERM
    NORM --> SCENB
```

---

## 9. Farmer Onboarding Flow

```mermaid
flowchart LR
    S1["1. Register & Verify"] --> S2["2. Farmer Profile"]
    S2 --> S3["3. Create Farm"]
    S3 --> S4["4. Map Boundary (GIS)"]
    S4 --> S5["5. Virtual Sections (Optional)"]
    S5 --> S6["6. Assign Crops (Optional)"]
    S6 --> S7["7. Upload Soil Report (Optional)"]
    S7 --> S8["8. Connect field sensor (Optional)"]
    S8 --> S9["9. Personalised Dashboard"]
```
