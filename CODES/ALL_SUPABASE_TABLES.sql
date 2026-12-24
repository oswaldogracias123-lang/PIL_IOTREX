-- ============================================================================
-- IOFARMS Migration 001: Extensions, Identity, Farmer Profiles & RBAC
-- Target: Supabase PostgreSQL 15+ with PostGIS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Generic updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Identity mirror linked to Supabase auth.users
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.farmer_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  phone TEXT,
  country TEXT NOT NULL DEFAULT 'India',
  state TEXT,
  district TEXT,
  avatar_url TEXT,
  onboarding_step INT NOT NULL DEFAULT 1 CHECK (onboarding_step BETWEEN 1 AND 9),
  onboarding_completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  language TEXT NOT NULL DEFAULT 'en',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  area_unit TEXT NOT NULL DEFAULT 'acres' CHECK (area_unit IN ('acres', 'hectares')),
  temp_unit TEXT NOT NULL DEFAULT 'C' CHECK (temp_unit IN ('C', 'F')),
  currency TEXT NOT NULL DEFAULT 'INR',
  default_farm_id UUID,
  dashboard_layout JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_farmer_profiles_updated_at BEFORE UPDATE ON public.farmer_profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_user_preferences_updated_at BEFORE UPDATE ON public.user_preferences
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- ============================================================================
-- IOFARMS Migration 002: Farms, PostGIS Boundaries, Virtual Sections & Crops
-- Non-destructive spatial versioning + geodesic area calculation (EPSG:4326)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.farms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  centroid GEOGRAPHY(Point, 4326),
  area_sqm DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (area_sqm >= 0),
  area_unit TEXT NOT NULL DEFAULT 'acres' CHECK (area_unit IN ('acres', 'hectares')),
  farm_type TEXT NOT NULL DEFAULT 'Mixed Farming',
  ownership_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farms_owner ON public.farms(owner_user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_farms_centroid ON public.farms USING GIST(centroid);

-- Shared farm RBAC memberships (Addendum §47)
CREATE TABLE IF NOT EXISTS public.farm_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'field_worker', 'expert', 'viewer')),
  invited_by UUID REFERENCES public.users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, user_id)
);

-- Versioned Farm Boundaries (never overwrites historical polygons)
CREATE TABLE IF NOT EXISTS public.farm_boundary_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  version_no INT NOT NULL CHECK (version_no >= 1),
  geom GEOMETRY(Polygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_sqm DOUBLE PRECISION NOT NULL CHECK (area_sqm > 0),
  perimeter_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  changed_by UUID REFERENCES public.users(id),
  change_reason TEXT NOT NULL DEFAULT '',
  valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_to TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, version_no)
);

CREATE INDEX IF NOT EXISTS idx_farm_boundary_versions_geom ON public.farm_boundary_versions USING GIST(geom);

