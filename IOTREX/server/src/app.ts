import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { allowedOrigins } from './config/env.js';
import { attachRequestId, sendError } from './middleware/response.js';
import { healthRouter } from './modules/health/health.routes.js';
import { meRouter } from './modules/me/me.routes.js';
import { farmsRouter } from './modules/farms/farms.routes.js';
import { operationsRouter } from './modules/operations/operations.routes.js';
import { sensorsRouter } from './modules/sensors/sensors.routes.js';
import { calibrationRouter } from './modules/calibration/calibration.routes.js';
import { intelligenceRouter } from './modules/intelligence/intelligence.routes.js';
import { correctionsRouter } from './modules/corrections/corrections.routes.js';
import { marketRouter } from './modules/market/market.routes.js';
import { createAgentsRouter } from './modules/agents/agents.routes.js';
import { createAssistantRouter } from './modules/assistant/assistant.routes.js';
import { createSpeechRouter } from './modules/speech/speech.routes.js';
import { createWhatsAppRouter, type WhatsAppParts } from './modules/whatsapp/whatsapp.routes.js';
import type { SpeechEngine } from './modules/speech/speech.js';
import type { AgentModel } from './modules/agents/model.js';

export function createApp(agentModel?: AgentModel, speech?: SpeechEngine, whatsapp?: WhatsAppParts) {
  const app = express();

  app.use(attachRequestId);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(Object.assign(new Error('Origin not allowed by IOTREX CORS policy'), { status: 403 }));
      },
      credentials: true,
    })
  );
  // Before the JSON parser: Meta's signature is checked against the unchanged bytes.
  app.use('/api/v1', createWhatsAppRouter(agentModel, whatsapp));
  app.use(express.json({ limit: '2mb' }));

  // Versioned /api/v1 routes
  app.use('/api/v1', healthRouter);
  app.use('/api/v1', meRouter);
  app.use('/api/v1', farmsRouter);
  app.use('/api/v1', operationsRouter);
  app.use('/api/v1', sensorsRouter);
  app.use('/api/v1', calibrationRouter);
  app.use('/api/v1', intelligenceRouter);
  app.use('/api/v1', correctionsRouter);
  app.use('/api/v1', marketRouter);
  app.use('/api/v1', createAgentsRouter(agentModel));
  app.use('/api/v1', createAssistantRouter(agentModel));
  app.use('/api/v1', createSpeechRouter(speech));

  // 404 Handler
  app.use((req, res) => {
    return sendError(req, res, 404, 'NOT_FOUND', `Endpoint ${req.method} ${req.path} not found.`);
  });

  // Global Error Handler
  app.use(
    (err: Error & { status?: number }, req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (res.headersSent) return next(err);
      const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
      if (status === 500) {
        // Log the detail, but do not send internals to the client.
        console.error(`[IOTREX API v1] ${req.requestId ?? '-'} ${req.method} ${req.path}`, err);
        return sendError(req, res, 500, 'INTERNAL_ERROR', 'Unexpected server error.');
      }
      const code = status === 403 ? 'ORIGIN_NOT_ALLOWED' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      return sendError(req, res, status, code, err.message);
    }
  );

  return app;
}
