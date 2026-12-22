import { z } from 'zod';

/**
 * Request schemas whose keys are written straight to Supabase columns.
 * Keys must match the column names in ../../../supabase/migrations;
 * tests/schema-contract.test.ts fails when they drift apart.
 */

const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD')
  .refine(isRealDate, 'Date does not exist in the calendar');

const currency = z.string().min(3).max(6).default('INR');
const notes = z.string().max(2000).default('');
const sectionId = z.string().uuid().optional();
const cropCycleId = z.string().uuid().optional();

const lngLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

export const polygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z
    .array(
      z
        .array(lngLat)
        .min(4, 'Closed GeoJSON polygon ring requires at least 4 coordinates')
        .refine((ring) => {
          const first = ring[0];
          const last = ring[ring.length - 1];
          return Boolean(first && last && first[0] === last[0] && first[1] === last[1]);
        }, 'Polygon ring must be closed (first and last coordinates identical)')
    )
    .min(1),
});

export const cropCycleSchema = z.object({
  section_id: z.string().uuid(),
  crop_name: z.string().min(2).max(100),
  variety_name: z.string().max(100).default(''),
  season: z.string().max(60).default(''),
  sowing_date: isoDate,
  expected_harvest_date: isoDate.optional(),
  irrigation_method: z.string().max(80).default(''),
  previous_crop_name: z.string().max(100).optional(),
});

export const activitySchema = z.object({
  section_id: sectionId,
  crop_cycle_id: cropCycleId,
  activity_type: z.string().min(2).max(60),
  activity_date: isoDate,
  // The column is TEXT, so numbers are accepted and stored as text.
  quantity: z.union([z.string().max(40), z.number().nonnegative()]).transform(String).optional(),
  unit: z.string().max(30).optional(),
  cost: z.number().nonnegative().default(0),
  notes,
});

export const irrigationSchema = z.object({
  section_id: sectionId,
  crop_cycle_id: cropCycleId,
  irrigation_date: isoDate,
  start_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Start time must be formatted as HH:MM')
    .optional(),
  method: z.string().min(2).max(60).default('Drip'),
  duration_minutes: z.number().int().nonnegative().default(0),
  water_liters: z.number().nonnegative().default(0),
  status: z.enum(['scheduled', 'completed', 'missed']).default('completed'),
  cost: z.number().nonnegative().default(0),
  notes,
});

export const expenseSchema = z.object({
  section_id: sectionId,
  crop_cycle_id: cropCycleId,
  linked_activity_id: z.string().uuid().optional(),
  expense_date: isoDate,
  category: z.string().min(2).max(60),
  amount: z.number().nonnegative(),
  currency,
  vendor: z.string().max(120).default(''),
  payment_method: z.string().max(40).default('UPI'),
  notes,
});

export const harvestSchema = z.object({
  section_id: sectionId,
  crop_cycle_id: cropCycleId,
  crop_name: z.string().min(2).max(100),
  harvest_date: isoDate,
  quantity_kg: z.number().positive(),
  area_acres: z.number().positive(),
  grade: z.string().max(40).default('Grade A'),
  notes,
});

/** `revenue` is computed by the server from quantity and price, never taken from the client. */
export const saleSchema = z.object({
  harvest_id: z.string().uuid(),
  sale_date: isoDate,
  buyer: z.string().min(2).max(120),
  market: z.string().max(120).default(''),
  quantity_sold_kg: z.number().positive(),
  price_per_kg: z.number().nonnegative(),
  currency,
  payment_status: z.string().max(40).default('Paid'),
  notes,
});

export const inspectionSchema = z.object({
  section_id: sectionId,
  alert_id: z.string().uuid().optional(),
  affected_area_id: z.string().uuid().optional(),
  inspected_at: z.string().datetime({ offset: true }).optional(),
  notes: z.string().min(2).max(2000),
  outcome: z
    .enum(['problem_found', 'no_problem_found', 'unable_to_verify', 'further_inspection', 'expert_pending', 'resolved'])
    .default('further_inspection'),
  offline_client_id: z.string().max(80).optional(),
});
