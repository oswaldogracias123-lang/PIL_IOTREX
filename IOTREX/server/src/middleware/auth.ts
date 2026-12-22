import type { NextFunction, Request, Response } from 'express';
import { isSupabaseConfigured } from '../config/env.js';
import { createAnonSupabaseClient } from '../lib/supabase.js';
import { asyncHandler } from './asyncHandler.js';
import { sendError } from './response.js';

async function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return sendError(
      req,
      res,
      401,
      'UNAUTHORIZED',
      'Authentication required. Provide a valid Supabase Bearer token.'
    );
  }

  if (!isSupabaseConfigured) {
    return sendError(
      req,
      res,
      503,
      'SUPABASE_NOT_CONFIGURED',
      'SUPABASE_URL and SUPABASE_ANON_KEY are not configured on this server yet.'
    );
  }

  const supabase = createAnonSupabaseClient();
  if (!supabase) {
    return sendError(req, res, 503, 'SUPABASE_UNAVAILABLE', 'Supabase client could not initialize.');
  }

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return sendError(req, res, 401, 'INVALID_TOKEN', 'Session token is invalid or expired.');
  }

  req.user = {
    id: data.user.id,
    email: data.user.email ?? '',
    accessToken: token,
  };

  return next();
}

export const requireAuth = asyncHandler(authenticate);
