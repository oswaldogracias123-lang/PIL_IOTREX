-- ============================================================================
-- IOFARMS Migration 003: Satellite, Drone, AI Registry, Anomalies & Crop Doctor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.satellite_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  api_base_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS public.satellite_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  provider_id UUID NOT NULL REFERENCES public.satellite_providers(id) ON DELETE RESTRICT,
  platform TEXT NOT NULL,
  collection TEXT NOT NULL,
  product_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ,
  scene_cloud_pct DOUBLE PRECISION,
  farm_coverage_pct DOUBLE PRECISION,
  available_bands JSONB NOT NULL DEFAULT '[]'::jsonb,
  quality_status TEXT NOT NULL DEFAULT 'pending',
  processing_version TEXT NOT NULL DEFAULT 'v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, provider_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_sat_obs_farm_time ON public.satellite_observations(farm_id, acquired_at DESC);

CREATE TABLE IF NOT EXISTS public.satellite_quality_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL UNIQUE REFERENCES public.satellite_observations(id) ON DELETE RESTRICT,
  valid_pixel_pct DOUBLE PRECISION NOT NULL,
  farm_cloud_pct DOUBLE PRECISION NOT NULL,
  shadow_pct DOUBLE PRECISION NOT NULL,
  nodata_pct DOUBLE PRECISION NOT NULL,
  usable_area_pct DOUBLE PRECISION NOT NULL,
  is_usable BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.satellite_indices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES public.satellite_observations(id) ON DELETE RESTRICT,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  index_type TEXT NOT NULL CHECK (index_type IN ('NDVI', 'NDRE', 'EVI', 'SAVI', 'GNDVI', 'NDMI')),
  mean_val DOUBLE PRECISION,
  min_val DOUBLE PRECISION,
  max_val DOUBLE PRECISION,
  std_val DOUBLE PRECISION,
  valid_pixel_count INT NOT NULL DEFAULT 0,
  resolution_m INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.image_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  owner_type TEXT NOT NULL,
  owner_id UUID,
  storage_bucket TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL,
  width_px INT,
  height_px INT,
  sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drone_flights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  flight_date DATE NOT NULL,
  operator_name TEXT,
  camera_model TEXT,
  sensor_type TEXT NOT NULL DEFAULT 'RGB' CHECK (sensor_type IN ('RGB', 'MULTISPECTRAL')),
  altitude_m DOUBLE PRECISION,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drone_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  flight_id UUID REFERENCES public.drone_flights(id),
  image_asset_id UUID NOT NULL REFERENCES public.image_assets(id) ON DELETE RESTRICT,
  uploaded_by UUID REFERENCES public.users(id),
  captured_at TIMESTAMPTZ,
  georef_verified BOOLEAN NOT NULL DEFAULT false,
  upload_status TEXT NOT NULL DEFAULT 'uploaded',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- AI Model Registry & Async Jobs (Part 25 + Addendum §45 & §50)
CREATE TABLE IF NOT EXISTS public.ai_model_registry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key TEXT NOT NULL,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  task TEXT NOT NULL,
  architecture TEXT NOT NULL,
  dataset_version TEXT NOT NULL DEFAULT '',
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  limitations TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  trained_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (model_key, version)
);

CREATE TABLE IF NOT EXISTS public.ai_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'validating', 'processing', 'post_processing', 'completed', 'failed', 'retrying', 'cancelled')
  ),
  idempotency_key TEXT UNIQUE,
  input_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  model_version_id UUID REFERENCES public.ai_model_registry(id),
  attempt_count INT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_farm_status ON public.ai_jobs(farm_id, status, created_at DESC);

-- Geographical Anomalies, 5 Area States & 7-Tier Evidence Provenance
CREATE TABLE IF NOT EXISTS public.affected_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  geom GEOMETRY(Polygon, 4326) CHECK (geom IS NULL OR ST_IsValid(geom)),
  area_sqm DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'GREY' CHECK (status IN ('GREEN', 'YELLOW', 'ORANGE', 'RED', 'GREY')),
  severity TEXT NOT NULL DEFAULT 'unknown',
  confidence DOUBLE PRECISION,
  evidence_quality TEXT NOT NULL DEFAULT 'insufficient',
  observed_at TIMESTAMPTZ,
  inspection_status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_affected_areas_geom ON public.affected_areas USING GIST(geom);

CREATE TABLE IF NOT EXISTS public.evidence_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  evidence_tier TEXT NOT NULL CHECK (
    evidence_tier IN ('raw', 'processed', 'prediction', 'interpretation', 'risk', 'farmer_confirmed', 'expert_confirmed')
  ),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  model_version TEXT,
  observed_at TIMESTAMPTZ,
  quality_score DOUBLE PRECISION,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.farm_intelligence_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  boundary_version_id UUID REFERENCES public.farm_boundary_versions(id),
  coverage_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  coverage_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  stale_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.crop_doctor_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  crop_cycle_id UUID REFERENCES public.crop_cycles(id),
  farmer_symptoms TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  uncertainty_state TEXT,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  context_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  next_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.risk_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  risk_category TEXT NOT NULL,
  severity TEXT NOT NULL,
  confidence DOUBLE PRECISION,
  missing_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  rule_or_model_version TEXT NOT NULL,
  explanation JSONB NOT NULL DEFAULT '{}'::jsonb,
  assessed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
