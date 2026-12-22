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
