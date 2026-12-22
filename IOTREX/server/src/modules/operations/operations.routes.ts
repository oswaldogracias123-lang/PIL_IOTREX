import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import {
  activitySchema,
  cropCycleSchema,
  expenseSchema,
  harvestSchema,
  inspectionSchema,
  irrigationSchema,
  saleSchema,
} from '../../lib/schemas.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';

export const operationsRouter = Router();

// Crops
operationsRouter.get('/farms/:farmId/crops', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('crop_cycles').select('*').eq('farm_id', req.params.farmId).order('sowing_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/crop-cycles', requireAuth, validateBody(cropCycleSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('crop_cycles').insert({ ...req.body, farm_id: req.params.farmId }).select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// Activities
operationsRouter.get('/farms/:farmId/activities', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('farm_activities').select('*').eq('farm_id', req.params.farmId).order('activity_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/activities', requireAuth, validateBody(activitySchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('farm_activities').insert({ ...req.body, farm_id: req.params.farmId, recorded_by: req.user!.id }).select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// Irrigation
operationsRouter.get('/farms/:farmId/irrigation', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('irrigation_records').select('*').eq('farm_id', req.params.farmId).order('irrigation_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/irrigation', requireAuth, validateBody(irrigationSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('irrigation_records').insert({ ...req.body, farm_id: req.params.farmId }).select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// Expenses
operationsRouter.get('/farms/:farmId/expenses', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('expenses').select('*').eq('farm_id', req.params.farmId).order('expense_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/expenses', requireAuth, validateBody(expenseSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('expenses').insert({ ...req.body, farm_id: req.params.farmId }).select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// Harvests & Sales
operationsRouter.get('/farms/:farmId/harvests', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('harvest_records').select('*').eq('farm_id', req.params.farmId).order('harvest_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/harvests', requireAuth, validateBody(harvestSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('harvest_records').insert({ ...req.body, farm_id: req.params.farmId }).select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

operationsRouter.get('/farms/:farmId/sales', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('sales_records').select('*').eq('farm_id', req.params.farmId).order('sale_date', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/sales', requireAuth, validateBody(saleSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data: harvest, error: harvestError } = await sb
    .from('harvest_records')
    .select('quantity_kg')
    .eq('id', req.body.harvest_id)
    .eq('farm_id', req.params.farmId)
    .maybeSingle();
  if (harvestError) return sendError(req, res, 500, 'DB_ERROR', harvestError.message);
  if (!harvest) return sendError(req, res, 404, 'HARVEST_NOT_FOUND', 'Harvest record not found for this farm.');

  const { data: priorSales, error: salesError } = await sb
    .from('sales_records')
    .select('quantity_sold_kg')
    .eq('harvest_id', req.body.harvest_id);
  if (salesError) return sendError(req, res, 500, 'DB_ERROR', salesError.message);
  const sold = (priorSales ?? []).reduce((sum, row) => sum + Number(row.quantity_sold_kg), 0);
  const remaining = Math.max(0, Number(harvest.quantity_kg) - sold);
  if (req.body.quantity_sold_kg > remaining + 1e-6) {
    return sendError(req, res, 409, 'INSUFFICIENT_STOCK', `Only ${remaining} kg of this harvest is left to sell.`);
  }

  const revenue = Number((req.body.quantity_sold_kg * req.body.price_per_kg).toFixed(2));
  const { data, error } = await sb
    .from('sales_records')
    .insert({ ...req.body, revenue, farm_id: req.params.farmId })
    .select('*')
    .single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// Field Inspections (supports offline sync queue)
operationsRouter.get('/farms/:farmId/inspections', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('inspections').select('*').eq('farm_id', req.params.farmId).order('inspected_at', { ascending: false });
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.post('/farms/:farmId/inspections', requireAuth, validateBody(inspectionSchema), asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const row = { ...req.body, farm_id: req.params.farmId, inspector_id: req.user!.id };
  // Offline clients resend until they get a reply, so the same offline id must not fail or duplicate.
  const write = row.offline_client_id
    ? sb.from('inspections').upsert(row, { onConflict: 'offline_client_id' })
    : sb.from('inspections').insert(row);
  const { data, error } = await write.select('*').single();
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data, 201);
}));

// History & Notifications
operationsRouter.get('/farms/:farmId/history', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('farm_history').select('*').eq('farm_id', req.params.farmId).order('occurred_at', { ascending: false }).limit(100);
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

operationsRouter.get('/notifications', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');
  const { data, error } = await sb.from('notifications').select('*').eq('user_id', req.user!.id).order('created_at', { ascending: false }).limit(50);
  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));
