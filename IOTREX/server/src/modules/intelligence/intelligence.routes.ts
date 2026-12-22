import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { aiWorkersUrl } from '../../config/env.js';
import { isoDate, polygonSchema } from '../../lib/schemas.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';

export const intelligenceRouter = Router();

/** Generous because the first request loads the models into memory. */
const AI_TIMEOUT_MS = 90_000;

async function forwardToAiWorker(req: Request, res: Response, path: string, failureMessage: string) {
  let upstream: globalThis.Response;
  let payload: { detail?: unknown };
  try {
    upstream = await fetch(`${aiWorkersUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
    payload = (await upstream.json()) as { detail?: unknown };
  } catch (err) {
    console.error(`[IOTREX API v1] AI worker request to ${aiWorkersUrl}${path} failed:`, err);
    return sendError(req, res, 503, 'AI_WORKER_UNAVAILABLE', 'The AI service is currently offline.');
  }
  if (!upstream.ok) {
    const message = typeof payload.detail === 'string' ? payload.detail : failureMessage;
    return sendError(req, res, upstream.status, 'AI_WORKER_ERROR', message);
  }
  return sendSuccess(req, res, payload);
}

const riskEvaluateSchema = z.object({
  crop_name: z.string().min(2).max(100),
  growth_stage: z.string().min(2).max(80).default('Vegetative'),
  stage_source: z.enum(['farmer_confirmed', 'date_estimated']).default('date_estimated'),
  weather: z
    .object({
      max_temp_c: z.number(),
      humidity_pct: z.number().min(0).max(100),
      rainfall_7d_mm: z.number().min(0),
    })
    .optional(),
  soil: z
    .object({
      ph: z.number().min(0).max(14).optional(),
      farmer_verified: z.boolean().default(false),
    })
    .optional(),
  satellite: z
    .object({
      ndvi_current: z.number().min(-1).max(1).nullable(),
      ndvi_baseline: z.number().min(-1).max(1).nullable().optional(),
      valid_coverage_pct: z.number().min(0).max(100).default(0),
    })
    .optional(),
  days_since_irrigation: z.number().nonnegative().optional(),
  sensor_soil_moisture_pct: z.number().min(0).max(100).nullable().optional(),
});

const cropDoctorSchema = z.object({
  crop_name: z.string().min(2).max(100),
  growth_stage: z.string().min(2).max(80).default('Vegetative'),
  symptoms: z.array(z.string().min(2)).min(1),
  affected_pattern: z.enum(['isolated_plants', 'patchy_zone', 'field_edge', 'uniform_section']).default('patchy_zone'),
  has_georeferenced_photo: z.boolean().default(false),
  soil_verified: z.boolean().default(false),
  recent_humidity_pct: z.number().min(0).max(100).optional(),
  recent_max_temp_c: z.number().optional(),
});

export function evaluateFiveRuleRisk(input: z.infer<typeof riskEvaluateSchema>) {
  const rules: Array<{
    rule_id: string;
    name: string;
    score_contribution: number;
    status: 'TRIGGERED' | 'CLEAR' | 'INSUFFICIENT_DATA';
    explanation: string;
  }> = [];
  const uncertaintyCodes: string[] = [];

  // Rule 1: Weather thermal, humidity, and moisture stress
  if (!input.weather) {
    uncertaintyCodes.push('WEATHER_DATA_STALE');
    rules.push({
      rule_id: 'R1_WEATHER_STRESS',
      name: 'Weather Thermal & Moisture Stress',
      score_contribution: 0,
      status: 'INSUFFICIENT_DATA',
      explanation: 'No coordinate-scoped weather reading provided.',
    });
  } else {
    let pts = 0;
    const reasons: string[] = [];
    if (input.weather.max_temp_c >= 38) {
      pts += 15;
      reasons.push(`High heat (${input.weather.max_temp_c}°C)`);
    }
    if (input.weather.humidity_pct >= 80 && input.weather.rainfall_7d_mm >= 15) {
      pts += 15;
      reasons.push(`Fungal-favorable humidity (${input.weather.humidity_pct}%) + rain (${input.weather.rainfall_7d_mm}mm)`);
    } else if (input.weather.rainfall_7d_mm < 2 && input.weather.max_temp_c >= 34) {
      pts += 12;
      reasons.push('Dry-spell evapotranspiration stress');
    }
    rules.push({
      rule_id: 'R1_WEATHER_STRESS',
      name: 'Weather Thermal & Moisture Stress',
      score_contribution: Math.min(25, pts),
      status: pts > 0 ? 'TRIGGERED' : 'CLEAR',
      explanation: reasons.length ? reasons.join('; ') : 'Weather within normal envelope for this crop.',
    });
  }

  // Rule 2: Soil health & farmer verification gate
  if (!input.soil || input.soil.ph === undefined) {
    uncertaintyCodes.push('MISSING_SOIL_DATA');
    rules.push({
      rule_id: 'R2_SOIL_BALANCE',
      name: 'Soil pH & Nutrient Readiness',
      score_contribution: 0,
      status: 'INSUFFICIENT_DATA',
      explanation: 'No verified soil lab report linked to this section.',
    });
  } else {
    if (!input.soil.farmer_verified) uncertaintyCodes.push('SOIL_REPORT_UNVERIFIED');
    const outOfRange = input.soil.ph < 5.5 || input.soil.ph > 8.2;
    rules.push({
      rule_id: 'R2_SOIL_BALANCE',
      name: 'Soil pH & Nutrient Readiness',
      score_contribution: outOfRange ? 20 : 0,
      status: outOfRange ? 'TRIGGERED' : 'CLEAR',
      explanation: outOfRange
        ? `Soil pH ${input.soil.ph} outside optimal 5.5–8.2 uptake range.`
        : `Soil pH ${input.soil.ph} within acceptable range.`,
    });
  }

  // Rule 3: Satellite NDVI anomaly & cloud guard
  if (!input.satellite || input.satellite.ndvi_current === null || input.satellite.valid_coverage_pct < 30) {
    uncertaintyCodes.push('CLOUD_OCCLUSION');
    rules.push({
      rule_id: 'R3_VEGETATION_INDEX',
      name: 'Sentinel-2 Canopy Vigor Delta',
      score_contribution: 0,
      status: 'INSUFFICIENT_DATA',
      explanation: 'Valid cloud-free satellite coverage is below 30% (area remains GREY).',
    });
  } else {
    const base = input.satellite.ndvi_baseline ?? 0.65;
    const drop = Math.max(0, base - input.satellite.ndvi_current);
    const pts = drop >= 0.2 ? 25 : drop >= 0.12 ? 15 : 0;
    rules.push({
      rule_id: 'R3_VEGETATION_INDEX',
      name: 'Sentinel-2 Canopy Vigor Delta',
      score_contribution: pts,
      status: pts > 0 ? 'TRIGGERED' : 'CLEAR',
      explanation:
        pts > 0
          ? `NDVI dropped by ${drop.toFixed(2)} below section baseline (${input.satellite.ndvi_current.toFixed(2)} vs ${base.toFixed(2)}).`
          : `NDVI (${input.satellite.ndvi_current.toFixed(2)}) consistent with baseline.`,
    });
  }

  // Rule 4: Growth stage sensitivity
  const sensitiveStages = ['flowering', 'booting', 'fruiting', 'grain filling', 'pollination'];
  const isSensitive = sensitiveStages.some((s) => input.growth_stage.toLowerCase().includes(s));
  if (input.stage_source === 'date_estimated') {
    uncertaintyCodes.push('GROWTH_STAGE_ESTIMATED');
  }
  rules.push({
    rule_id: 'R4_STAGE_SENSITIVITY',
    name: 'Growth Stage Vulnerability',
    score_contribution: isSensitive ? 15 : 0,
    status: isSensitive ? 'TRIGGERED' : 'CLEAR',
    explanation: isSensitive
      ? `${input.growth_stage} is a high-sensitivity reproductive stage (${input.stage_source}).`
      : `${input.growth_stage} stage has standard stress tolerance (${input.stage_source}).`,
  });

  // Rule 5: Irrigation & optional field-sensor soil moisture (Scenario A/B)
  let r5Pts = 0;
  let r5Exp = 'No irrigation deficit detected.';
  let r5Status: 'TRIGGERED' | 'CLEAR' | 'INSUFFICIENT_DATA' = 'CLEAR';
  if (input.sensor_soil_moisture_pct !== undefined && input.sensor_soil_moisture_pct !== null) {
    if (input.sensor_soil_moisture_pct < 22) {
      r5Pts = 15;
      r5Status = 'TRIGGERED';
      r5Exp = `Farm sensor reports low soil moisture (${input.sensor_soil_moisture_pct}%).`;
    } else {
      r5Exp = `Farm sensor soil moisture healthy (${input.sensor_soil_moisture_pct}%).`;
    }
  } else if (input.days_since_irrigation !== undefined) {
    if (input.days_since_irrigation >= 10) {
      r5Pts = 15;
      r5Status = 'TRIGGERED';
      r5Exp = `${input.days_since_irrigation} days since last recorded irrigation (Scenario A manual log).`;
    } else {
      r5Exp = `Last irrigation recorded ${input.days_since_irrigation} days ago.`;
    }
  } else {
    r5Status = 'INSUFFICIENT_DATA';
    r5Exp = 'No irrigation log or farm sensor reading available.';
  }
  rules.push({
    rule_id: 'R5_WATER_STATUS',
    name: 'Irrigation & Root-Zone Water Context',
    score_contribution: r5Pts,
    status: r5Status,
    explanation: r5Exp,
  });

  const totalScore = Math.min(100, rules.reduce((acc, r) => acc + r.score_contribution, 0));
  const missingCount = rules.filter((r) => r.status === 'INSUFFICIENT_DATA').length;

  let riskLevel: 'INSUFFICIENT_DATA' | 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' = 'LOW';
  if (missingCount >= 4) riskLevel = 'INSUFFICIENT_DATA';
  else if (totalScore >= 65) riskLevel = 'CRITICAL';
  else if (totalScore >= 40) riskLevel = 'HIGH';
  else if (totalScore >= 20) riskLevel = 'MODERATE';

  return {
    classification: 'REAL',
    engine: 'iotrex-5-rule-deterministic-v1',
    crop_name: input.crop_name,
    risk_score: totalScore,
    risk_level: riskLevel,
    rules,
    uncertainty_codes: uncertaintyCodes,
    evidence_traceability: {
      tier_1_satellite: input.satellite ? 'PRESENT' : 'MISSING',
      tier_2_weather: input.weather ? 'PRESENT' : 'MISSING',
      tier_3_soil: input.soil?.farmer_verified ? 'VERIFIED' : input.soil ? 'UNVERIFIED' : 'MISSING',
      tier_4_farm_sensors: input.sensor_soil_moisture_pct != null ? 'CONNECTED_SCENARIO_B' : 'NOT_CONNECTED_SCENARIO_A',
    },
  };
}

export function runCropDoctorReasoning(input: z.infer<typeof cropDoctorSchema>) {
  const joined = input.symptoms.join(' ').toLowerCase();
  const possibilities: Array<{
    hypothesis: string;
    likelihood_band: 'POSSIBLE' | 'LIKELY' | 'LOW_CONFIDENCE';
    supporting_signals: string[];
    physical_inspection_steps: string[];
  }> = [];

  if (joined.includes('yellow') || joined.includes('chlorosis') || joined.includes('pale')) {
    possibilities.push({
      hypothesis: 'Nitrogen or Iron Chlorosis / Nutrient Uptake Limitation',
      likelihood_band: input.soil_verified ? 'LIKELY' : 'POSSIBLE',
      supporting_signals: ['Reported leaf yellowing/chlorosis', `Spatial pattern: ${input.affected_pattern}`],
      physical_inspection_steps: [
        'Check whether yellowing starts on older lower leaves (Nitrogen) or younger upper leaves (Iron/Zinc).',
        'Cross-check against verified Soil Intelligence lab report pH and organic carbon.',
      ],
    });
  }

  if (joined.includes('spot') || joined.includes('blight') || joined.includes('mold') || joined.includes('fung') || joined.includes('rust')) {
    const highHumidity = (input.recent_humidity_pct ?? 0) >= 75;
    possibilities.push({
      hypothesis: 'Foliar Fungal or Bacterial Leaf Spot Stress',
      likelihood_band: highHumidity ? 'LIKELY' : 'POSSIBLE',
      supporting_signals: [
        'Reported leaf spotting/lesions',
        highHumidity ? `High humidity (${input.recent_humidity_pct}%) favors fungal spread` : 'Inspect lesion margins for water-soaking or spores',
      ],
      physical_inspection_steps: [
        'Inspect underside of 10 random leaves in the affected zone for powdery spores or concentric rings.',
        'Capture sharp macro photos in natural daylight and consult a local agronomist before chemical spraying.',
      ],
    });
  }

  if (joined.includes('wilt') || joined.includes('curl') || joined.includes('dry') || joined.includes('scorch')) {
    possibilities.push({
      hypothesis: 'Moisture Deficit, Heat Scorch, or Root-Zone Restriction',
      likelihood_band: (input.recent_max_temp_c ?? 0) >= 36 ? 'LIKELY' : 'POSSIBLE',
      supporting_signals: ['Reported wilting/curling/scorch', `Growth stage: ${input.growth_stage}`],
      physical_inspection_steps: [
        'Check soil moisture at 15 cm root depth inside vs outside the affected patch.',
        'Inspect stem base and feeder roots for browning or vascular discoloration.',
      ],
    });
  }

  if (possibilities.length === 0) {
    possibilities.push({
      hypothesis: 'Non-specific Canopy Stress — Requires Physical Field Inspection',
      likelihood_band: 'LOW_CONFIDENCE',
      supporting_signals: [`Symptoms reported: ${input.symptoms.join(', ')}`],
      physical_inspection_steps: [
        'Walk the affected section boundary and photograph both upper/lower leaf surfaces and soil surface.',
        'Verify irrigation emitters/channels and recent spray or fertilizer records.',
      ],
    });
  }

  const uncertaintyCodes: string[] = [];
  if (!input.has_georeferenced_photo) uncertaintyCodes.push('UNREFERENCED_IMAGE');
  if (!input.soil_verified) uncertaintyCodes.push('SOIL_REPORT_UNVERIFIED');
  uncertaintyCodes.push('PHYSICAL_INSPECTION_REQUIRED');

  return {
    classification: 'REAL',
    engine: 'iotrex-crop-doctor-contextual-v1',
    disclaimer:
      'Decision-support guidance only. Confirm physically in the field and consult a licensed agronomist before applying regulated inputs.',
    crop_name: input.crop_name,
    growth_stage: input.growth_stage,
    possibilities,
    uncertainty_codes: uncertaintyCodes,
  };
}

// Routes
intelligenceRouter.post(
  '/farms/:farmId/risk-assessments/evaluate',
  requireAuth,
  validateBody(riskEvaluateSchema),
  (req, res) => {
    const result = evaluateFiveRuleRisk(req.body);
    return sendSuccess(req, res, result);
  }
);

intelligenceRouter.post(
  '/farms/:farmId/crop-doctor/analyze',
  requireAuth,
  validateBody(cropDoctorSchema),
  (req, res) => {
    const result = runCropDoctorReasoning(req.body);
    return sendSuccess(req, res, result);
  }
);

const satelliteSearchSchema = z.object({
  geometry: polygonSchema,
  start_date: isoDate,
  end_date: isoDate,
  max_cloud_cover: z.number().min(0).max(100).default(35),
  limit: z.number().int().min(1).max(50).default(10),
});

// Proxy to Python FastAPI AI Worker (honest 503 if worker offline)
intelligenceRouter.post(
  '/farms/:farmId/satellite/search',
  requireAuth,
  validateBody(satelliteSearchSchema),
  asyncHandler((req, res) => forwardToAiWorker(req, res, '/sentinel/search', 'Sentinel search failed.'))
);

/**
 * Scientifically honest thermal evidence assessment.
 * Strictly distinguishes:
 *  1) actual_thermal_imagery
 *  2) direct_temperature_sensor
 *  3) ai_inferred_heat_stress (never presented as measured LST)
 */
const thermalAssessSchema = z.object({
  crop_name: z.string().min(2).max(100),
  crop_heat_threshold_c: z.number().min(15).max(50).default(35),
  actual_thermal_imagery_mean_c: z.number().nullable().optional(),
  direct_sensor_temp_c: z.number().nullable().optional(),
  weather_ambient_temp_c: z.number().nullable().optional(),
  humidity_pct: z.number().min(0).max(100).nullable().optional(),
});

export function assessThermalEvidence(input: z.infer<typeof thermalAssessSchema>) {
  const threshold = input.crop_heat_threshold_c;
  if (input.actual_thermal_imagery_mean_c != null) {
    const t = input.actual_thermal_imagery_mean_c;
    const level = t >= threshold + 4 ? 'critical' : t >= threshold + 1.5 ? 'high_stress' : t >= threshold - 1 ? 'elevated' : 'cool_normal';
    return {
      evidence_type: 'actual_thermal_imagery' as const,
      is_estimate: false,
      mean_temp_c: t,
      crop_threshold_c: threshold,
      stress_level: level,
      farmer_summary:
        level === 'cool_normal'
          ? 'Thermal imagery indicates normal canopy temperatures for this crop.'
          : 'Thermal imagery shows elevated canopy temperatures that may require field inspection.',
    };
  }

  if (input.direct_sensor_temp_c != null) {
    const t = input.direct_sensor_temp_c;
    const level = t >= threshold + 4 ? 'critical' : t >= threshold + 1.5 ? 'high_stress' : t >= threshold - 1 ? 'elevated' : 'cool_normal';
    return {
      evidence_type: 'direct_temperature_sensor' as const,
      is_estimate: false,
      mean_temp_c: t,
      crop_threshold_c: threshold,
      stress_level: level,
      farmer_summary:
        level === 'cool_normal'
          ? 'Connected field temperature sensor readings are within the normal range.'
          : 'Connected field temperature sensors indicate elevated heat conditions in this zone.',
    };
  }

  if (input.weather_ambient_temp_c != null) {
    const t = input.weather_ambient_temp_c;
    const level = t >= threshold + 3 ? 'high_stress' : t >= threshold ? 'elevated' : 'cool_normal';
    return {
      evidence_type: 'ai_inferred_heat_stress' as const,
      is_estimate: true,
      mean_temp_c: t,
      crop_threshold_c: threshold,
      stress_level: level,
      farmer_summary:
        level === 'cool_normal'
          ? 'Estimated heat stress is low based on local weather conditions (not thermal imagery).'
          : 'Estimated heat stress is elevated based on local weather conditions (not a thermal image).',
    };
  }

  return {
    evidence_type: 'unavailable' as const,
    is_estimate: false,
    mean_temp_c: null,
    crop_threshold_c: threshold,
    stress_level: 'unavailable' as const,
    farmer_summary: 'Heat and temperature insights are not available for this area yet.',
  };
}

intelligenceRouter.post(
  '/farms/:farmId/thermal/assess',
  requireAuth,
  validateBody(thermalAssessSchema),
  (req, res) => {
    return sendSuccess(req, res, assessThermalEvidence(req.body));
  }
);

/**
 * Device-independent server-side SAM 2 satellite field boundary detection proxy.
 * Allows any phone, tablet, or laptop to send a 200-byte click payload and receive
 * an accurate GeoJSON field boundary from the Python AI worker.
 */
const boundaryDetectSchema = z.object({
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  positive_points: z.array(z.tuple([z.number(), z.number()])).optional(),
  negative_points: z.array(z.tuple([z.number(), z.number()])).optional(),
  force_four_corners: z.boolean().optional().default(false),
});

intelligenceRouter.post(
  '/boundary/detect',
  validateBody(boundaryDetectSchema),
  asyncHandler((req, res) => forwardToAiWorker(req, res, '/boundary/detect', 'Boundary detection failed.'))
);