CREATE TABLE IF NOT EXISTS public.farm_boundaries (
  farm_id UUID PRIMARY KEY REFERENCES public.farms(id) ON DELETE RESTRICT,
  current_version_id UUID NOT NULL REFERENCES public.farm_boundary_versions(id) ON DELETE RESTRICT,
  geom GEOMETRY(Polygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_sqm DOUBLE PRECISION NOT NULL CHECK (area_sqm > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farm_boundaries_geom ON public.farm_boundaries USING GIST(geom);

-- Virtual Sections & Section Versions
CREATE TABLE IF NOT EXISTS public.farm_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  color_hex TEXT NOT NULL DEFAULT '#15803d',
  geom GEOMETRY(Polygon, 4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_sqm DOUBLE PRECISION NOT NULL CHECK (area_sqm > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farm_sections_farm ON public.farm_sections(farm_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_farm_sections_geom ON public.farm_sections USING GIST(geom);

CREATE TABLE IF NOT EXISTS public.farm_section_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id UUID NOT NULL REFERENCES public.farm_sections(id) ON DELETE RESTRICT,
  version_no INT NOT NULL CHECK (version_no >= 1),
  geom GEOMETRY(Polygon, 4326) NOT NULL CHECK (ST_IsValid(geom)),
  area_sqm DOUBLE PRECISION NOT NULL CHECK (area_sqm > 0),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_to TIMESTAMPTZ,
  UNIQUE (section_id, version_no)
);

CREATE TABLE IF NOT EXISTS public.spatial_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  asset_type TEXT NOT NULL,
  geom GEOMETRY(Geometry, 4326) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irrigation_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  geom GEOMETRY(Geometry, 4326),
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Agriculture & Non-Destructive Crop Cycles
CREATE TABLE IF NOT EXISTS public.crop_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  scientific_name TEXT,
  category TEXT NOT NULL DEFAULT 'Vegetable',
  default_stages JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.crop_varieties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_id UUID NOT NULL REFERENCES public.crop_catalog(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  maturity_days INT,
  region_notes TEXT,
  UNIQUE (crop_id, name)
);

CREATE TABLE IF NOT EXISTS public.crop_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID NOT NULL REFERENCES public.farm_sections(id) ON DELETE RESTRICT,
  crop_id UUID REFERENCES public.crop_catalog(id),
  crop_name TEXT NOT NULL,
  variety_name TEXT NOT NULL DEFAULT '',
  season TEXT NOT NULL DEFAULT '',
  sowing_date DATE NOT NULL,
  expected_harvest_date DATE,
  actual_harvest_date DATE,
  irrigation_method TEXT NOT NULL DEFAULT '',
  previous_crop_name TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'aborted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crop_cycles_farm_section ON public.crop_cycles(farm_id, section_id, status);

CREATE TABLE IF NOT EXISTS public.crop_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID NOT NULL REFERENCES public.farm_sections(id) ON DELETE RESTRICT,
  crop_cycle_id UUID NOT NULL REFERENCES public.crop_cycles(id) ON DELETE RESTRICT,
  assigned_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  assigned_to TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.crop_stage_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_id UUID NOT NULL REFERENCES public.crop_catalog(id) ON DELETE RESTRICT,
  stage_key TEXT NOT NULL,
  display_order INT NOT NULL,
  expected_day_start INT,
  expected_day_end INT
);

CREATE TABLE IF NOT EXISTS public.crop_stage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_cycle_id UUID NOT NULL REFERENCES public.crop_cycles(id) ON DELETE RESTRICT,
  stage_key TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('farmer_confirmed', 'date_estimated', 'model_assisted')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TRIGGER trg_farms_updated_at BEFORE UPDATE ON public.farms
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_farm_sections_updated_at BEFORE UPDATE ON public.farm_sections
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_crop_cycles_updated_at BEFORE UPDATE ON public.crop_cycles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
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
-- ============================================================================
-- IOFARMS Migration 004: Soil, Weather, Optional IOGREEN, Ops, Finance & Audit
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.soil_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  lab_name TEXT NOT NULL DEFAULT '',
  report_date DATE,
  original_asset_id UUID REFERENCES public.image_assets(id),
  verification_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (
    verification_status IN ('uploaded', 'ocr_processing', 'awaiting_verification', 'verified', 'failed')
  ),
  verified_by UUID REFERENCES public.users(id),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.soil_samples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  soil_report_id UUID REFERENCES public.soil_reports(id),
  sample_code TEXT NOT NULL,
  location GEOGRAPHY(Point, 4326),
  sampled_at DATE,
  depth_cm TEXT,
  testing_method TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.soil_parameters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  soil_report_id UUID NOT NULL REFERENCES public.soil_reports(id) ON DELETE RESTRICT,
  soil_sample_id UUID REFERENCES public.soil_samples(id),
  parameter_code TEXT NOT NULL,
  raw_value DOUBLE PRECISION NOT NULL,
  raw_unit TEXT NOT NULL,
  normalized_value DOUBLE PRECISION,
  normalized_unit TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.weather_forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'open-meteo',
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL
);

-- Optional IOGREEN Integration (Scenario B — Read-only Hardware Telemetry)
CREATE TABLE IF NOT EXISTS public.connected_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('iogreen', 'copernicus', 'open_meteo')),
  status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'error')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  connected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, provider)
);

CREATE TABLE IF NOT EXISTS public.sensor_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  external_device_uid TEXT NOT NULL,
  device_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offline',
  last_heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, external_device_uid)
);

CREATE TABLE IF NOT EXISTS public.sensor_location_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sensor_device_id UUID NOT NULL REFERENCES public.sensor_devices(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  location GEOGRAPHY(Point, 4326),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_to TIMESTAMPTZ
);

-- Alerts & Farmer Inspection Lifecycle (Part 27)
CREATE TABLE IF NOT EXISTS public.alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  affected_area_id UUID REFERENCES public.affected_areas(id),
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('YELLOW', 'ORANGE', 'RED', 'INFO')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'inspecting', 'resolved', 'dismissed')),
  dedup_fingerprint TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_alerts_farm_status ON public.alerts(farm_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  alert_id UUID REFERENCES public.alerts(id),
  affected_area_id UUID REFERENCES public.affected_areas(id),
  inspector_id UUID REFERENCES public.users(id),
  notes TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL CHECK (
    outcome IN ('problem_found', 'no_problem_found', 'unable_to_verify', 'further_inspection', 'expert_pending', 'resolved')
  ),
  offline_client_id TEXT UNIQUE,
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  synced_at TIMESTAMPTZ DEFAULT now()
);

