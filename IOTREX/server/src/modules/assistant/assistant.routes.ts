import { Router, type NextFunction, type Request, type Response } from 'express';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { createGeminiModel, ModelError, type AgentModel } from '../agents/model.js';
import { askAssistant, askSchema } from './assistant.js';

/** A spoken question should not hang for long; the app then falls back to simple commands. */
const ANSWER_TIMEOUT_MS = 25_000;

/**
 * Login protects the shared Gemini quota on a public server. While developing on this computer the
 * assistant also works without it. Hosted servers sit behind a proxy, so they never match.
 */
export function isLocalDevelopment(req: Request, mode: string = env.NODE_ENV): boolean {
  const address = req.socket.remoteAddress ?? '';
  return mode === 'development' && /^(::1|(::ffff:)?127\.)/.test(address) && !req.headers['x-forwarded-for'];
}

function requireLogin(req: Request, res: Response, next: NextFunction) {
  if (!req.headers.authorization && isLocalDevelopment(req)) return next();
  return requireAuth(req, res, next);
}

export function createAssistantRouter(
  model: AgentModel | null = env.GEMINI_API_KEY ? createGeminiModel(env.GEMINI_API_KEY, env.GEMINI_MODEL) : null
) {
  const router = Router();
  let day = '';
  let asked = 0;

  router.post(
    '/assistant/ask',
    requireLogin,
    validateBody(askSchema),
    asyncHandler(async (req, res) => {
      if (!model) return sendError(req, res, 503, 'ASSISTANT_NOT_CONFIGURED', 'Set GEMINI_API_KEY in server/.env to use the AI assistant.');
      const today = new Date().toISOString().slice(0, 10);
      if (day !== today) {
        day = today;
        asked = 0;
      }
      if (asked >= env.ASSISTANT_QUESTIONS_PER_DAY) return sendError(req, res, 429, 'DAILY_LIMIT', 'The daily number of assistant questions is used up.');
      asked++;

      const closed = new AbortController();
      res.on('close', () => closed.abort());
      try {
        const answer = await askAssistant(req.body, model, AbortSignal.any([closed.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]));
        return sendSuccess(req, res, answer);
      } catch (err) {
        if (closed.signal.aborted) return undefined;
        if (err instanceof ModelError) return sendError(req, res, 503, err.code, err.message);
        if (err instanceof Error && ['TimeoutError', 'AbortError'].includes(err.name)) {
          return sendError(req, res, 503, 'MODEL_UNAVAILABLE', 'Gemini took too long to answer.');
        }
        throw err;
      }
    })
  );

  return router;
}
