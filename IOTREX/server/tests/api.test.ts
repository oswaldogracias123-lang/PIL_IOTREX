import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { isSupabaseConfigured } from '../src/config/env.js';
import { assessThermalEvidence, evaluateFiveRuleRisk, runCropDoctorReasoning } from '../src/modules/intelligence/intelligence.routes.js';

const app = createApp();

describe('IOTREX API v1 — Full Platform Verification', () => {
  it('GET /api/v1/health returns standard envelope and integration status', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.service).toBe('iotrex-api');
    expect(res.body.data.version).toBe('v1');
    expect(res.body.meta.request_id).toMatch(/^req_/);
  });

  it('rejects unauthenticated requests across farms, sensors, inspections, and intelligence routes', async () => {
    const protectedRoutes = [
      { method: 'get' as const, path: '/api/v1/farms' },
      { method: 'get' as const, path: '/api/v1/farms/00000000-0000-0000-0000-000000000001/sensors/status' },
      { method: 'get' as const, path: '/api/v1/farms/00000000-0000-0000-0000-000000000001/inspections' },
      { method: 'post' as const, path: '/api/v1/farms/00000000-0000-0000-0000-000000000001/risk-assessments/evaluate' },
      { method: 'get' as const, path: '/api/v1/farms/00000000-0000-0000-0000-000000000001/correction-requests' },
      { method: 'post' as const, path: '/api/v1/agents/run' },
    ];

    for (const r of protectedRoutes) {
      const res = await request(app)[r.method](r.path);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('GET /api/v1/me with invalid bearer token rejects via Supabase Auth (401) or reports unconfigured (503)', async () => {
    const res = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer dummy.jwt.token');
    expect(res.body.success).toBe(false);
    if (isSupabaseConfigured) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    } else {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SUPABASE_NOT_CONFIGURED');
    }
  });

  it('returns 404 NOT_FOUND in standard envelope for unknown endpoints', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('Phase 13 — 5-Rule Crop Risk Engine evaluates Scenario A/B and honors INSUFFICIENT_DATA', () => {
    const highRisk = evaluateFiveRuleRisk({
      crop_name: 'Wheat',
      growth_stage: 'Flowering',
      stage_source: 'farmer_confirmed',
      weather: { max_temp_c: 40, humidity_pct: 85, rainfall_7d_mm: 20 },
      soil: { ph: 4.8, farmer_verified: true },
      satellite: { ndvi_current: 0.38, ndvi_baseline: 0.65, valid_coverage_pct: 92 },
      days_since_irrigation: 12,
    });
    expect(highRisk.risk_level).toBe('CRITICAL');
    expect(highRisk.risk_score).toBeGreaterThanOrEqual(65);
    expect(highRisk.evidence_traceability.tier_4_farm_sensors).toBe('NOT_CONNECTED_SCENARIO_A');

    const insufficient = evaluateFiveRuleRisk({
      crop_name: 'Rice',
      growth_stage: 'Vegetative',
      stage_source: 'date_estimated',
      satellite: { ndvi_current: null, valid_coverage_pct: 0 },
    });
    expect(insufficient.risk_level).toBe('INSUFFICIENT_DATA');
    expect(insufficient.uncertainty_codes).toContain('CLOUD_OCCLUSION');
  });

  it('Phase 12 — IO Crop Doctor returns differential hypotheses and explicit uncertainty codes', () => {
    const res = runCropDoctorReasoning({
      crop_name: 'Cotton',
      growth_stage: 'Flowering',
      symptoms: ['leaf yellowing on lower canopy', 'dark brown leaf spots'],
      affected_pattern: 'patchy_zone',
      has_georeferenced_photo: false,
      soil_verified: false,
      recent_humidity_pct: 84,
      recent_max_temp_c: 33,
    });
    expect(res.possibilities.length).toBeGreaterThanOrEqual(2);
    expect(res.uncertainty_codes).toContain('UNREFERENCED_IMAGE');
    expect(res.uncertainty_codes).toContain('SOIL_REPORT_UNVERIFIED');
    expect(res.uncertainty_codes).toContain('PHYSICAL_INSPECTION_REQUIRED');
  });

  it('Thermal Evidence strictly distinguishes thermal imagery, direct sensor, weather estimate, and unavailable', () => {
    const imagery = assessThermalEvidence({ crop_name: 'Wheat', crop_heat_threshold_c: 31, actual_thermal_imagery_mean_c: 36 });
    expect(imagery.evidence_type).toBe('actual_thermal_imagery');
    expect(imagery.is_estimate).toBe(false);
    expect(imagery.stress_level).toBe('critical');

    const sensor = assessThermalEvidence({ crop_name: 'Wheat', crop_heat_threshold_c: 31, direct_sensor_temp_c: 33 });
    expect(sensor.evidence_type).toBe('direct_temperature_sensor');
    expect(sensor.is_estimate).toBe(false);

    const inferred = assessThermalEvidence({ crop_name: 'Wheat', crop_heat_threshold_c: 31, weather_ambient_temp_c: 32 });
    expect(inferred.evidence_type).toBe('ai_inferred_heat_stress');
    expect(inferred.is_estimate).toBe(true);

    const missing = assessThermalEvidence({ crop_name: 'Wheat', crop_heat_threshold_c: 31 });
    expect(missing.evidence_type).toBe('unavailable');
    expect(missing.stress_level).toBe('unavailable');
  });
});