-- Operations & Finance (Parts 13–16)
CREATE TABLE IF NOT EXISTS public.farm_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  crop_cycle_id UUID REFERENCES public.crop_cycles(id),
  activity_type TEXT NOT NULL,
  activity_date DATE NOT NULL,
  quantity TEXT,
  unit TEXT,
  cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  recorded_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.irrigation_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  crop_cycle_id UUID REFERENCES public.crop_cycles(id),
  irrigation_date DATE NOT NULL,
  start_time TEXT,
  duration_minutes INT NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'Drip',
  water_liters DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('scheduled', 'completed', 'missed')),
  cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  crop_cycle_id UUID REFERENCES public.crop_cycles(id),
  linked_activity_id UUID REFERENCES public.farm_activities(id),
  expense_date DATE NOT NULL,
  category TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  vendor TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'UPI',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.harvest_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  crop_cycle_id UUID REFERENCES public.crop_cycles(id),
  crop_name TEXT NOT NULL,
  harvest_date DATE NOT NULL,
  quantity_kg DOUBLE PRECISION NOT NULL CHECK (quantity_kg > 0),
  area_acres DOUBLE PRECISION NOT NULL CHECK (area_acres > 0),
  grade TEXT NOT NULL DEFAULT 'Grade A',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  harvest_id UUID NOT NULL REFERENCES public.harvest_records(id) ON DELETE RESTRICT,
  buyer TEXT NOT NULL,
  market TEXT NOT NULL DEFAULT '',
  quantity_sold_kg DOUBLE PRECISION NOT NULL CHECK (quantity_sold_kg > 0),
  price_per_kg NUMERIC(12, 2) NOT NULL CHECK (price_per_kg >= 0),
  revenue NUMERIC(14, 2) NOT NULL CHECK (revenue >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  sale_date DATE NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Paid',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- History, Notifications & Audit
CREATE TABLE IF NOT EXISTS public.farm_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.farm_sections(id),
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  summary TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  farm_id UUID REFERENCES public.farms(id),
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'GREY',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  action_route TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.users(id),
  farm_id UUID REFERENCES public.farms(id),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- ============================================================================
-- IOFARMS Migration 005: Row Level Security (RLS) & Private Storage Buckets
-- Enforces strict tenant isolation across all farmer-owned tables.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_farm_access(p_farm_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.farms f
    WHERE f.id = p_farm_id
      AND f.deleted_at IS NULL
      AND (
        f.owner_user_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.farm_memberships m
          WHERE m.farm_id = f.id
            AND m.user_id = auth.uid()
            AND m.status = 'active'
        )
      )
  );
$$;

-- Identity Tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farmer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_self_access ON public.users
  FOR ALL USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY profiles_self_access ON public.farmer_profiles
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY preferences_self_access ON public.user_preferences
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Farms & Memberships
ALTER TABLE public.farms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY farms_tenant_select ON public.farms
  FOR SELECT USING (public.has_farm_access(id));
CREATE POLICY farms_owner_insert ON public.farms
  FOR INSERT WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY farms_owner_update ON public.farms
  FOR UPDATE USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY memberships_tenant_select ON public.farm_memberships
  FOR SELECT USING (user_id = auth.uid() OR public.has_farm_access(farm_id));

-- Apply tenant isolation policy to all farm_id-scoped tables
DO $$
DECLARE
  tbl TEXT;
  farm_tables TEXT[] := ARRAY[
    'farm_boundaries',
    'farm_boundary_versions',
    'farm_sections',
    'spatial_assets',
    'irrigation_assets',
    'crop_cycles',
    'crop_assignments',
    'satellite_observations',
    'satellite_indices',
    'image_assets',
    'drone_flights',
    'drone_uploads',
    'ai_jobs',
    'affected_areas',
    'evidence_records',
    'farm_intelligence_snapshots',
    'crop_doctor_reports',
    'risk_assessments',
    'soil_reports',
    'soil_samples',
    'weather_forecasts',
    'connected_services',
    'sensor_devices',
    'alerts',
    'inspections',
    'farm_activities',
    'irrigation_records',
    'expenses',
    'harvest_records',
    'sales_records',
    'farm_history'
  ];
BEGIN
  FOREACH tbl IN ARRAY farm_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (public.has_farm_access(farm_id)) WITH CHECK (public.has_farm_access(farm_id));',
      tbl || '_tenant_isolation',
      tbl
    );
  END LOOP;
END $$;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notifications_self_access ON public.notifications
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_read_own ON public.audit_logs
  FOR SELECT USING (actor_user_id = auth.uid() OR (farm_id IS NOT NULL AND public.has_farm_access(farm_id)));

-- Private Storage Buckets (signed URLs issued server-side only)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('drone-imagery', 'drone-imagery', false),
  ('crop-doctor-photos', 'crop-doctor-photos', false),
  ('inspection-photos', 'inspection-photos', false),
  ('soil-reports', 'soil-reports', false),
  ('expense-bills', 'expense-bills', false),
  ('exports', 'exports', false)
ON CONFLICT (id) DO NOTHING;
-- 006_correction_requests_and_thermal.sql
-- Adds locked-farm formal correction workflow, scientifically honest thermal evidence,
-- and registration confirmation audit support.

