import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { saveBoundaryVersion } from '../../lib/boundaries.js';
import { polygonSchema } from '../../lib/schemas.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';

export const farmsRouter = Router();

const createFarmSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional().default(''),
  country: z.string().min(2).max(80).default('India'),
  state: z.string().max(80).optional().default(''),
  district: z.string().max(80).optional().default(''),
  farm_type: z.string().max(80).optional().default('Mixed Farming'),
  ownership_info: z.string().max(120).optional().default(''),
  area_unit: z.enum(['acres', 'hectares']).optional().default('acres'),
});

const updateFarmSchema = createFarmSchema.partial().extend({
  status: z.enum(['active', 'archived']).optional(),
}).refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update.');

const putBoundarySchema = z.object({
  geometry: polygonSchema,
  area_sqm: z.number().positive(),
  perimeter_m: z.number().nonnegative().optional().default(0),
  change_reason: z.string().max(250).optional().default('Boundary update'),
});

const createSectionSchema = z.object({
  name: z.string().min(1).max(120),
  color_hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#15803d'),
  geometry: polygonSchema,
  area_sqm: z.number().positive(),
});

farmsRouter.get('/farms', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farms')
    .select('*')
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

farmsRouter.post('/farms', requireAuth, validateBody(createFarmSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farms')
    .insert({ ...req.body, owner_user_id: req.user!.id })
    .select('*')
    .single();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

farmsRouter.get('/farms/:farmId', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farms')
    .select('*')
    .eq('id', req.params.farmId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  if (!data) return sendError(req, res, 404, 'FARM_NOT_FOUND', 'Farm not found.');
  return sendSuccess(req, res, data);
}));

farmsRouter.patch('/farms/:farmId', requireAuth, validateBody(updateFarmSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farms')
    .update(req.body)
    .eq('id', req.params.farmId)
    .is('deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  if (!data) return sendError(req, res, 404, 'FARM_NOT_FOUND', 'Farm not found.');
  return sendSuccess(req, res, data);
}));

farmsRouter.delete('/farms/:farmId', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  // Soft delete preserves historical audit evidence
  const { data, error } = await sb
    .from('farms')
    .update({ deleted_at: new Date().toISOString(), status: 'archived' })
    .eq('id', req.params.farmId)
    .is('deleted_at', null)
    .select('id, deleted_at')
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  if (!data) return sendError(req, res, 404, 'FARM_NOT_FOUND', 'Farm not found.');
  return sendSuccess(req, res, data);
}));

farmsRouter.get('/farms/:farmId/boundary/history', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farm_boundary_versions')
    .select('*')
    .eq('farm_id', req.params.farmId)
    .order('version_no', { ascending: false });

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

farmsRouter.put('/farms/:farmId/boundary', requireAuth, validateBody(putBoundarySchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { version, error } = await saveBoundaryVersion(sb, {
    farmId: req.params.farmId as string,
    userId: req.user!.id,
    geometry: req.body.geometry,
    areaSqm: req.body.area_sqm,
    perimeterM: req.body.perimeter_m,
    reason: req.body.change_reason,
  });
  if (error !== null) return sendError(req, res, 500, 'DB_ERROR', error);

  return sendSuccess(req, res, version, 201);
}));

farmsRouter.get('/farms/:farmId/sections', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farm_sections')
    .select('*')
    .eq('farm_id', req.params.farmId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true });

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

farmsRouter.post('/farms/:farmId/sections', requireAuth, validateBody(createSectionSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farm_sections')
    .insert({
      farm_id: req.params.farmId,
      name: req.body.name,
      color_hex: req.body.color_hex,
      geom: req.body.geometry,
      area_sqm: req.body.area_sqm,
    })
    .select('*')
    .single();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));
