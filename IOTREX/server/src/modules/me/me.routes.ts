import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';

export const meRouter = Router();

const updateProfileSchema = z.object({
  full_name: z.string().min(2).max(120).optional(),
  phone: z.string().max(32).optional(),
  country: z.string().min(2).max(80).optional(),
  state: z.string().max(80).optional(),
  district: z.string().max(80).optional(),
  onboarding_step: z.number().int().min(1).max(9).optional(),
}).refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update.');

const updatePreferencesSchema = z.object({
  language: z.string().min(2).max(10).optional(),
  timezone: z.string().min(2).max(64).optional(),
  area_unit: z.enum(['acres', 'hectares']).optional(),
  temp_unit: z.enum(['C', 'F']).optional(),
  currency: z.string().min(3).max(6).optional(),
  default_farm_id: z.string().uuid().nullable().optional(),
  dashboard_layout: z.record(z.unknown()).optional(),
}).refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update.');

meRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data: profile, error } = await sb
    .from('farmer_profiles')
    .select('*')
    .eq('user_id', req.user!.id)
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, {
    id: req.user!.id,
    email: req.user!.email,
    profile: profile ?? null,
  });
}));

meRouter.patch('/me', requireAuth, validateBody(updateProfileSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data: existing, error: readError } = await sb
    .from('farmer_profiles')
    .select('user_id')
    .eq('user_id', req.user!.id)
    .maybeSingle();
  if (readError) return sendError(req, res, 500, 'DB_ERROR', readError.message);

  // An upsert would fail here: full_name is NOT NULL and partial updates may omit it.
  const write = existing
    ? sb.from('farmer_profiles').update(req.body).eq('user_id', req.user!.id)
    : sb.from('farmer_profiles').insert({
        full_name: req.user!.email.split('@')[0] || 'Farmer',
        ...req.body,
        user_id: req.user!.id,
      });
  const { data, error } = await write.select('*').single();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data);
}));

meRouter.get('/me/preferences', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('user_preferences')
    .select('*')
    .eq('user_id', req.user!.id)
    .maybeSingle();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? null);
}));

meRouter.patch('/me/preferences', requireAuth, validateBody(updatePreferencesSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('user_preferences')
    .upsert({ user_id: req.user!.id, ...req.body }, { onConflict: 'user_id' })
    .select('*')
    .single();

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data);
}));
