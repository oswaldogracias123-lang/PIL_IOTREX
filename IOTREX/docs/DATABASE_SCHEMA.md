# IOTREX — Database Schema Plan (Supabase PostgreSQL + PostGIS)

## 1. Core Database Rules
- **Primary Keys:** `UUID` (`gen_random_uuid()`) across all entities.
- **Tenant Isolation:** Every farmer-owned table carries `owner_user_id` and/or `farm_id` with **Row Level Security (RLS)** enabled and tested.
- **Spatial Reference:** Store canonical polygons/points in `EPSG:4326` (`geography` / `geometry(Polygon, 4326)`), compute areas using geodesic `ST_Area(geom::geography)` (never raw degree arithmetic).
- **Non-Destructive History:** Boundaries, sections, crop cycles, and sensor locations are **versioned** — edits insert a new version rather than destroying historical provenance.
- **Soft Deletion:** Use `deleted_at TIMESTAMPTZ` where records anchor historical evidence; avoid destructive `ON DELETE CASCADE` on evidence/audit tables.
- **Standard Columns:** `created_at TIMESTAMPTZ DEFAULT now()`, `updated_at TIMESTAMPTZ DEFAULT now()`.

---

## 2. Complete Table Inventory (14 Domains)

### 2.1 Identity & Access
- `users` (mirrored from `auth.users`)
- `farmer_profiles` (`user_id`, `full_name`, `phone`, `country`, `state`, `district`, `avatar_url`, `onboarding_step`, `onboarding_completed_at`)
- `user_preferences` (`user_id`, `language`, `timezone`, `area_unit`, `temp_unit`, `currency`, `default_farm_id`, `dashboard_layout JSONB`)
- `farm_memberships` (`farm_id`, `user_id`, `role` CHECK `owner | manager | field_worker | expert | viewer`, `invited_by`, `status`)

### 2.2 Farm & GIS (PostGIS)
- `farms` (`id`, `owner_user_id`, `name`, `description`, `country`, `state`, `district`, `centroid GEOGRAPHY(Point, 4326)`, `area_sqm`, `area_unit`, `farm_type`, `ownership_info`, `status`, `deleted_at`)
- `farm_boundaries` (`id`, `farm_id`, `current_version_id`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `is_valid`)
- `farm_boundary_versions` (`id`, `farm_id`, `version_no`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `changed_by`, `change_reason`, `valid_from`, `valid_to`)
- `farm_sections` (`id`, `farm_id`, `name`, `color_hex`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `status`, `deleted_at`)
- `farm_section_versions` (`id`, `section_id`, `version_no`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `valid_from`, `valid_to`)
- `spatial_assets` (`id`, `farm_id`, `section_id`, `asset_type`, `geom GEOMETRY(Geometry, 4326)`, `metadata JSONB`)
- `irrigation_assets` (`id`, `farm_id`, `section_id`, `name`, `asset_type`, `geom GEOMETRY(Geometry, 4326)`, `status`)
- `soil_samples` (`id`, `farm_id`, `section_id`, `sample_code`, `location GEOGRAPHY(Point, 4326)`, `sampled_at`, `depth_cm`, `lab_name`, `testing_method`, `report_id`)

### 2.3 Agriculture
- `crop_catalog` (`id`, `name`, `scientific_name`, `category`, `default_stages JSONB`)
- `crop_varieties` (`id`, `crop_id`, `name`, `maturity_days`, `region_notes`)
- `crop_cycles` (`id`, `farm_id`, `section_id`, `crop_id`, `variety_id`, `season`, `sowing_date`, `expected_harvest_date`, `actual_harvest_date`, `irrigation_method`, `previous_crop_id`, `status`)
- `crop_assignments` (`id`, `farm_id`, `section_id`, `crop_cycle_id`, `assigned_from`, `assigned_to`)
- `crop_stage_definitions` (`id`, `crop_id`, `stage_key`, `display_order`, `expected_day_start`, `expected_day_end`)
- `crop_stage_events` (`id`, `crop_cycle_id`, `stage_key`, `source_type` CHECK `farmer_confirmed | date_estimated | model_assisted`, `recorded_at`, `notes`)

