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