ALTER TABLE public.farms
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS registration_confirmed_by UUID REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS original_boundary_evidence_ref TEXT;

CREATE TABLE IF NOT EXISTS public.farm_correction_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES public.users(id),
  issue_category TEXT NOT NULL CHECK (issue_category IN ('boundary_error', 'zone_error', 'area_mismatch', 'identity_correction', 'other')),
  explanation TEXT NOT NULL,
  affected_area_geom geometry(Polygon, 4326),
  proposed_boundary_geom geometry(Polygon, 4326),
  proposed_area_sqm DOUBLE PRECISION,
  original_boundary_version_id UUID REFERENCES public.farm_boundary_versions(id),
  applied_boundary_version_id UUID REFERENCES public.farm_boundary_versions(id),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'under_review', 'approved', 'applied', 'rejected')),
  confirmed_by UUID REFERENCES public.users(id),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_correction_requests_farm ON public.farm_correction_requests(farm_id, created_at DESC);

CREATE TRIGGER set_updated_at_farm_correction_requests
  BEFORE UPDATE ON public.farm_correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.thermal_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  section_id UUID REFERENCES public.farm_sections(id) ON DELETE SET NULL,
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('actual_thermal_imagery', 'direct_temperature_sensor', 'ai_inferred_heat_stress')),
  is_estimate BOOLEAN NOT NULL DEFAULT FALSE,
  observed_at TIMESTAMPTZ NOT NULL,
  min_temp_c DOUBLE PRECISION,
  max_temp_c DOUBLE PRECISION,
  mean_temp_c DOUBLE PRECISION,
  crop_threshold_c DOUBLE PRECISION,
  stress_level TEXT NOT NULL DEFAULT 'unavailable' CHECK (stress_level IN ('cool_normal', 'elevated', 'high_stress', 'critical', 'unavailable')),
  source_reference TEXT,
  calibration_status TEXT DEFAULT 'unknown',
  summary_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_thermal_observations_farm_time ON public.thermal_observations(farm_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_thermal_observations_section ON public.thermal_observations(section_id, observed_at DESC);

ALTER TABLE public.farm_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thermal_observations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "farm_correction_requests_access" ON public.farm_correction_requests;
CREATE POLICY "farm_correction_requests_access" ON public.farm_correction_requests
  FOR ALL USING (public.has_farm_access(farm_id))
  WITH CHECK (public.has_farm_access(farm_id));

DROP POLICY IF EXISTS "thermal_observations_access" ON public.thermal_observations;
CREATE POLICY "thermal_observations_access" ON public.thermal_observations
  FOR ALL USING (public.has_farm_access(farm_id))
  WITH CHECK (public.has_farm_access(farm_id));
-- ============================================================================
-- Migration 007: Dedicated `iogreen` Schema in Supabase (Separated from `public` IOFARMS)
-- Maps all 17 IOGREEN MongoDB collections into structured PostgreSQL tables.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS iogreen;

-- 1. Users
CREATE TABLE IF NOT EXISTS iogreen.users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  phone TEXT,
  password_hash TEXT,
  role TEXT DEFAULT 'operator',
  last_login_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 2. Devices
CREATE TABLE IF NOT EXISTS iogreen.devices (
  id TEXT PRIMARY KEY,
  device_uid TEXT,
  device_id TEXT,
  device_name TEXT,
  device_type TEXT,
  status TEXT,
  location TEXT,
  esp32_cam_stream_url TEXT,
  last_ping TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 3. Sensors
CREATE TABLE IF NOT EXISTS iogreen.sensors (
  id TEXT PRIMARY KEY,
  sensor_id TEXT,
  device_id TEXT,
  sensor_name TEXT,
  sensor_model TEXT,
  sensor_type TEXT,
  unit_of_measurement TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 4. Device Controls (Actuators: Water Pump, Grow Lights, etc.)
CREATE TABLE IF NOT EXISTS iogreen.device_controls (
  id TEXT PRIMARY KEY,
  name TEXT,
  actuator_type TEXT,
  control_mode TEXT,
  current_state TEXT,
  pin INTEGER,
  updated_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 5. Air Quality Logs (ESP32 Node 1)
CREATE TABLE IF NOT EXISTS iogreen.air_quality_logs (
  id TEXT PRIMARY KEY,
  log_id TEXT,
  device_id TEXT,
  air_status TEXT,
  air_quality_score DOUBLE PRECISION,
  aqi_index DOUBLE PRECISION,
  co2_ppm DOUBLE PRECISION,
  pm2_5 DOUBLE PRECISION,
  pm10 DOUBLE PRECISION,
  smoke_gas_status TEXT,
  current_temperature DOUBLE PRECISION,
  avg_temperature DOUBLE PRECISION,
  min_temperature DOUBLE PRECISION,
  max_temperature DOUBLE PRECISION,
  current_humidity DOUBLE PRECISION,
  avg_humidity DOUBLE PRECISION,
  min_humidity DOUBLE PRECISION,
  max_humidity DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_iogreen_air_recorded_at ON iogreen.air_quality_logs (recorded_at DESC);

-- 6. Water Quality Logs (ESP32 Node 2)
CREATE TABLE IF NOT EXISTS iogreen.water_quality_logs (
  id TEXT PRIMARY KEY,
  log_id TEXT,
  device_id TEXT,
  water_status TEXT,
  current_ph DOUBLE PRECISION,
  avg_ph DOUBLE PRECISION,
  min_ph DOUBLE PRECISION,
  max_ph DOUBLE PRECISION,
  tds_ppm DOUBLE PRECISION,
  turbidity_ntu DOUBLE PRECISION,
  dissolved_oxygen_mg_l DOUBLE PRECISION,
  conductivity_us_cm DOUBLE PRECISION,
  current_water_temp DOUBLE PRECISION,
  avg_water_temp DOUBLE PRECISION,
  min_water_temp DOUBLE PRECISION,
  max_water_temp DOUBLE PRECISION,
  water_tank_level_percent DOUBLE PRECISION,
  pump_status TEXT,
  recorded_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_iogreen_water_recorded_at ON iogreen.water_quality_logs (recorded_at DESC);

-- 7. Soil Moisture Logs
CREATE TABLE IF NOT EXISTS iogreen.soil_moisture_logs (
  id TEXT PRIMARY KEY,
  log_id TEXT,
  device_id TEXT,
  moisture_percentage DOUBLE PRECISION,
  moisture_category TEXT,
  soil_temperature_celsius DOUBLE PRECISION,
  relay_pump_active BOOLEAN,
  recorded_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_iogreen_soil_recorded_at ON iogreen.soil_moisture_logs (recorded_at DESC);

-- 8. Light Intensity Logs
CREATE TABLE IF NOT EXISTS iogreen.light_intensity_logs (
  id TEXT PRIMARY KEY,
  log_id TEXT,
  device_id TEXT,
  lux_value DOUBLE PRECISION,
  grow_lights_active BOOLEAN,
  recorded_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_iogreen_light_recorded_at ON iogreen.light_intensity_logs (recorded_at DESC);

-- 9. Plant Growth Logs
CREATE TABLE IF NOT EXISTS iogreen.plant_growth_logs (
  id TEXT PRIMARY KEY,
  log_id TEXT,
  device_id TEXT,
  crop_name TEXT,
  batch_identifier TEXT,
  plant_height_cm DOUBLE PRECISION,
  leaf_count INTEGER,
  growth_stage TEXT,
  health_index DOUBLE PRECISION,
  crop_health_status TEXT,
  disease_risk TEXT,
  nitrogen_level DOUBLE PRECISION,
  phosphorus_level DOUBLE PRECISION,
  potassium_level DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_iogreen_plant_recorded_at ON iogreen.plant_growth_logs (recorded_at DESC);

-- 10. Disease Detection Logs
CREATE TABLE IF NOT EXISTS iogreen.disease_detection_logs (
  id TEXT PRIMARY KEY,
  crop_name TEXT,
  disease_name TEXT,
  confidence_score DOUBLE PRECISION,
  severity_level TEXT,
  detection_source TEXT,
  treatment_advice TEXT,
  last_synced_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 11. Pest Detection Logs
CREATE TABLE IF NOT EXISTS iogreen.pest_detection_logs (
  id TEXT PRIMARY KEY,
  pest_log_id TEXT,
  device_id TEXT,
  target_crop TEXT,
  pest_detected TEXT,
  pest_count INTEGER,
  severity_level TEXT,
  ai_confidence DOUBLE PRECISION,
  sector_zone TEXT,
  detection_source TEXT,
  recommended_action TEXT,
  treatment_applied TEXT,
  detected_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 12. Alerts
CREATE TABLE IF NOT EXISTS iogreen.alerts (
  id TEXT PRIMARY KEY,
  alert_id TEXT,
  device_id TEXT,
  module_name TEXT,
  alert_level TEXT,
  title TEXT,
  message TEXT,
  is_resolved BOOLEAN DEFAULT false,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 13. Recommendations Intelligence
CREATE TABLE IF NOT EXISTS iogreen.recommendations_intelligence (
  id TEXT PRIMARY KEY,
  recommendation_id TEXT,
  device_id TEXT,
  module_name TEXT,
  recommendation_text TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 14. System Events
CREATE TABLE IF NOT EXISTS iogreen.system_events (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  device_id TEXT,
  module_name TEXT,
  icon TEXT,
  title TEXT,
  event_level TEXT,
  details TEXT,
  event_time TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 15. LED State
CREATE TABLE IF NOT EXISTS iogreen.led_state (
  id TEXT PRIMARY KEY,
  device_uid TEXT,
  power BOOLEAN,
  brightness INTEGER,
  preset TEXT,
  ble_connected BOOLEAN,
  last_result JSONB,
  rgb JSONB,
  address TEXT,
  last_updated TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 16. LED Commands
CREATE TABLE IF NOT EXISTS iogreen.led_commands (
  id TEXT PRIMARY KEY,
  device_uid TEXT,
  action TEXT,
  status TEXT,
  payload JSONB,
  result JSONB,
  created_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- 17. System Runtime Config
CREATE TABLE IF NOT EXISTS iogreen.system_runtime_config (
  id TEXT PRIMARY KEY,
  ai_server_url TEXT,
  camera_stream_url TEXT,
  updated_at TIMESTAMPTZ,
  raw_doc JSONB DEFAULT '{}'::jsonb
);

-- Expose `iogreen` schema cleanly alongside `public` (IOFARMS)
GRANT USAGE ON SCHEMA iogreen TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA iogreen TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA iogreen TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA iogreen GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;

-- Allow PostgREST API access to both `public` (IOFARMS) and `iogreen` (IOGREEN)
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, storage, graphql_public, iogreen';
NOTIFY pgrst, 'reload config';
-- ============================================================================
-- Migration 008: close open tables and fix account / farm creation
-- Safe to run more than once. Deletes no data.
-- ============================================================================

-- 1. Migration 007 gave the public `anon` key full access to every iogreen table,
--    including iogreen.users.password_hash. No client app uses this schema any more,
--    so only the server-side service_role keeps access.
DO $$
DECLARE
  tbl RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'iogreen') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA iogreen FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA iogreen FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON SCHEMA iogreen FROM PUBLIC, anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA iogreen REVOKE ALL ON TABLES FROM anon, authenticated;
    FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'iogreen' LOOP
      EXECUTE format('ALTER TABLE iogreen.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
    END LOOP;
  END IF;
END $$;

-- 2. Nothing created public.users rows, so every farm, profile and preference insert
--    failed its foreign key. Mirror auth.users automatically.
CREATE OR REPLACE FUNCTION public.handle_auth_user_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.users (id, email)
  VALUES (NEW.id, COALESCE(NULLIF(NEW.email, ''), NEW.id::text))
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_auth_user_mirror ON auth.users;
CREATE TRIGGER trg_auth_user_mirror
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_change();

INSERT INTO public.users (id, email)
SELECT id, COALESCE(NULLIF(email, ''), id::text) FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- 3. A SECURITY DEFINER function without a fixed search_path can be hijacked.
CREATE OR REPLACE FUNCTION public.has_farm_access(p_farm_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.farms f
    WHERE f.id = p_farm_id
      AND f.deleted_at IS NULL
      AND (
        f.owner_user_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.farm_memberships m
          WHERE m.farm_id = f.id
            AND m.user_id = auth.uid()
            AND m.status = 'active'
        )
      )
  );
$$;

-- 4. has_farm_access() cannot see a row that the same statement is inserting or
--    soft-deleting, so INSERT/UPDATE ... RETURNING on farms was rejected.
DROP POLICY IF EXISTS farms_tenant_select ON public.farms;
CREATE POLICY farms_tenant_select ON public.farms
  FOR SELECT USING (owner_user_id = auth.uid() OR public.has_farm_access(id));

-- 5. Tables that never had row level security.
ALTER TABLE public.farm_section_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS farm_section_versions_tenant_isolation ON public.farm_section_versions;
CREATE POLICY farm_section_versions_tenant_isolation ON public.farm_section_versions
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.farm_sections s WHERE s.id = section_id AND public.has_farm_access(s.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.farm_sections s WHERE s.id = section_id AND public.has_farm_access(s.farm_id)));

ALTER TABLE public.crop_stage_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crop_stage_events_tenant_isolation ON public.crop_stage_events;
CREATE POLICY crop_stage_events_tenant_isolation ON public.crop_stage_events
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.crop_cycles c WHERE c.id = crop_cycle_id AND public.has_farm_access(c.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.crop_cycles c WHERE c.id = crop_cycle_id AND public.has_farm_access(c.farm_id)));

ALTER TABLE public.satellite_quality_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS satellite_quality_reports_tenant_isolation ON public.satellite_quality_reports;
CREATE POLICY satellite_quality_reports_tenant_isolation ON public.satellite_quality_reports
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.satellite_observations o WHERE o.id = observation_id AND public.has_farm_access(o.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.satellite_observations o WHERE o.id = observation_id AND public.has_farm_access(o.farm_id)));

ALTER TABLE public.soil_parameters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS soil_parameters_tenant_isolation ON public.soil_parameters;
CREATE POLICY soil_parameters_tenant_isolation ON public.soil_parameters
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.soil_reports r WHERE r.id = soil_report_id AND public.has_farm_access(r.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.soil_reports r WHERE r.id = soil_report_id AND public.has_farm_access(r.farm_id)));

ALTER TABLE public.sensor_location_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sensor_location_history_tenant_isolation ON public.sensor_location_history;
CREATE POLICY sensor_location_history_tenant_isolation ON public.sensor_location_history
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.sensor_devices d WHERE d.id = sensor_device_id AND public.has_farm_access(d.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.sensor_devices d WHERE d.id = sensor_device_id AND public.has_farm_access(d.farm_id)));

-- Shared reference data: everyone may read it, only service_role may change it.
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'crop_catalog', 'crop_varieties', 'crop_stage_definitions', 'satellite_providers', 'ai_model_registry'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tbl || '_read_all', tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (true)', tbl || '_read_all', tbl);
  END LOOP;
END $$;
-- ============================================================================
-- Migration 009: IOTREX Hardware Live Telemetry & Auto-Unpacked SQL Tables
--   1. public.iotrex_live_telemetry      (Raw JSONB POST target for ADIY R32 ESP32)
--   2. public.iotrex_main_node_readings  (Structured SQL columns for Main Node)
--   3. public.iotrex_zone_node_readings  (Structured SQL columns for Zone 1 & Zone 2 STM32s)
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Raw ingest table (ESP32 POSTs {"node_id":"main-node-1","payload":{...}} here)
CREATE TABLE IF NOT EXISTS public.iotrex_live_telemetry (
  id BIGSERIAL PRIMARY KEY,
  node_id TEXT NOT NULL DEFAULT 'main-node-1',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iotrex_live_telemetry_created_at
  ON public.iotrex_live_telemetry (created_at DESC);

-- 2. Structured Main Node table (ESP32 ADIY R32: Rain, Pump, Turbidity, TDS, pH)
CREATE TABLE IF NOT EXISTS public.iotrex_main_node_readings (
  id BIGSERIAL PRIMARY KEY,
  telemetry_id BIGINT REFERENCES public.iotrex_live_telemetry(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL DEFAULT 'main-node-1',
  wifi_ok BOOLEAN,
  ip TEXT,
  rssi INT,
  rain_raw INT,
  rain_detected BOOLEAN,
  pump_on BOOLEAN,
  turbidity_raw INT,
  tds_raw INT,
  ph_raw INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iotrex_main_node_readings_created_at
  ON public.iotrex_main_node_readings (created_at DESC);

-- 3. Structured STM32 Sub-Node table (Zones 1, 2, ...: Soil v0.2, DHT11, MQ135, MQ2)
CREATE TABLE IF NOT EXISTS public.iotrex_zone_node_readings (
  id BIGSERIAL PRIMARY KEY,
  telemetry_id BIGINT REFERENCES public.iotrex_live_telemetry(id) ON DELETE CASCADE,
  main_reading_id BIGINT REFERENCES public.iotrex_main_node_readings(id) ON DELETE CASCADE,
  zone INT NOT NULL,
  soil_raw INT,
  soil_pct INT,
  temp_c DOUBLE PRECISION,
  humidity_pct DOUBLE PRECISION,
  mq135_raw INT,
  mq2_raw INT,
  dht_ok BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iotrex_zone_node_readings_zone_created_at
  ON public.iotrex_zone_node_readings (zone, created_at DESC);

-- 4. Trigger: automatically unpack every ESP32 JSON POST into structured SQL rows
CREATE OR REPLACE FUNCTION public.unpack_iotrex_live_telemetry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_main_id BIGINT;
  v_p JSONB := NEW.payload;
  v_z JSONB;
  v_key TEXT;
BEGIN
  INSERT INTO public.iotrex_main_node_readings (
    telemetry_id, node_id, wifi_ok, ip, rssi,
    rain_raw, rain_detected, pump_on,
    turbidity_raw, tds_raw, ph_raw, created_at
  )
  VALUES (
    NEW.id,
    NEW.node_id,
    (v_p ->> 'wifi_ok')::BOOLEAN,
    NULLIF(v_p ->> 'ip', ''),
    (v_p ->> 'rssi')::INT,
    (v_p ->> 'rain_raw')::INT,
    (v_p ->> 'rain_detected')::BOOLEAN,
    (v_p ->> 'pump_on')::BOOLEAN,
    (v_p ->> 'turbidity_raw')::INT,
    (v_p ->> 'tds_raw')::INT,
    (v_p ->> 'ph_raw')::INT,
    NEW.created_at
  )
  RETURNING id INTO v_main_id;

  FOREACH v_key IN ARRAY ARRAY['zone1', 'zone2', 'zone3'] LOOP
    v_z := v_p -> v_key;
    IF v_z IS NOT NULL AND jsonb_typeof(v_z) = 'object' THEN
      INSERT INTO public.iotrex_zone_node_readings (
        telemetry_id, main_reading_id, zone,
        soil_raw, soil_pct, temp_c, humidity_pct,
        mq135_raw, mq2_raw, dht_ok, created_at
      )
      VALUES (
        NEW.id,
        v_main_id,
        COALESCE((v_z ->> 'zone')::INT, SUBSTRING(v_key FROM '[0-9]+')::INT),
        (v_z ->> 'soil_raw')::INT,
        (v_z ->> 'soil_pct')::INT,
        (v_z ->> 'temp_c')::DOUBLE PRECISION,
        (v_z ->> 'humidity_pct')::DOUBLE PRECISION,
        (v_z ->> 'mq135_raw')::INT,
        (v_z ->> 'mq2_raw')::INT,
        (v_z ->> 'dht_ok')::BOOLEAN,
        NEW.created_at
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_unpack_iotrex_live_telemetry ON public.iotrex_live_telemetry;
CREATE TRIGGER trg_unpack_iotrex_live_telemetry
  AFTER INSERT ON public.iotrex_live_telemetry
  FOR EACH ROW
  EXECUTE FUNCTION public.unpack_iotrex_live_telemetry();

-- 5. Row Level Security & Policies
ALTER TABLE public.iotrex_live_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iotrex_main_node_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iotrex_zone_node_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow ESP32 telemetry insert" ON public.iotrex_live_telemetry;
CREATE POLICY "Allow ESP32 telemetry insert"
  ON public.iotrex_live_telemetry
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow telemetry read" ON public.iotrex_live_telemetry;
CREATE POLICY "Allow telemetry read"
  ON public.iotrex_live_telemetry
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow main node readings read" ON public.iotrex_main_node_readings;
CREATE POLICY "Allow main node readings read"
  ON public.iotrex_main_node_readings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow zone node readings read" ON public.iotrex_zone_node_readings;
CREATE POLICY "Allow zone node readings read"
  ON public.iotrex_zone_node_readings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 6. Explicit table & sequence grants for Supabase PostgREST roles (RLS enforces row isolation)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT ON public.iotrex_live_telemetry TO anon, authenticated;
GRANT SELECT ON public.iotrex_main_node_readings, public.iotrex_zone_node_readings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON public.crop_catalog, public.crop_varieties, public.crop_stage_definitions, public.satellite_providers, public.ai_model_registry TO anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;


-- ============================================================================
-- Migration 010: Manual water pump control
--   The web app asks for the pump with iotrex_set_pump(). The ESP32 main node asks every few
--   seconds what the pump should do with iotrex_pump_state().
--   Only accounts listed in iotrex_node_owners can switch a pump: the app's public key is visible
--   to everyone, so it must never be enough.
-- Safe to run multiple times (idempotent).
--
-- AFTER RUNNING IT, allow your own account once (use the email you log in to IOTREX with):
--   INSERT INTO public.iotrex_node_owners (node_id, user_id)
--   SELECT 'main-node-1', id FROM auth.users WHERE email = 'you@example.com'
--   ON CONFLICT DO NOTHING;
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.iotrex_node_owners (
  node_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (node_id, user_id)
);

-- One row for every press of the button, so there is a record of who switched the pump and when.
CREATE TABLE IF NOT EXISTS public.iotrex_pump_commands (
  id BIGSERIAL PRIMARY KEY,
  node_id TEXT NOT NULL,
  turn_on BOOLEAN NOT NULL,
  stop_at TIMESTAMPTZ NOT NULL,
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iotrex_pump_commands_node
  ON public.iotrex_pump_commands (node_id, id DESC);

-- No policies on purpose: both tables can only be used through the functions below.
ALTER TABLE public.iotrex_node_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iotrex_pump_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iotrex_node_owners, public.iotrex_pump_commands FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.iotrex_set_pump(p_node TEXT, p_on BOOLEAN, p_minutes INT DEFAULT 10)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.iotrex_pump_commands;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.iotrex_node_owners WHERE node_id = p_node AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'NOT_OWNER' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.iotrex_pump_commands (node_id, turn_on, stop_at, requested_by)
  VALUES (
    p_node,
    COALESCE(p_on, false),
    -- The pump never runs longer than 30 minutes for one press.
    now() + make_interval(mins => LEAST(30, GREATEST(1, COALESCE(p_minutes, 10)))),
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'on', v_row.turn_on, 'stop_at', v_row.stop_at);
END;
$$;

-- For the ESP32: 'command id|1 or 0|seconds left'. Seconds are used because the board has no clock.
CREATE OR REPLACE FUNCTION public.iotrex_pump_state(p_node TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT c.id || '|' || (c.turn_on AND c.stop_at > now())::INT || '|'
             || CASE WHEN c.turn_on THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM c.stop_at - now())))::INT ELSE 0 END
      FROM public.iotrex_pump_commands c
      WHERE c.node_id = p_node
      ORDER BY c.id DESC
      LIMIT 1
    ),
    '0|0|0'
  );
$$;

REVOKE ALL ON FUNCTION public.iotrex_set_pump(TEXT, BOOLEAN, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.iotrex_pump_state(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.iotrex_set_pump(TEXT, BOOLEAN, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.iotrex_pump_state(TEXT) TO anon, authenticated;
