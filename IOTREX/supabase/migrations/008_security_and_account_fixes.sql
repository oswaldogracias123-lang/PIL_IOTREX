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