### 2.4 Satellite (IO Sentinel)
- `satellite_providers` (`id`, `code`, `name`, `api_base_url`, `status`)
- `satellite_observations` (`id`, `farm_id`, `provider_id`, `platform`, `collection`, `product_id`, `item_id`, `acquired_at`, `processed_at`, `scene_cloud_pct`, `farm_coverage_pct`, `available_bands JSONB`, `quality_status`, `processing_version`, UNIQUE(`farm_id`, `provider_id`, `item_id`))
- `satellite_assets` (`id`, `observation_id`, `asset_role`, `band_name`, `resolution_m`, `storage_path`, `crs`)
- `satellite_processing_jobs` (`id`, `observation_id`, `farm_id`, `status`, `attempt_count`, `started_at`, `completed_at`, `error_code`, `error_message`)
- `satellite_indices` (`id`, `observation_id`, `farm_id`, `section_id`, `index_type` CHECK `NDVI | NDRE | EVI | SAVI | GNDVI | NDMI`, `mean_val`, `min_val`, `max_val`, `std_val`, `valid_pixel_count`, `resolution_m`, `raster_asset_id`)
- `satellite_raster_metadata` (`id`, `observation_id`, `bounds_geom GEOMETRY(Polygon, 4326)`, `crs`, `pixel_size_m`, `scaling_applied`, `preview_url`)
- `satellite_quality_reports` (`id`, `observation_id`, `valid_pixel_pct`, `farm_cloud_pct`, `shadow_pct`, `nodata_pct`, `usable_area_pct`, `is_usable`)

### 2.5 Drone & Imagery
- `drone_flights` (`id`, `farm_id`, `flight_date`, `operator_name`, `camera_model`, `sensor_type` CHECK `RGB | MULTISPECTRAL`, `altitude_m`, `notes`)
- `drone_uploads` (`id`, `farm_id`, `section_id`, `flight_id`, `uploaded_by`, `captured_at`, `upload_status`, `georef_verified`)
- `image_assets` (`id`, `farm_id`, `owner_type`, `owner_id`, `storage_bucket`, `storage_path`, `mime_type`, `byte_size`, `width_px`, `height_px`, `sha256`)
- `image_metadata` (`id`, `image_asset_id`, `exif JSONB`, `gps_lat`, `gps_lon`, `altitude_m`, `camera_model`, `captured_at`)
- `image_quality_reports` (`id`, `image_asset_id`, `blur_score`, `exposure_status`, `shadow_ratio`, `obstruction_flag`, `passed`, `rejection_reason`)
- `image_georeferencing` (`id`, `image_asset_id`, `method`, `crs`, `footprint GEOMETRY(Polygon, 4326)`, `accuracy_m`, `is_verified`)
- `image_analyses` (`id`, `farm_id`, `section_id`, `image_asset_id`, `model_version_id`, `vegetation_coverage_pct`, `density_score`, `metrics JSONB`, `created_at`)
- `segmentation_results` (`id`, `image_analysis_id`, `mask_asset_id`, `overlay_asset_id`, `class_breakdown JSONB`, `valid_pixels`)

### 2.6 AI, Anomalies & Snapshots
- `ai_model_registry` (`id`, `model_key`, `name`, `version`, `task`, `architecture`, `dataset_version`, `trained_at`, `metrics JSONB`, `limitations`, `status`)
- `ai_model_deployments` (`id`, `model_id`, `environment`, `endpoint`, `deployed_at`, `is_active`)
- `ai_jobs` (`id`, `farm_id`, `section_id`, `job_type`, `status`, `idempotency_key`, `input_ref JSONB`, `output_ref JSONB`, `model_version_id`, `attempt_count`, `started_at`, `completed_at`, `error_code`, `error_message`)
- `ai_job_events` (`id`, `job_id`, `status`, `progress_pct`, `message`, `created_at`)
- `ai_predictions` (`id`, `job_id`, `model_id`, `farm_id`, `section_id`, `prediction JSONB`, `confidence`, `uncertainty_status`, `reused_from_prediction_id`)
- `anomaly_candidates` (`id`, `farm_id`, `section_id`, `source_type`, `source_id`, `anomaly_score`, `category`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `model_version_id`)
- `affected_areas` (`id`, `farm_id`, `section_id`, `geom GEOMETRY(Polygon, 4326)`, `area_sqm`, `status` CHECK `GREEN | YELLOW | ORANGE | RED | GREY`, `severity`, `confidence`, `evidence_quality`, `observed_at`, `inspection_status`)
- `evidence_records` (`id`, `farm_id`, `section_id`, `entity_type`, `entity_id`, `evidence_tier` CHECK `raw | processed | prediction | interpretation | risk | farmer_confirmed | expert_confirmed`, `source_type`, `source_id`, `observed_at`, `quality_score`, `payload JSONB`)
- `area_assessments` (`id`, `farm_id`, `section_id`, `affected_area_id`, `status`, `previous_assessment_id`, `assessed_at`, `explanation JSONB`)
- `farm_intelligence_snapshots` (`id`, `farm_id`, `snapshot_at`, `boundary_version_id`, `coverage_pct`, `coverage_breakdown JSONB`, `stale_sources JSONB`, `summary JSONB`)

