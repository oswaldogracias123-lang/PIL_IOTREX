import { z } from 'zod';
import { LANG_CODES } from '../../lib/languages.js';
import { isoDate } from '../../lib/schemas.js';

/**
 * What the web app sends for a farm check. Gemini's free tier may use prompts to improve
 * Google products, so this must never carry names, contact or ID details, or coordinates.
 * Unknown keys are dropped by zod; zones are sent as Z1, Z2… and renamed in the browser.
 */
const zoneRef = z.string().regex(/^Z\d{1,2}$/);
const cropText = z.string().max(100);
const percent = z.number().min(0).max(100);

export const farmSnapshotSchema = z.object({
  today: isoDate,
  region: z.string().max(80).default(''),
  currency: z.string().max(6).default('INR'),
  zones: z
    .array(
      z.object({
        ref: zoneRef,
        area_acres: z.number().nonnegative(),
        crop_name: cropText,
        growth_stage: z.string().max(80),
        stage_source: z.enum(['farmer_confirmed', 'date_estimated']),
        planting_date: isoDate.nullable(),
      })
    )
    .min(1)
    .max(12),
  weather: z
    .object({
      retrieved_at: z.string().max(40),
      is_stale: z.boolean(),
      temperature_c: z.number(),
      humidity_pct: percent,
      condition: z.string().max(60),
      next_24h: z.object({
        rain_mm: z.number().nonnegative(),
        max_rain_probability_pct: percent,
        max_temp_c: z.number(),
        max_wind_kmh: z.number().nonnegative(),
        hours_humidity_above_82: z.number().int().min(0).max(24),
      }),
      daily: z
        .array(
          z.object({
            date: isoDate,
            max_temp_c: z.number(),
            min_temp_c: z.number(),
            rain_mm: z.number().nonnegative(),
            rain_probability_pct: percent,
          })
        )
        .max(7),
    })
    .nullable(),
  irrigations: z
    .array(
      z.object({
        zone: zoneRef.nullable(),
        date: isoDate,
        duration_minutes: z.number().nonnegative(),
        water_liters: z.number().nonnegative(),
        cost: z.number().nonnegative(),
        status: z.enum(['scheduled', 'completed', 'missed']),
      })
    )
    .max(100),
  activities: z
    .array(z.object({ zone: zoneRef.nullable(), date: isoDate, type: z.string().max(60), cost: z.number().nonnegative() }))
    .max(100),
  expenses: z.array(z.object({ date: isoDate, category: z.string().max(60), amount: z.number().nonnegative() })).max(300),
  harvests: z.array(z.object({ date: isoDate, crop_name: cropText, quantity_kg: z.number(), unsold_kg: z.number() })).max(100),
  sales: z.array(z.object({ date: isoDate, crop_name: cropText, quantity_kg: z.number(), revenue: z.number() })).max(200),
  soil: z
    .object({
      sampled_on: isoDate,
      zone: zoneRef.nullable(),
      farmer_verified: z.boolean(),
      values: z.record(z.string().max(10), z.string().max(30)),
    })
    .nullable(),
  crop_scan: z
    .object({
      scanned_at: z.string().max(40),
      crop_name: cropText,
      condition: z.string().max(120),
      is_healthy: z.boolean(),
      confidence: z.number().min(0).max(1),
      stressed_area_pct: percent,
    })
    .nullable(),
});
export type FarmSnapshot = z.infer<typeof farmSnapshotSchema>;

export const runRequestSchema = z.object({
  question: z.string().trim().max(500).default(''),
  language: z.enum(LANG_CODES).default('en'),
  farm: farmSnapshotSchema,
});
export type RunRequest = z.infer<typeof runRequestSchema>;

export const AGENT_IDS = ['weather', 'crop_case', 'water', 'finance'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

const text = (max: number) => z.string().min(1).max(max);

export const planSchema = z.object({
  goal: text(400),
  steps: z.array(z.object({ agent: z.enum(AGENT_IDS), task: text(500) })).min(1).max(AGENT_IDS.length),
});
export type Plan = z.infer<typeof planSchema>;

export const findingSchema = z.object({
  summary: text(800),
  risk_level: z.enum(['low', 'medium', 'high', 'unknown']),
  evidence: z.array(text(300)).max(8),
  recommendation: text(500),
  missing_data: z.array(text(200)).max(6),
});
export type Finding = z.infer<typeof findingSchema>;

export const FIELD_TASK_TYPES = ['Crop inspection', 'Soil testing', 'Weeding', 'Equipment maintenance'] as const;

export const actionSchema = z.object({
  title: text(160),
  reason: text(400),
  priority: z.enum(['high', 'medium', 'low']),
  kind: z.enum(['schedule_irrigation', 'field_task', 'advice']),
  zone: zoneRef.nullable().optional(),
  date: isoDate.nullable().optional(),
  duration_minutes: z.number().nullable().optional(),
  task_type: z.enum(FIELD_TASK_TYPES).nullable().optional(),
});
export type ProposedAction = z.infer<typeof actionSchema>;

export const reportSchema = z.object({
  headline: text(200),
  summary: text(1200),
  overall_risk: z.enum(['low', 'medium', 'high', 'unknown']),
  conflicts_resolved: z.array(text(400)).max(5),
  actions: z.array(actionSchema).max(3),
  missing_data: z.array(text(200)).max(8),
});
export type Report = z.infer<typeof reportSchema>;

export const followUpSchema = z.object({ agent: z.enum(AGENT_IDS), question: text(500) });
