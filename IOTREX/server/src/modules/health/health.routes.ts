import { Router } from 'express';
import { env, isAiWorkerConfigured, isSupabaseConfigured } from '../../config/env.js';
import { sendSuccess } from '../../middleware/response.js';

export const healthRouter = Router();

healthRouter.get('/health', (req, res) => {
  return sendSuccess(req, res, {
    service: 'iotrex-api',
    version: 'v1',
    status: 'ok',
    environment: env.NODE_ENV,
    integrations: {
      supabase: isSupabaseConfigured ? 'configured' : 'unconfigured',
      redis: env.REDIS_URL ? 'configured' : 'unconfigured',
      ai_worker: isAiWorkerConfigured ? 'configured' : 'unconfigured',
      mandi_prices: env.DATA_GOV_API_KEY ? 'configured' : 'unconfigured',
      farm_sensors: env.SENSOR_API_URL ? 'configured' : 'optional_unconfigured',
    },
  });
});
