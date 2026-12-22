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
