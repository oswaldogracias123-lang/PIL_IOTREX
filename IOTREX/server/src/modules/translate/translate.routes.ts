import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { LANG_CODES } from '../../lib/languages.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { dailyCounter } from '../../middleware/dailyLimit.js';
import { sendError, sendSuccess } from '../../middleware/response.js';
import { validateBody } from '../../middleware/validate.js';
import { createGeminiModel, type AgentModel } from '../agents/model.js';
import { isAppText, Translator } from './translate.js';

/** server/translations, both from src/ and from dist/. */
export const TRANSLATIONS_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../translations');

const translateSchema = z.object({
  language: z.enum(LANG_CODES).refine((code) => code !== 'en', 'The app is already in English'),
  texts: z.array(z.string().max(600)).min(1).max(100),
});

/**
 * Open without a login, because the login page needs it too. That is safe for the Gemini quota:
 * only texts of this app are accepted, each is translated once, and there is a daily limit.
 */
export function createTranslateRouter(
  model: AgentModel | null = env.GEMINI_API_KEY ? createGeminiModel(env.GEMINI_API_KEY, env.GEMINI_MODEL) : null,
  folder = TRANSLATIONS_FOLDER,
  gapMs?: number
) {
  const translator = new Translator(model, folder, dailyCounter(env.TRANSLATION_REQUESTS_PER_DAY), gapMs);

  const router = Router();
  router.post(
    '/translate',
    validateBody(translateSchema),
    asyncHandler(async (req, res) => {
      const { language, texts } = req.body as z.infer<typeof translateSchema>;
      if (!texts.some(isAppText)) return sendError(req, res, 400, 'UNKNOWN_TEXT', 'Only texts of the IOTREX app are translated.');
      // Not stopped when the farmer leaves the page: the finished texts are saved for the next visit.
      const result = await translator.translate(texts, language);
      return sendSuccess(req, res, { texts: result.texts, problem: result.error?.code ?? null });
    })
  );
  return router;
}