### 2.7 Crop Doctor
- `crop_doctor_reports` (`id`, `farm_id`, `section_id`, `crop_cycle_id`, `alert_id`, `farmer_symptoms`, `status`, `uncertainty_state`, `summary JSONB`, `context_snapshot JSONB`, `next_steps JSONB`, `created_at`)
- `crop_doctor_images` (`id`, `report_id`, `image_asset_id`, `plant_part`, `annotated_asset_id`, `mask_asset_id`)
- `symptom_detections` (`id`, `report_id`, `symptom_type`, `bbox JSONB`, `area_pct`, `confidence`)
- `diagnosis_candidates` (`id`, `report_id`, `rank`, `label`, `category`, `confidence`, `supporting_evidence JSONB`, `contradicting_evidence JSONB`)
- `investigation_questions` & `investigation_responses`
- `expert_reviews` (`id`, `report_id`, `expert_user_id`, `verdict`, `notes`, `reviewed_at`)

### 2.8 Risk Prediction
- `risk_rules`, `risk_rule_versions`
- `risk_assessments` (`id`, `farm_id`, `section_id`, `risk_category`, `severity`, `confidence`, `missing_sources JSONB`, `rule_or_model_version`, `explanation JSONB`, `assessed_at`)
- `risk_factors`, `risk_events`

### 2.9 Soil Intelligence
- `soil_reports` (`id`, `farm_id`, `lab_name`, `report_date`, `original_asset_id`, `verification_status` CHECK `uploaded | ocr_processing | awaiting_verification | verified | failed`, `verified_by`, `verified_at`)
- `soil_report_pages`, `soil_extraction_results` (raw OCR + confidence)
- `soil_parameters` (`id`, `soil_report_id`, `soil_sample_id`, `parameter_code`, `raw_value`, `raw_unit`, `normalized_value`, `normalized_unit`, `is_verified`)
- `soil_reference_ranges` (`crop_id`, `region`, `parameter_code`, `min_val`, `max_val`, `unit`, `educational_note`)

### 2.10 Weather Intelligence
- `weather_observations`, `weather_forecasts`, `weather_provider_runs`, `weather_alerts`

### 2.11 Optional Field Sensor Integration
- `connected_services`, `integration_permissions`
- `sensor_devices`, `sensor_types`, `sensor_locations`, `sensor_location_history`
- `sensor_readings` (`device_id`, `farm_id`, `metric`, `value`, `unit`, `observed_at`, `ingested_at`, `quality_status`)
- `device_heartbeats`

### 2.12 Alerts, Inspections & Manual Issues
- `alerts` (`id`, `farm_id`, `section_id`, `affected_area_id`, `category`, `severity`, `status`, `dedup_fingerprint`, `created_at`, `resolved_at`)
- `alert_events`, `alert_evidence`
- `inspections` (`id`, `farm_id`, `section_id`, `alert_id`, `affected_area_id`, `inspector_id`, `notes`, `outcome` CHECK `problem_found | no_problem_found | unable_to_verify | further_inspection | expert_pending | resolved`, `offline_client_id`, `synced_at`)
- `inspection_images`, `inspection_outcomes`, `manual_issues`

### 2.13 Farm Operations & Finance
- `farm_activities`, `irrigation_schedules`, `irrigation_records`
- `expenses` (`amount`, `currency DEFAULT 'INR'`, `category`, `linked_activity_id` to prevent double counting), `expense_attachments`
- `harvest_records`, `sales_records` (multiple sales per harvest, tracking remaining inventory)

### 2.14 History, Notifications & Audit
- `farm_history` (unified chronological index referencing original records)
- `notifications`, `notification_preferences`
- `audit_logs`, `processing_logs`, `data_exports`

---

## 3. Indexing Strategy
- **Spatial GiST Indexes:** `farm_boundaries(geom)`, `farm_sections(geom)`, `affected_areas(geom)`, `anomaly_candidates(geom)`, `soil_samples(location)`.
- **Tenant & Time Composite Indexes:** `(farm_id, observed_at DESC)`, `(farm_id, section_id, created_at DESC)`, `(farm_id, status)` on alerts/jobs.
- **Deduplication Unique Indexes:** `(farm_id, provider_id, item_id)` on `satellite_observations`; `(idempotency_key)` on `ai_jobs`.
