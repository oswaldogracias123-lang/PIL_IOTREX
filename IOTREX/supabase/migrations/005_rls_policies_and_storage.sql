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
