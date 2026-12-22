import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';
import { env } from '../../config/env.js';

export const sensorsRouter = Router();

/** Stored value in connected_services.provider; fixed by a CHECK constraint in migration 004. */
const SENSOR_PROVIDER = 'iogreen';

const connectSchema = z.object({
  external_tenant_id: z.string().min(2).max(120),
  permissions_scope: z
    .array(z.enum(['soil_moisture:read', 'weather_station:read', 'irrigation_status:read', 'sensor_locations:read']))
    .min(1)
    .default(['soil_moisture:read', 'irrigation_status:read', 'sensor_locations:read']),
});

const relocateSensorSchema = z.object({
  section_id: z.string().uuid().nullable().optional(),
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
});

/**
 * Scenario A / B status check.
 * IOTREX functions 100% standalone (Scenario A) when no connected_services row exists.
 */
sensorsRouter.get('/farms/:farmId/sensors/status', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data: svc, error } = await sb
    .from('connected_services')
    .select('*')
    .eq('farm_id', req.params.farmId)
    .eq('provider', SENSOR_PROVIDER)
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);

  const connected = Boolean(svc && svc.status === 'connected');
  return sendSuccess(req, res, {
    scenario: connected ? 'B_CONNECTED' : 'A_STANDALONE',
    adapter_enabled_on_server: Boolean(env.SENSOR_API_URL),
    read_only: true,
    control_endpoints_exposed: false,
    connection: svc ?? null,
    freshness_status: connected ? 'UPDATED' : 'NOT_CONNECTED',
  });
}));

sensorsRouter.post('/farms/:farmId/sensors/connect', requireAuth, validateBody(connectSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('connected_services')
    .upsert(
      {
        farm_id: req.params.farmId,
        provider: SENSOR_PROVIDER,
        status: 'connected',
        config: {
          external_tenant_id: req.body.external_tenant_id,
          permissions_scope: req.body.permissions_scope,
        },
        connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'farm_id,provider' }
    )
    .select('*')
    .single();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, { scenario: 'B_CONNECTED', connection: data }, 201);
}));

sensorsRouter.post('/farms/:farmId/sensors/disconnect', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('connected_services')
    .update({ status: 'disconnected', updated_at: new Date().toISOString() })
    .eq('farm_id', req.params.farmId)
    .eq('provider', SENSOR_PROVIDER)
    .select('*')
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, {
    scenario: 'A_STANDALONE',
    connection: data ?? null,
    note: 'Historical sensor readings and sensor_location_history are preserved.',
  });
}));

sensorsRouter.get('/farms/:farmId/sensors', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('sensor_devices')
    .select('*, sensor_location_history(*)')
    .eq('farm_id', req.params.farmId)
    .order('created_at', { ascending: false });

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, {
    read_only: true,
    sensors: data ?? [],
  });
}));

/**
 * Non-destructive sensor relocation: closes prior location record and inserts a new history row.
 */
sensorsRouter.post(
  '/farms/:farmId/sensors/:sensorId/relocate',
  requireAuth,
  validateBody(relocateSensorSchema),
  asyncHandler(async (req, res) => {
    const sb = createUserSupabaseClient(req.user!.accessToken);
    if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

    const { data: device, error: deviceError } = await sb
      .from('sensor_devices')
      .select('id')
      .eq('id', req.params.sensorId)
      .eq('farm_id', req.params.farmId)
      .maybeSingle();
    if (deviceError) return sendError(req, res, 500, 'DB_ERROR', deviceError.message);
    if (!device) return sendError(req, res, 404, 'SENSOR_NOT_FOUND', 'Sensor not found on this farm.');

    const now = new Date().toISOString();
    const { error: closeError } = await sb
      .from('sensor_location_history')
      .update({ valid_to: now })
      .eq('sensor_device_id', device.id)
      .is('valid_to', null);
    if (closeError) return sendError(req, res, 500, 'DB_ERROR', closeError.message);

    const { data, error } = await sb
      .from('sensor_location_history')
      .insert({
        sensor_device_id: device.id,
        section_id: req.body.section_id ?? null,
        location: { type: 'Point', coordinates: [req.body.longitude, req.body.latitude] },
        valid_from: now,
      })
      .select('*')
      .single();

    if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
    return sendSuccess(req, res, data, 201);
  })
);
