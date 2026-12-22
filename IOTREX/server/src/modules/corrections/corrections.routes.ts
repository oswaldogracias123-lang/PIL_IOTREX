import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { ringPerimeterMeters, saveBoundaryVersion } from '../../lib/boundaries.js';
import { polygonSchema } from '../../lib/schemas.js';
import { createUserSupabaseClient } from '../../lib/supabase.js';

export const correctionsRouter = Router();

const createCorrectionSchema = z.object({
  issue_category: z.enum(['boundary_error', 'zone_error', 'area_mismatch', 'identity_correction', 'other']),
  explanation: z.string().min(10).max(2000),
  affected_area_geom: polygonSchema.optional(),
  proposed_boundary_geom: polygonSchema.optional(),
  proposed_area_sqm: z.number().positive().optional(),
});

correctionsRouter.get('/farms/:farmId/correction-requests', requireAuth, asyncHandler(async (req, res) => {
  const sb = createUserSupabaseClient(req.user!.accessToken);
  if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

  const { data, error } = await sb
    .from('farm_correction_requests')
    .select('*')
    .eq('farm_id', req.params.farmId)
    .order('created_at', { ascending: false });

  if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
  return sendSuccess(req, res, data ?? []);
}));

/**
 * Submits a formal correction request for a locked farm.
 * Does NOT modify the active boundary until explicitly confirmed.
 */
correctionsRouter.post(
  '/farms/:farmId/correction-requests',
  requireAuth,
  validateBody(createCorrectionSchema),
  asyncHandler(async (req, res) => {
    const sb = createUserSupabaseClient(req.user!.accessToken);
    if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

    const { data: latest } = await sb
      .from('farm_boundary_versions')
      .select('id')
      .eq('farm_id', req.params.farmId)
      .order('version_no', { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data, error } = await sb
      .from('farm_correction_requests')
      .insert({
        farm_id: req.params.farmId,
        requested_by: req.user!.id,
        issue_category: req.body.issue_category,
        explanation: req.body.explanation,
        affected_area_geom: req.body.affected_area_geom ?? null,
        proposed_boundary_geom: req.body.proposed_boundary_geom ?? null,
        proposed_area_sqm: req.body.proposed_area_sqm ?? null,
        original_boundary_version_id: latest?.id ?? null,
        status: 'submitted',
      })
      .select('*')
      .single();

    if (error) return sendError(req, res, 500, 'DB_ERROR', error.message);
    return sendSuccess(req, res, data, 201);
  })
);

/**
 * Explicitly confirms and applies a formal correction request.
 * Creates a new boundary version while preserving the original version and historical relationships.
 */
correctionsRouter.post(
  '/farms/:farmId/correction-requests/:requestId/confirm',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sb = createUserSupabaseClient(req.user!.accessToken);
    if (!sb) return sendError(req, res, 503, 'SUPABASE_NOT_CONFIGURED', 'Database not configured.');

    const { data: reqRow, error: fetchErr } = await sb
      .from('farm_correction_requests')
      .select('*')
      .eq('id', req.params.requestId)
      .eq('farm_id', req.params.farmId)
      .maybeSingle();

    if (fetchErr) return sendError(req, res, 500, 'DB_ERROR', fetchErr.message);
    if (!reqRow) return sendError(req, res, 404, 'CORRECTION_NOT_FOUND', 'Correction request not found.');
    if (reqRow.status === 'applied') {
      return sendError(req, res, 409, 'ALREADY_APPLIED', 'This correction has already been applied.');
    }

    if (reqRow.status === 'rejected') {
      return sendError(req, res, 409, 'CORRECTION_REJECTED', 'A rejected correction cannot be applied.');
    }

    let appliedVersionId: string | null = null;
    if (reqRow.proposed_boundary_geom && reqRow.proposed_area_sqm) {
      const { version, error: boundaryErr } = await saveBoundaryVersion(sb, {
        farmId: req.params.farmId as string,
        userId: req.user!.id,
        geometry: reqRow.proposed_boundary_geom,
        areaSqm: reqRow.proposed_area_sqm,
        perimeterM: ringPerimeterMeters(reqRow.proposed_boundary_geom),
        reason: `Formal correction (${reqRow.issue_category}): ${reqRow.explanation.slice(0, 180)}`,
      });
      if (boundaryErr !== null) return sendError(req, res, 500, 'DB_ERROR', boundaryErr);
      appliedVersionId = version.id;
    }

    const { data: updated, error: updErr } = await sb
      .from('farm_correction_requests')
      .update({
        status: 'applied',
        applied_boundary_version_id: appliedVersionId,
        confirmed_by: req.user!.id,
        confirmed_at: new Date().toISOString(),
      })
      .eq('id', reqRow.id)
      .select('*')
      .single();

    if (updErr) return sendError(req, res, 500, 'DB_ERROR', updErr.message);
    return sendSuccess(req, res, updated);
  })
);
