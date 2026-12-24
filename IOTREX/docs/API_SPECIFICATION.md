# IOTREX — API Specification (`/api/v1`) & Job State Machines

## 1. API Conventions
- **Base Path:** `/api/v1`
- **Authentication:** Supabase JWT (`Authorization: Bearer <token>`) verified server-side; tenant authorization checked on every `farmId` / `sectionId`.
- **Validation:** Zod schemas on params, query, and body.
- **Standard Response Envelope:**
```json
{
  "success": true,
  "data": {},
  "meta": {
    "request_id": "req_...",
    "timestamp": "2026-12-06T09:30:00Z",
    "pagination": { "page": 1, "limit": 20, "total": 42 }
  }
}
```
- **Standard Error Envelope:**
```json
{
  "success": false,
  "error": {
    "code": "INVALID_POLYGON_SELF_INTERSECTION",
    "message": "Farm boundary polygon must not self-intersect.",
    "details": []
  },
  "meta": { "request_id": "req_..." }
}
```

---

## 2. Endpoint Groups

| Domain | Endpoints |
|---|---|
| **Auth & Profile** | `GET/PATCH /api/v1/me`, `GET/PATCH /api/v1/me/preferences`, `PATCH /api/v1/me/onboarding` |
| **Farms** | `GET/POST /api/v1/farms`, `GET/PATCH/DELETE /api/v1/farms/:farmId`, `POST /api/v1/farms/:farmId/restore`, `GET /api/v1/farms/:farmId/snapshot` |
| **Boundaries & GIS** | `GET/PUT /api/v1/farms/:farmId/boundary`, `GET /api/v1/farms/:farmId/boundary/history` |
| **Virtual Sections** | `GET/POST /api/v1/farms/:farmId/sections`, `PATCH/DELETE /api/v1/sections/:sectionId`, `POST /api/v1/sections/:sectionId/split`, `POST /api/v1/farms/:farmId/sections/merge`, `GET /api/v1/sections/:sectionId/history` |
| **Crops & Cycles** | `GET /api/v1/crop-catalog`, `GET /api/v1/farms/:farmId/crops`, `POST /api/v1/farms/:farmId/crop-cycles`, `PATCH /api/v1/crop-cycles/:cycleId`, `POST /api/v1/crop-cycles/:cycleId/stages` |
| **IO Sentinel (Satellite)** | `POST /api/v1/farms/:farmId/satellite/search`, `GET /api/v1/farms/:farmId/satellite/observations`, `POST /api/v1/satellite/observations/:id/process`, `GET /api/v1/farms/:farmId/satellite/compare` |
| **Drone & Imagery** | `GET /api/v1/farms/:farmId/observations`, `POST /api/v1/farms/:farmId/drone-uploads`, `GET /api/v1/observations/:observationId` |
| **AI & Crop Doctor** | `POST /api/v1/ai/drone-analysis`, `POST /api/v1/ai/crop-doctor`, `GET /api/v1/ai/jobs/:jobId`, `GET /api/v1/ai/analyses/:analysisId`, `GET /api/v1/farms/:farmId/crop-doctor-reports`, `GET /api/v1/farms/:farmId/risk-assessments` |
| **Anomalies & Inspections** | `GET /api/v1/farms/:farmId/anomalies`, `GET /api/v1/anomalies/:anomalyId`, `GET /api/v1/anomalies/:anomalyId/evidence`, `POST /api/v1/anomalies/:id/inspect`, `POST /api/v1/farms/:farmId/issues` |
| **Soil Intelligence** | `POST /api/v1/farms/:farmId/soil-reports`, `GET /api/v1/farms/:farmId/soil-reports`, `PATCH /api/v1/soil-reports/:reportId/verify`, `GET /api/v1/farms/:farmId/soil-samples` |
| **Weather** | `GET /api/v1/farms/:farmId/weather`, `GET /api/v1/farms/:farmId/weather/history` |
| **Optional field-sensor** | `GET /api/v1/farms/:farmId/sensors/status`, `POST /api/v1/farms/:farmId/sensors/connect`, `POST /api/v1/farms/:farmId/sensors/disconnect`, `POST /api/v1/farms/:farmId/sensors/:sensorId/relocate` |
| **Hardware readings & calibration** | `GET /api/v1/nodes/:nodeId/readings?limit=`, `GET/POST /api/v1/nodes/:nodeId/calibration`, `DELETE /api/v1/nodes/:nodeId/calibration/:sensor?zone=` |
| **Farm Operations** | CRUD: `/api/v1/farms/:farmId/activities`, `/irrigation`, `/irrigation-schedules`, `/expenses`, `/harvests`, `/sales` |
| **Analytics, History & Export** | `GET /api/v1/farms/:farmId/analytics`, `GET /api/v1/farms/:farmId/history`, `POST /api/v1/farms/:farmId/exports` (CSV/Excel/PDF), `GET /api/v1/exports/:exportId` |
| **Notifications & Stream** | `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id`, `POST /api/v1/notifications/read-all`, `GET /api/v1/stream/events` (SSE) |

---

## 3. Standardised AI Inference API Contract (Addendum §45)

### Request Schema (Node Backend → Python FastAPI Worker)
```json
{
  "request_id": "uuid",
  "farm_id": "uuid",
  "section_id": "uuid | null",
  "input_asset_ids": ["uuid"],
  "input_source": "satellite | drone | ground_photo | soil_document",
  "capture_date": "2026-12-01T06:00:00Z",
  "geo_metadata": { "crs": "EPSG:4326", "georeferenced": true, "bbox": [] },
  "crop_context": { "crop": "Tomato", "variety": "Arka Rakshak", "stage": "flowering" },
  "model_task": "vegetation_segmentation | anomaly_detection | crop_doctor | soil_ocr",
  "requested_model_version": "latest | v1.0.0"
}
```

### Response Schema
```json
{
  "request_id": "uuid",
  "job_id": "uuid",
  "model_id": "unet-veg-rgb",
  "model_version": "1.0.0",
  "processing_status": "completed | failed | insufficient_quality",
  "prediction": {},
  "confidence": 0.84,
  "uncertainty_status": "confident | low_confidence | unknown_class | conflicting_evidence",
  "quality_info": { "passed": true, "blur_score": 0.91, "usable_area_pct": 94.2 },
  "evidence_references": ["asset_uuid_1"],
  "output_asset_ids": ["mask_uuid_1"],
  "processing_duration_ms": 1420,
  "error_info": null
}
```

---

## 4. Background Job State Machine (Part 25)
- **States:** `queued` → `validating` → `processing` → `post_processing` → `completed` (with `retrying`, `failed`, `cancelled`).
- **Cost & Deduplication Controls (§50):**
  - Idempotency key = `hash(input_asset_ids + model_id + model_version + processing_config)`.
  - If an identical valid result exists for the exact same model version, reuse it and record `reused_from_prediction_id` in the audit trail. Never silently reuse across different model versions.
