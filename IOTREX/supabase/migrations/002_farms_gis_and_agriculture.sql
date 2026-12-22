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
