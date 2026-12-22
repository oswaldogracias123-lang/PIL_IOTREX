import { Router } from 'express';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { requireAuth } from '../../middleware/auth.js';
import { sendError } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { runFarmCheck } from './core.js';
import { createGeminiModel, type AgentModel } from './model.js';
import { runRequestSchema } from './schemas.js';
import type { RunEvent } from './trace.js';

const RUN_TIMEOUT_MS = 4 * 60_000;

/** The model is passed in so tests can run without Gemini. */
export function createAgentsRouter(
  model: AgentModel | null = env.GEMINI_API_KEY ? createGeminiModel(env.GEMINI_API_KEY, env.GEMINI_MODEL) : null
) {
  const router = Router();
  const running = new Set<string>();
  // Counted per server process. It protects the shared Gemini quota from one busy day of clicking.
  let day = '';
  let runsToday = 0;

  router.post(
    '/agents/run',
    requireAuth,
    validateBody(runRequestSchema),
    asyncHandler(async (req, res) => {
      if (!model) {
        return sendError(req, res, 503, 'AGENTS_NOT_CONFIGURED', 'Set GEMINI_API_KEY in server/.env to use the AI agents.');
      }
      const userId = req.user!.id;
      if (running.has(userId)) {
        return sendError(req, res, 409, 'RUN_IN_PROGRESS', 'A farm check is already running for this account.');
      }
      const today = new Date().toISOString().slice(0, 10);
      if (day !== today) {
        day = today;
        runsToday = 0;
      }
      if (runsToday >= env.AGENT_RUNS_PER_DAY) {
        return sendError(req, res, 429, 'DAILY_LIMIT', 'The daily number of farm checks is used up.');
      }
      runsToday++;
      running.add(userId);

      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), RUN_TIMEOUT_MS);
      res.on('close', () => stop.abort());

      // One JSON object per line, sent as it happens, so the page can show the agents at work.
      res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      try {
        const emit = (event: RunEvent) => {
          if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`);
        };
        await runFarmCheck(req.body, model, emit, stop.signal);
      } finally {
        clearTimeout(timer);
        running.delete(userId);
        res.end();
      }
    })
  );

  return router;
}
