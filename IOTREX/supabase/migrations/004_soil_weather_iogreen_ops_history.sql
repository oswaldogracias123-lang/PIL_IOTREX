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
