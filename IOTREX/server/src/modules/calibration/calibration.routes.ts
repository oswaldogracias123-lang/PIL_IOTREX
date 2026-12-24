import { Router, type Request, type Response } from 'express';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';
import {
  MAIN_SENSORS,
  SENSORS,
  calibrateTelemetry,
  rawValue,
  readSensor,
  referenceProblem,
  steadyRaw,
  type CalibrationPoint,
  type Payload,
  type Sensor,
} from './calibration.js';

export const calibrationRouter = Router();

const POINTS = 'iotrex_calibration_points';
const POINT_COLUMNS = 'id, zone, sensor, reference, raw, created_at';
/** The board reports about every 3 seconds. */
const FRESH_MS = 60_000;
const SAMPLES = 10;

const isMain = (sensor: Sensor) => (MAIN_SENSORS as readonly Sensor[]).includes(sensor);

const target = z.object({
  sensor: z.enum(SENSORS),
  /** 0 is the main node, 1-3 are the zone nodes. */
  zone: z.coerce.number().int().min(0).max(3).default(0),
});
const zoneFits = (t: { sensor: Sensor; zone: number }) => isMain(t.sensor) === (t.zone === 0);
const zoneMessage = { message: 'ph, tds and turbidity are on zone 0; soil, mq135 and mq2 are on zones 1-3.', path: ['zone'] };

const targetSchema = target.refine(zoneFits, zoneMessage);
const pointSchema = target
  .extend({ reference: z.number().finite() })
  .refine(zoneFits, zoneMessage)
  .superRefine((body, ctx) => {
    const problem = referenceProblem(body.sensor, body.reference);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ['reference'] });
  });
const historySchema = z.object({ limit: z.coerce.number().int().min(1).max(500).default(1) });

function database(req: Request, res: Response): SupabaseClient | null {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  return sb;
}

function sendDbError(req: Request, res: Response, error: PostgrestError) {
  if (error.code === '42501') {
    return sendError(req, res, 403, 'NOT_OWNER', 'Your account is not allowed to calibrate this board.');
  }
  if (error.code === 'PGRST205' || error.code === '42P01') {
    return sendError(req, res, 503, 'NOT_SET_UP', 'Run Supabase migrations 009, 010 and 011 first.');
  }
  return sendError(req, res, 500, 'DB_ERROR', error.message);
}

/** Newest first. Only the latest points matter; older ones stay in the table as a record. */
const loadPoints = (sb: SupabaseClient, node: string) =>
  sb.from(POINTS).select(POINT_COLUMNS).eq('node_id', node).order('id', { ascending: false }).limit(1000);

const loadTelemetry = (sb: SupabaseClient, node: string, limit: number) =>
  sb
    .from('iotrex_live_telemetry')
    .select('payload, created_at')
    .eq('node_id', node)
    .order('id', { ascending: false })
    .limit(limit);

/** Raw telemetry converted with the present calibration, newest first. */
calibrationRouter.get('/nodes/:nodeId/readings', requireAuth, asyncHandler(async (req, res) => {
  const query = historySchema.safeParse(req.query);
  if (!query.success) return sendError(req, res, 400, 'VALIDATION_ERROR', 'limit must be a number from 1 to 500.');
  const sb = database(req, res);
  if (!sb) return;

  const node = String(req.params.nodeId);
  const [telemetry, points] = await Promise.all([loadTelemetry(sb, node, query.data.limit), loadPoints(sb, node)]);
  const error = telemetry.error ?? points.error;
  if (error) return sendDbError(req, res, error);

  const rows = telemetry.data as Array<{ payload: Payload; created_at: string }>;
  const newest = rows[0];
  return sendSuccess(req, res, {
    node_id: node,
    online: Boolean(newest && Date.now() - Date.parse(newest.created_at) < FRESH_MS),
    readings: rows.map((row) => calibrateTelemetry(row, points.data as CalibrationPoint[])),
  });
}));

calibrationRouter.get('/nodes/:nodeId/calibration', requireAuth, asyncHandler(async (req, res) => {
  const sb = database(req, res);
  if (!sb) return;
  const { data, error } = await loadPoints(sb, String(req.params.nodeId));
  if (error) return sendDbError(req, res, error);
  return sendSuccess(req, res, { node_id: req.params.nodeId, points: data });
}));

/** Takes a point from the live sensor: put the probe in the reference first, then call this. */
calibrationRouter.post(
  '/nodes/:nodeId/calibration',
  requireAuth,
  validateBody(pointSchema),
  asyncHandler(async (req, res) => {
    const sb = database(req, res);
    if (!sb) return;
    const node = String(req.params.nodeId);
    const { sensor, zone, reference } = req.body as z.infer<typeof pointSchema>;

    const telemetry = await loadTelemetry(sb, node, SAMPLES);
    if (telemetry.error) return sendDbError(req, res, telemetry.error);
    const raws = (telemetry.data as Array<{ payload: Payload; created_at: string }>)
      .filter((row) => Date.now() - Date.parse(row.created_at) < FRESH_MS)
      .map((row) => rawValue(row.payload, sensor, zone))
      .filter((raw): raw is number => raw !== null);

    const steady = steadyRaw(sensor, raws);
    if ('problem' in steady) return sendError(req, res, 409, 'READING_NOT_USABLE', steady.problem);

    const saved = await sb
      .from(POINTS)
      .insert({ node_id: node, zone, sensor, reference, raw: steady.raw, created_by: req.user!.id })
      .select(POINT_COLUMNS)
      .single();
    if (saved.error) return sendDbError(req, res, saved.error);

    const points = await loadPoints(sb, node);
    if (points.error) return sendDbError(req, res, points.error);
    // `reading.status` stays not_calibrated until a sensor that needs two points has both.
    const reading = readSensor(sensor, zone, steady.raw, points.data as CalibrationPoint[]);
    return sendSuccess(req, res, { point: saved.data, reading }, 201);
  })
);

/** Forgets one sensor's points, for example after the probe was replaced. */
calibrationRouter.delete('/nodes/:nodeId/calibration/:sensor', requireAuth, asyncHandler(async (req, res) => {
  const parsed = targetSchema.safeParse({ sensor: req.params.sensor, zone: req.query.zone });
  if (!parsed.success) {
    return sendError(req, res, 400, 'VALIDATION_ERROR', parsed.error.issues.map((i) => i.message).join(' '));
  }
  const sb = database(req, res);
  if (!sb) return;
  const { data, error } = await sb
    .from(POINTS)
    .delete()
    .eq('node_id', String(req.params.nodeId))
    .eq('sensor', parsed.data.sensor)
    .eq('zone', parsed.data.zone)
    .select('id');
  if (error) return sendDbError(req, res, error);
  // Row security hides other people's points instead of raising an error.
  if (data.length === 0) {
    return sendError(req, res, 404, 'NOTHING_REMOVED', 'This sensor has no points, or your account does not own this board.');
  }
  return sendSuccess(req, res, { removed_points: data.length });
}));
